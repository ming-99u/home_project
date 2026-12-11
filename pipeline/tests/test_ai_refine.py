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

from home_data import ai_refine, cli, pipeline, source  # noqa: E402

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
    return {"id": program_id, "content_hash": "h1", "receipts": _receipts(program_id), "guide": written}


def _receipts(program_id: str, text: str = "가" * 800) -> list[str]:
    """원문 조각을 끝까지 읽었을 때 돌려주는 확인표 — 기본은 _row 의 원문."""
    return [part["receipt"] for part in source.parts(program_id, text)]


def _full(*names: str) -> list[dict]:
    """전문으로 읽은 첨부 meta."""
    return [{"name": name, "ok": True, "chars": 800, "full": True} for name in names or ("공고문.hwp",)]


OLD_META = [{"name": "공고문.hwp", "ok": True, "chars": 60_000}]  # 전문 저장 전에 읽은 글(full 표시 없음)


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
                "deadline": row.get("deadline"),
                "attachment_meta": row.get("attachment_meta"),
                "content_hash": row.get("content_hash"),
                "summary": row.get("summary"),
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


class BudgetTest(unittest.TestCase):
    """묶음은 원문 글자 수 예산으로 끊는다 — 긴 글은 한 건씩, 짧은 글은 여러 건."""

    def _db(self, *sizes: int) -> FakeDb:
        return FakeDb([{**_row(f"s:{n}"), "views": 100 - n, "attachment_text": "가" * size} for n, size in enumerate(sizes)])

    def _ids(self, db, **kwargs) -> list[str]:
        return [item["id"] for item in ai_refine.queue(db, today=TODAY, **kwargs)["items"]]

    def test_long_source_goes_alone(self):
        self.assertEqual(self._ids(self._db(250_000, 100_000, 10_000)), ["s:0"])

    def test_at_least_one_even_over_budget(self):
        self.assertEqual(self._ids(self._db(400_000, 400_000)), ["s:0"])
        self.assertEqual(self._ids(self._db(5_000, 5_000), budget_chars=1), ["s:0"])

    def test_short_sources_fill_the_budget(self):
        self.assertEqual(self._ids(self._db(100_000, 100_000, 100_000, 100_000)), ["s:0", "s:1", "s:2"])
        self.assertEqual(self._ids(self._db(*[1_000] * 30)), [f"s:{n}" for n in range(20)])  # limit 은 건수 상한 그대로

    def test_item_carries_parts_not_raw_text(self):
        db = FakeDb([{**_row(), "attachment_text": "가\n" * 20_000, "attachment_meta": _full()}])
        payload = ai_refine.queue(db, today=TODAY)
        item = payload["items"][0]
        self.assertEqual(payload["schema"], "home-data/refine-queue@2")
        self.assertNotIn("attachment_text", item)
        self.assertEqual(item["source"], {
            "chars": 40_000, "parts": 3, "files": [{"name": "공고문.hwp", "chars": 800, "ok": True}], "truncated": False,
        })
        self.assertEqual([part["n"] for part in item["source_parts"]], [1, 2, 3])
        self.assertTrue(all(part["receipt"] and part["text"] for part in item["source_parts"]))

    def test_inline_chars_sends_only_the_head(self):
        # MCP 응답: 묶음 앞에서부터 20,000자까지만 본문·확인표를 싣는다 — 확인표는 본문 없이 나가지 않는다
        db = FakeDb([
            {**_row("s:0"), "views": 2, "attachment_text": "가\n" * 20_000},
            {**_row("s:1"), "views": 1, "attachment_text": "나\n" * 500},
        ])
        items = ai_refine.queue(db, inline_chars=ai_refine.INLINE_CHARS, today=TODAY)["items"]
        first, second = (item["source_parts"] for item in items)
        self.assertEqual([sorted(part) for part in first], [["n", "receipt", "text"], ["n"], ["n"]])
        self.assertEqual(second, [{"n": 1}])  # 앞 글에서 이미 넘었다 — 짧은 글도 따로 받는다

    def test_source_part_matches_file_parts(self):
        text = "가\n" * 20_000
        db = FakeDb([{**_row(), "attachment_text": text}])
        whole = source.parts("gh:844", text)
        self.assertEqual(ai_refine.source_part(db, "gh:844", 2), {"id": "gh:844", "of": 3, **whole[1]})
        for bad in (0, 4):
            with self.assertRaises(ValueError):
                ai_refine.source_part(db, "gh:844", bad)
        with self.assertRaises(ValueError):
            ai_refine.source_part(db, "gh:none", 1)


