"""AI 2차 가공 — 새 글은 AI 가 쓴 뒤에만 공개되고, 피클 경로와 MCP 경로가 같은 함수를 탄다."""

from __future__ import annotations

import contextlib
import datetime as dt
import inspect
import io
import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from home_data import ai_refine, cli, pipeline  # noqa: E402

TODAY = dt.date(2026, 12, 7)
SRC = Path(__file__).resolve().parents[1] / "src" / "home_data"


def _row(program_id: str = "gh:844", *, status: str = "pending", guide: dict | None = None) -> dict:
    return {
        "id": program_id,
        "slug": program_id.replace(":", "-"),
        "status": status,
        "name": "안양냉천 경기행복주택 입주자 모집 공고",
        "content_hash": "h1",
        "attachment_hash": "a1",
        "attachment_text": "가" * 800,
        "pitfalls": [{"title": "규칙이 고른 함정", "detail": "초안"}],
        "guide": guide
        if guide is not None
        else {
            "quick": {"who": "청년", "amount": "보증금 3,900만원 · 월 15만원", "when": "2026-12-07 ~ 2026-12-09"},
            "units": [{"area": "26.34㎡", "deposit": "39,000,000원", "monthly": "150,000원"}],
            "rent": {"deposit": "3,900만원", "monthly": "15만원 (월)"},
            "forms": [{"name": "공고문.pdf", "url": "https://apply.gh.or.kr/a.pdf"}],
        },
    }


def _item(program_id: str = "gh:844", **guide) -> dict:
    written = {
        "quick": {"who": "무주택 청년·신혼부부", "amount": "보증금 3,900만원 · 월 15만원", "when": "12월 9일까지", "where": "GH 청약센터"},
        "mistakes": ["같은 기간 다른 공공임대에 함께 신청하면 모두 무효예요"],
    }
    written.update(guide)
    return {"id": program_id, "content_hash": "h1", "guide": written}


class FakeDb:
    def __init__(self, rows: list[dict]):
        self.rows = {row["id"]: row for row in rows}
        self.applied: list[dict] = []
        self.upserts: list[dict] = []

    def program_states(self, ids=None):
        return [
            {
                "id": row["id"],
                "status": row["status"],
                "views": row.get("views", 0),
                "apply_end": row.get("apply_end"),
                "content_hash": row.get("content_hash"),
                "attachment_hash": row.get("attachment_hash"),
                "refined_by": (row.get("guide") or {}).get("refined_by"),
                "ai_content_hash": (row.get("guide") or {}).get("content_hash"),
                "ai_attachment_hash": (row.get("guide") or {}).get("attachment_hash"),
            }
            for row in self.rows.values()
            if ids is None or row["id"] in ids
        ]

    def programs_by_ids(self, ids):
        return [dict(self.rows[i]) for i in ids if i in self.rows]

    def refine_rules(self):
        return {"version": "7", "body": "공고문에 없는 값은 만들지 않는다"}

    def amendment_candidates(self):
        return [row for row in self.rows.values() if row.get("status") in ("published", "draft")]

    def supersede_program(self, ids, by_slug, by_name):
        for program_id in ids:
            self.rows[program_id]["status"] = "expired"
        return len(ids)

    def close_expired(self):
        return 0

    def upsert_program(self, payload, max_new=30):
        self.upserts.append(payload)
        row = self.rows.setdefault(payload["id"], {"id": payload["id"], "status": "published"})
        if payload.get("status"):
            row["status"] = payload["status"]
        row["content_hash"] = payload.get("content_hash") or row.get("content_hash")
        return "updated"

    def apply_refined(self, payload):
        row = self.rows.get(payload["id"])
        if row is None:
            return "missing"
        if payload.get("content_hash") != row.get("content_hash"):
            return "stale"
        for key in ("guide", "pitfalls", "checklist_docs"):
            if key in payload:
                row[key] = payload[key]
        self.applied.append(payload)
        return "applied"

    def patch_program(self, program_id, fields, *, content_hash):
        row = self.rows.get(program_id)
        if row is None or row.get("content_hash") != content_hash:
            return False
        row.update(fields)
        return True