class RefillGateTest(unittest.TestCase):
    """이미 공개된 글은 전문이 채워진 뒤에만 AI 대기열에 오른다 — 새 글은 그대로."""

    def test_public_rows_wait_for_full_source(self):
        ai = {"refined_by": "ai", "content_hash": "old", "attachment_hash": "a1"}
        db = FakeDb([
            {**_row("s:new"), "attachment_meta": OLD_META},
            {**_row("s:upgrade-cut", status="published"), "attachment_meta": OLD_META},
            {**_row("s:changed-cut", status="published", guide=ai), "attachment_meta": OLD_META},
            {**_row("s:upgrade-full", status="published"), "attachment_meta": _full()},
            {**_row("s:changed-full", status="published", guide=ai), "attachment_meta": _full()},
            _row("s:no-file", status="published"),
        ])
        payload = ai_refine.queue(db, today=TODAY)
        self.assertEqual([item["id"] for item in payload["items"]], ["s:new", "s:changed-full", "s:no-file", "s:upgrade-full"])
        self.assertEqual(payload["counts"], {"exported": 4, "new": 1, "changed": 1, "upgrade": 2, "source_pending": 2})
        # 잘린 원문은 AI 에게 잘렸다고 알린다
        self.assertTrue(payload["items"][0]["source"]["truncated"])