class QueueTest(unittest.TestCase):
    def test_order_is_new_then_changed_then_upgrade(self):
        ai = {"refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([
            _row("s:upgrade", status="published"),
            _row("s:done", status="published", guide=ai),
            _row("s:changed", status="published", guide={**ai, "content_hash": "old"}),
            _row("s:new"),
            {**_row("s:closed"), "apply_end": "2026-12-01"},
            _row("s:retired", status="retired"),
        ])
        payload = ai_refine.queue(db, limit=10, today=TODAY)
        self.assertEqual([(i["id"], i["reason"]) for i in payload["items"]],
                         [("s:new", "new"), ("s:changed", "changed"), ("s:upgrade", "upgrade")])
        self.assertEqual(payload["rules"], {"version": "7", "text": "공고문에 없는 값은 만들지 않는다"})
        self.assertIn("content_hash", payload["spec"])
        # 초안은 AI 가 돌려줄 guide 와 같은 모양 — pitfalls 컬럼도 같이 실린다
        self.assertEqual(payload["items"][0]["draft"]["pitfalls"][0]["title"], "규칙이 고른 함정")

    def test_spec_names_every_ai_key(self):
        for key in ai_refine.AI_KEYS:
            self.assertIn(f'"{key}"', ai_refine.SPEC)


class ApplyTest(unittest.TestCase):
    def setUp(self):
        # 검색 엔진 알림(IndexNow)은 기본 열쇠가 있어 그대로 두면 테스트가 밖으로 요청을 보낸다
        patcher = mock.patch("home_data.indexnow.submit", return_value={"submitted": 0})
        self.submit = patcher.start()
        self.addCleanup(patcher.stop)

    def test_new_row_is_published_only_after_ai_guide_passes(self):
        db = FakeDb([_row()])
        report = ai_refine.apply(db, {"items": [_item(pitfalls=[{"title": "중복 신청은 무효", "detail": "한 곳만 넣으세요"}])]})
        self.assertEqual(report["published"], ["gh:844"])
        row = db.rows["gh:844"]
        self.assertEqual(row["status"], "published")
        self.assertEqual(row["guide"]["refined_by"], "ai")
        self.assertEqual(row["guide"]["content_hash"], "h1")
        self.assertEqual(row["guide"]["quick"]["where"], "GH 청약센터")
        # AI 가 안 쓰는 칸(주택형별 표·임대조건·서식 링크)은 기계가 읽은 초안 값이 남는다
        self.assertEqual(row["guide"]["units"][0]["deposit"], "39,000,000원")
        self.assertEqual(row["guide"]["rent"]["deposit"], "3,900만원")
        self.assertEqual(row["guide"]["forms"][0]["name"], "공고문.pdf")
        # 함정 TOP3 는 guide 가 아니라 pitfalls 컬럼으로, 준비서류는 checklist_docs 로도 간다
        self.assertEqual(row["pitfalls"][0]["title"], "중복 신청은 무효")
        self.assertNotIn("pitfalls", row["guide"])
        # 공개된 주소만 검색 엔진에 알린다
        self.assertEqual(self.submit.call_args.args[0][0], "https://home.mmooaa.com/post/gh-844")

    def test_failed_check_is_rejected_and_stays_hidden(self):
        for bad in (
            {"mistakes": ["<b>굵게</b> 쓴 문장은 받지 않는다"]},
            {"mistakes": ["소득 70% 이하이고 | 북한이탈주민등록확인서 | X | 시·군·구청"]},
            {"quick": {"who": "청년"}},  # 상단 요약 3칸 미만
            {"documents": ["서류"] * 11},
        ):
            db = FakeDb([_row()])
            report = ai_refine.apply(db, {"items": [_item(**bad)]})
            self.assertEqual(report["counts"]["rejected"], 1, bad)
            self.assertEqual(db.rows["gh:844"]["status"], "pending")
            self.assertEqual(db.applied, [])
        self.submit.assert_not_called()

    def test_unknown_guide_key_is_rejected(self):
        # 숫자 표(units·rent)·서식(forms)은 AI 가 쓰지 못한다
        for key in ("units", "rent", "forms", "schedule", "location"):
            report = ai_refine.apply(FakeDb([_row()]), {"items": [_item(**{key: []})]})
            self.assertIn(key, report["rejected"][0]["problems"][0])

    def test_publishing_amendment_retires_the_original(self):
        # 정정공고가 AI 가공을 거쳐 공개되면, 공개돼 있던 원 공고는 그 자리에서 내려간다(두 페이지로 남지 않게)
        base = {"source": "lh", "region": "대전", "district": "유성구", "complex_name": "유성타워", "posted_at": "2026-12-01"}
        original = {**_row("lh:1", status="published"), **base, "name": "유성타워 행복주택 입주자 모집"}
        amended = {**_row("lh:2"), **base, "name": "[정정공고]유성타워 행복주택 입주자 모집", "posted_at": "2026-12-05"}
        db = FakeDb([original, amended])
        report = ai_refine.apply(db, {"items": [_item("lh:2")]})
        self.assertEqual(report["published"], ["lh:2"])
        self.assertEqual(report["superseded"], ["lh:1"])
        self.assertEqual(db.rows["lh:1"]["status"], "expired")

    def test_changed_source_is_stale_not_overwritten(self):
        db = FakeDb([{**_row(), "content_hash": "h2"}])
        report = ai_refine.apply(db, {"items": [_item()]})
        self.assertEqual(report["stale"], ["gh:844"])
        self.assertEqual(db.rows["gh:844"]["status"], "pending")

    def test_skip_hides_pending_row_but_not_published(self):
        db = FakeDb([_row("s:new"), _row("s:live", status="published")])
        report = ai_refine.apply(db, {"skipped": [
            {"id": "s:new", "content_hash": "h1", "reason": "주거 공고가 아님"},
            {"id": "s:live", "content_hash": "h1"},
        ]})
        self.assertEqual(db.rows["s:new"]["status"], "skipped")
        self.assertEqual(db.rows["s:live"]["status"], "published")
        self.assertEqual(report["counts"]["rejected"], 1)

    def test_dry_run_writes_nothing(self):
        db = FakeDb([_row()])
        report = ai_refine.apply(db, {"items": [_item()]}, dry_run=True)
        self.assertEqual(report["applied"], ["gh:844"])
        self.assertEqual(db.rows["gh:844"]["status"], "pending")


class RulePathTest(unittest.TestCase):
    """규칙 경로(apply-refined → pipeline.apply_rows)는 글을 공개로 올리지 못하고, AI 가 쓴 해설을 덮어쓰지 못한다."""

    def _rule_row(self, program_id: str) -> dict:
        return {**_row(program_id), "status": "published", "source": "s", "source_id": program_id}

    def test_new_row_goes_in_as_pending(self):
        db = FakeDb([])
        pipeline.apply_rows([self._rule_row("s:1")], db)
        self.assertEqual(db.upserts[0]["status"], "pending")

    def test_pending_row_is_not_promoted_by_rules(self):
        db = FakeDb([_row("s:1")])
        pipeline.apply_rows([self._rule_row("s:1")], db)
        self.assertNotIn("status", db.upserts[0])
        self.assertEqual(db.rows["s:1"]["status"], "pending")

    def test_ai_guide_is_not_overwritten(self):
        ai_guide = {"mistakes": ["AI 가 쓴 해설"], "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([{**_row("s:1", status="published", guide=ai_guide), "pitfalls": [{"title": "AI 가 쓴 함정"}]}])
        counts = pipeline.apply_rows([self._rule_row("s:1")], db)
        self.assertEqual(counts["kept_ai"], 1)
        self.assertEqual(db.rows["s:1"]["guide"]["mistakes"], ["AI 가 쓴 해설"])
        self.assertEqual(db.rows["s:1"]["pitfalls"], [{"title": "AI 가 쓴 함정"}])
        # 해설은 건드리지 않고 확인 시각(refined_at)만 찍는다 — 화면의 '최근 공고 확인일'이 멈추지 않게
        self.assertEqual(len(db.applied), 1)
        self.assertFalse({"guide", "pitfalls", "checklist_docs"} & set(db.applied[0]))

    def test_public_row_stays_public_and_gets_rule_guide(self):
        # AI 도입 전에 공개된 글은 내리지 않는다 — 규칙 해설을 계속 갱신하고 upgrade 대기열에 오른다
        db = FakeDb([_row("s:1", status="published")])
        pipeline.apply_rows([self._rule_row("s:1")], db)
        self.assertEqual(db.upserts[0]["status"], "published")
        self.assertEqual(db.rows["s:1"]["status"], "published")
        self.assertEqual(len(db.applied), 1)
        self.assertIn("guide", db.applied[0])
        self.assertEqual(ai_refine.reason(db.program_states(["s:1"])[0], today=TODAY), "upgrade")

    def test_skipped_row_returns_to_pending_when_source_changes(self):
        self.assertIsNone(pipeline.upsert_status({"status": "published", "content_hash": "h1"},
                                                 {"status": "skipped", "content_hash": "h1"}))
        self.assertEqual(pipeline.upsert_status({"status": "published", "content_hash": "h2"},
                                                {"status": "skipped", "content_hash": "h1"}), "pending")


class PairTest(unittest.TestCase):
    """피클 경로(cli)와 Claude 경로(MCP)는 ai_refine.queue·apply 만 부른다 — 한쪽에만 판단을 넣지 않는다."""

    def test_cli_calls_core(self):
        self.assertIn("ai_refine.queue(", inspect.getsource(cli.cmd_ai_export))
        self.assertIn("ai_refine.apply(", inspect.getsource(cli.cmd_ai_apply))

    def test_mcp_calls_core_and_nothing_else(self):
        source = (SRC / "mcp_server.py").read_text(encoding="utf-8")
        self.assertIn("return ai_refine.queue(_db(), limit=limit)", source)
        self.assertIn("return ai_refine.apply(_db(),", source)
        for word in ("quality", "pipeline", "refine."):
            self.assertNotIn(f"import {word}", source)
            self.assertNotIn(f"{word}check", source)

    def test_mcp_tools_register(self):
        try:
            from home_data import mcp_server
        except ImportError:
            self.skipTest("mcp 패키지가 없다 (pip install 'mcp>=2.3,<3')")
        self.assertTrue(callable(mcp_server.refine_next) and callable(mcp_server.refine_save))


class CliGateTest(unittest.TestCase):
    """CLI 끝에서 하는 일도 공개 전(pending) 글을 밖으로 내보내지 않는다."""

    def _run(self, argv: list[str], db, payload) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "in.json"
            path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            with mock.patch("home_data.cli.Supabase.from_env", return_value=db), contextlib.redirect_stdout(io.StringIO()):
                cli.main([*argv, "--in", str(path)])

    def test_indexnow_skips_rows_not_public_yet(self):
        # 새 글은 pending 으로 들어간다 — 공개 전 주소를 검색 엔진에 알리면 안 된다
        rows = [
            {**_row("s:new"), "status": "published", "source": "s", "source_id": "new"},
            {**_row("s:live"), "status": "published", "source": "s", "source_id": "live"},
        ]
        db = FakeDb([_row("s:live", status="published")])
        with mock.patch("home_data.indexnow.submit", return_value={"submitted": 1, "status": 200}) as submit:
            self._run(["apply-refined", "--no-rules"], db, rows)
        self.assertEqual(db.rows["s:new"]["status"], "pending")
        self.assertEqual([url for url in submit.call_args.args[0] if "/download" not in url], ["https://home.mmooaa.com/post/s-live"])

    def test_review_is_not_linked_to_hidden_program(self):
        # 후기 카드는 공고 이름을 보여 주고 상세로 잇는다 — 공개 전 공고에는 붙이지 않는다
        db = FakeDb([_row("s:new"), _row("s:live", status="published")])
        db.reviews = []
        db.upsert_review = lambda row: db.reviews.append(row) or "inserted"
        tips = [
            {"headline": f"후기 {key}", "body": f"본문 {key}", "program_id": f"s:{key}", "program_name": "공고", "program_slug": f"s-{key}"}
            for key in ("new", "live")
        ]
        with mock.patch("home_data.reviews.validate_tip", return_value=[]), mock.patch(
            "home_data.reviews.dedupe_tips", side_effect=lambda rows: (rows, [])
        ):
            self._run(["reviews-apply"], db, {"items": tips})
        linked = {row["headline"]: (row["program_id"], row["program_slug"]) for row in db.reviews}
        self.assertEqual(linked, {"후기 new": (None, None), "후기 live": ("s:live", "s-live")})


if __name__ == "__main__":
    unittest.main()