class SourceRefillTest(unittest.TestCase):
    """source-refill — 옛 한도로 저장된 원문을 조금씩 다시 채운다. 상태는 DB 에 남아 다음 실행이 이어서 한다."""

    FILES = [{"name": "공고문.hwp", "url": "https://x/1"}, {"name": "안내.pdf", "url": "https://x/2"}]

    def _old(self, program_id: str, **kwargs) -> dict:
        return {
            **_row(program_id, status="published"), "source": "s", "source_id": program_id,
            "attachments": self.FILES, "attachment_meta": OLD_META, "attachment_text": "옛 원문…", **kwargs,
        }

    def _run(self, db, extract=None, **kwargs) -> dict:
        calls: list[str] = []

        def fake(items, *, timeout=40):
            calls.append(items[0].url)
            return ("가" * 90_000, _full("공고문.hwp", "안내.pdf")) if extract is None else extract(items)

        with mock.patch("home_data.sources.base.extract_attachments", side_effect=fake):
            report = pipeline.source_refill(db, today=TODAY, **kwargs)
        report["calls"] = len(calls)
        return report

    def test_targets_pending_first_then_views_and_skip_closed_or_full(self):
        states = FakeDb([
            self._old("s:low", views=1),
            self._old("s:high", views=9),
            self._old("s:pending", status="pending"),
            self._old("s:closed", apply_end="2026-12-01"),
            self._old("s:expired", status="expired"),
            self._old("s:full", attachment_meta=_full()),
            {**_row("s:no-file", status="published")},
        ]).program_states()
        self.assertEqual([s["id"] for s in pipeline.refill_targets(states, today=TODAY)], ["s:pending", "s:high", "s:low"])

    def test_fills_full_source_and_next_run_continues(self):
        db = FakeDb([self._old("s:1", views=3), self._old("s:2", views=2), self._old("s:3", views=1)])
        first = self._run(db, limit=2)
        self.assertEqual((first["filled"], first["failed"], first["remaining"]), (["s:1", "s:2"], [], 1))
        row = db.rows["s:1"]
        self.assertEqual(row["attachment_text"], "가" * 90_000)
        self.assertTrue(source.is_full(row))
        self.assertNotEqual(row["attachment_hash"], "a1")  # 전문 기준 해시 → AI 대기열에 다시 오른다
        self.assertEqual(row["attachment_hash"], pipeline.row_to_program(row).attachment_hash())
        self.assertEqual(db.rows["s:3"]["attachment_text"], "옛 원문…")
        second = self._run(db, limit=2)
        self.assertEqual((second["filled"], second["remaining"], second["calls"]), (["s:3"], 0, 1))
        self.assertEqual(self._run(db, limit=2)["calls"], 0)  # 다 채웠다 — 더 받지 않는다
        # 채워진 글은 대기열(upgrade)에 오른다
        self.assertEqual({item["id"] for item in ai_refine.queue(db, today=TODAY)["items"]}, {"s:1", "s:2", "s:3"})

    FAILED = [{"name": "공고문.hwp", "url": "https://x/1", "full": True, "ok": False, "error": "HTTP 404", "warning": "HTTP 404"}]

    def test_failure_is_retried_three_times_then_marked_full(self):
        db = FakeDb([self._old("s:1")])
        row = db.rows["s:1"]
        for attempt in (1, 2):
            # 1·2번째 실패 — 대상에 남는다(일시 장애 한 번으로 굳히지 않는다). 있던 meta 는 그대로, 실패 횟수만 남긴다
            report = self._run(db, extract=lambda items: ("", self.FAILED))
            self.assertEqual((report["filled"], report["failed"], report["remaining"]), ([], ["s:1"], 1), attempt)
            self.assertFalse(source.is_full(row))
            pending = {k: v for k, v in self.FAILED[0].items() if k != "full"}
            self.assertEqual(row["attachment_meta"], [OLD_META[0], {**pending, "tries": attempt}])
            self.assertEqual([s["id"] for s in pipeline.refill_targets(db.program_states(), today=TODAY)], ["s:1"])
            # 다 못 채운 글은 AI 대기열에 오르지 않는다(옛 4만 자 원문으로 다시 쓰지 않게)
            self.assertEqual(ai_refine.queue(db, today=TODAY)["items"], [])
        report = self._run(db, extract=lambda items: ("", self.FAILED))
        self.assertEqual((report["failed"], report["remaining"]), (["s:1"], 0))
        self.assertEqual((row["attachment_text"], row["attachment_hash"]), ("옛 원문…", "a1"))  # 있던 원문은 지우지 않는다
        self.assertTrue(source.is_full(row))
        self.assertEqual(
            [(m["ok"], m.get("tries"), m.get("truncated"), m.get("warning")) for m in row["attachment_meta"]],
            [(True, None, True, None), (False, pipeline.REFILL_TRIES, None, "HTTP 404")],
        )
        self.assertTrue(source.info(row["attachment_text"], row["attachment_meta"])["truncated"])
        self.assertEqual(self._run(db)["calls"], 0)  # 3번 실패한 글은 더 두드리지 않는다

    def test_success_after_a_failure_leaves_targets_at_once(self):
        db = FakeDb([self._old("s:1")])
        self._run(db, extract=lambda items: ("", self.FAILED))
        report = self._run(db)
        self.assertEqual((report["filled"], report["failed"], report["remaining"]), (["s:1"], [], 0))
        self.assertTrue(source.is_full(db.rows["s:1"]))
        self.assertNotIn("tries", str(db.rows["s:1"]["attachment_meta"]))
        self.assertEqual(self._run(db)["calls"], 0)

    def test_failed_rows_go_behind_untried_ones(self):
        db = FakeDb([self._old("s:tried", status="pending", views=9), self._old("s:fresh", views=1)])
        self._run(db, extract=lambda items: ("", self.FAILED), limit=1)
        self.assertEqual([s["id"] for s in pipeline.refill_targets(db.program_states(), today=TODAY)], ["s:fresh", "s:tried"])

    def test_no_readable_attachment_is_final_at_once(self):
        # 받을 수 있는 첨부가 아예 없으면 다시 해도 같다 — 실패 횟수를 셀 파일이 없으니 바로 끝낸다
        db = FakeDb([self._old("s:1")])
        report = self._run(db, extract=lambda items: ("", []))
        self.assertEqual((report["failed"], report["remaining"]), (["s:1"], 0))
        self.assertTrue(source.is_full(db.rows["s:1"]))

    def test_partial_download_failure_does_not_shrink_source(self):
        # 주 공고문을 못 받고 작은 파일만 읽었다 — 있던 원문보다 줄어들면 덮어쓰지 않는다
        partial = [
            {"name": "공고문.hwp", "url": "https://x/1", "full": True, "ok": False, "error": "TimeoutError", "warning": "TimeoutError"},
            {"name": "안내.pdf", "url": "https://x/2", "full": True, "ok": True, "chars": 3},
        ]
        db = FakeDb([self._old("s:1", attachment_text="가" * 40_000)])
        report = self._run(db, extract=lambda items: ("안내문", partial))
        self.assertEqual((report["failed"], report["remaining"]), (["s:1"], 1))
        self.assertEqual(len(db.rows["s:1"]["attachment_text"]), 40_000)
        self.assertFalse(source.is_full(db.rows["s:1"]))  # 다음 실행이 다시 시도한다

    def test_budget_and_dry_run(self):
        db = FakeDb([self._old("s:1", views=2), self._old("s:2", views=1)])
        ticks = iter([0, 10, 500, 500])  # 시작 · 첫 글 전 · 둘째 글 전(예산 240초 초과)
        timed = self._run(db, budget=240, clock=lambda: next(ticks))
        self.assertEqual((timed["filled"], timed["remaining"]), (["s:1"], 1))
        dry = self._run(FakeDb([self._old("s:1")]), dry_run=True)
        self.assertEqual((dry["calls"], dry["filled"], dry["remaining"]), (0, [], 1))

    def test_cli_prints_counts(self):
        db = FakeDb([self._old("s:1")])
        out = io.StringIO()
        with mock.patch("home_data.cli.Supabase.from_env", return_value=db), contextlib.redirect_stdout(out), mock.patch(
            "home_data.sources.base.extract_attachments", return_value=("가" * 90_000, _full())
        ):
            self.assertEqual(cli.main(["source-refill", "--limit", "5"]), 0)
        self.assertIn("filled=1 failed=0 remaining=0", out.getvalue())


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

    def test_unread_source_is_rejected(self):
        # 확인표가 빠지거나 순서가 다르면 원문을 끝까지 읽지 않은 것 — 반영하지 않는다
        text = "가\n" * 20_000  # 조각 3개
        good = _receipts("gh:844", text)
        for receipts, matched in ((None, 0), ([], 0), (good[:2], 2), ([good[1], good[0], good[2]], 1), ([*good, "x"], 3), ("abc", 0)):
            db = FakeDb([{**_row(), "attachment_text": text}])
            item = {**_item(), "receipts": receipts}
            if receipts is None:
                item.pop("receipts")
            report = ai_refine.apply(db, {"items": [item]})
            self.assertEqual(report["rejected"], [{"id": "gh:844", "problems": [f"원문을 끝까지 읽지 않음 (확인표 {matched}/3)"]}])
            self.assertEqual(db.rows["gh:844"]["status"], "pending")
        db = FakeDb([{**_row(), "attachment_text": text}])
        self.assertEqual(ai_refine.apply(db, {"items": [{**_item(), "receipts": good}]})["published"], ["gh:844"])

    def test_receipts_not_needed_without_source_or_for_skip(self):
        db = FakeDb([{**_row("s:empty"), "attachment_text": ""}, {**_row("s:skip"), "attachment_text": "가\n" * 20_000}])
        item = _item("s:empty")
        item.pop("receipts")
        report = ai_refine.apply(db, {"items": [item], "skipped": [{"id": "s:skip", "content_hash": "h1", "reason": "주거 공고가 아님"}]})
        self.assertEqual((report["published"], report["counts"]["skipped"], report["rejected"]), (["s:empty"], 1, []))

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

    def test_ai_summary_is_not_overwritten(self):
        # 2026-12-11: /open 카드 35건 중 14건 요약이 공고문 머리말("(기준일) 모집공고일은 …")로 바뀌었다.
        # AI 가 쓴 요약은 upsert payload 에서 빼 규칙 요약이 덮지 않게 한다.
        ai_guide = {"quick": {"who": "청년"}, "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([{**_row("s:1", status="published", guide=ai_guide), "summary": "서울 종로 옥인동 코리빙하우스가 첫 입주자 2세대를 받습니다."}])
        row = self._rule_row("s:1")
        row["summary"] = "(기준일) 모집공고일은 2026.11.26이며, 이는 입주자격 판단 기준일이 됩니다."
        pipeline.apply_rows([row], db)
        self.assertNotIn("summary", db.upserts[0], "AI 가 쓴 요약을 규칙 요약으로 보내지 않는다")

    def test_empty_summary_is_still_filled(self):
        # AI 해설만 있고 저장된 요약이 비었으면 규칙 요약으로라도 채운다 — 카드가 빈 채로 남지 않게
        ai_guide = {"quick": {"who": "청년"}, "refined_by": "ai", "content_hash": "h1", "attachment_hash": "a1"}
        db = FakeDb([{**_row("s:1", status="published", guide=ai_guide), "summary": ""}])
        row = self._rule_row("s:1")
        row["summary"] = "보증금 1,000만원 · 월 15만원 · 청년 대상 · 12월 23일까지 접수"
        pipeline.apply_rows([row], db)
        self.assertEqual(db.upserts[0]["summary"], row["summary"])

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
        self.assertIn("ai_refine.queue(_require_db(), limit=args.limit, budget_chars=args.budget_chars)", inspect.getsource(cli.cmd_ai_export))
        self.assertIn("ai_refine.apply(", inspect.getsource(cli.cmd_ai_apply))

    def test_mcp_calls_core_and_nothing_else(self):
        code = (SRC / "mcp_server.py").read_text(encoding="utf-8")
        self.assertIn(
            "return ai_refine.queue(_db(), limit=limit, budget_chars=budget_chars, inline_chars=ai_refine.INLINE_CHARS)",
            code,
        )
        self.assertIn("return ai_refine.source_part(_db(), id, part)", code)
        self.assertIn("return ai_refine.apply(_db(),", code)
        for word in ("quality", "pipeline", "refine.", "source"):
            self.assertNotIn(f"import {word}", code)
            self.assertNotIn(f"{word}check", code)

    def test_mcp_tools_register(self):
        try:
            from home_data import mcp_server
        except ImportError:
            self.skipTest("mcp 패키지가 없다 (pip install 'mcp>=2.3,<3')")
        self.assertTrue(callable(mcp_server.refine_next) and callable(mcp_server.refine_save))
        self.assertTrue(callable(mcp_server.refine_source))

    # ── 두 경로가 같은 조각·같은 확인표를 받고, 같은 결과로 반영된다 ──
    LONG = "".join(f"{n}번째 줄 — 신청자격·임대조건 안내 문장입니다.\n" for n in range(2500))  # 4만 자 남짓 → 조각 3개 이상

    def _db(self) -> FakeDb:
        return FakeDb([{**_row(), "attachment_text": self.LONG, "attachment_meta": _full()}])

    def _file_path(self, db) -> dict:
        """피클: ai-export 가 쓴 파일 — 모든 조각에 본문·확인표가 들어 있다."""
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "pending_refine.json"
            with mock.patch("home_data.cli.Supabase.from_env", return_value=db), contextlib.redirect_stdout(io.StringIO()):
                cli.main(["ai-export", "--out", str(out)])
            return json.loads(out.read_text(encoding="utf-8"))["items"][0]

    def _mcp_path(self, db) -> dict:
        """Claude: refine_next 는 앞 INLINE_CHARS 만 싣고, 나머지 조각은 refine_source 로 받는다."""
        item = ai_refine.queue(db, limit=10, inline_chars=ai_refine.INLINE_CHARS, today=TODAY)["items"][0]
        item["source_parts"] = [
            part if "text" in part else {k: v for k, v in ai_refine.source_part(db, item["id"], part["n"]).items() if k in ("n", "receipt", "text")}
            for part in item["source_parts"]
        ]
        return item

    def test_both_paths_read_same_parts_and_receipts(self):
        by_file, by_mcp = self._file_path(self._db()), self._mcp_path(self._db())
        self.assertGreaterEqual(len(by_file["source_parts"]), 3)
        self.assertEqual(by_file["source_parts"], by_mcp["source_parts"])
        self.assertEqual(by_file["source"], by_mcp["source"])
        self.assertEqual("".join(part["text"] for part in by_mcp["source_parts"]), self.LONG)

    def test_both_paths_apply_the_same(self):
        now = dt.datetime(2026, 12, 8, tzinfo=dt.UTC)
        reports = []
        for read in (self._file_path, self._mcp_path):
            db = self._db()
            receipts = [part["receipt"] for part in read(db)["source_parts"]]
            with mock.patch("home_data.indexnow.submit", return_value={"submitted": 0}):
                reports.append(ai_refine.apply(db, {"items": [{**_item(), "receipts": receipts}]}, now=now))
            self.assertEqual(db.rows["gh:844"]["status"], "published")
        self.assertEqual(reports[0], reports[1])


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
