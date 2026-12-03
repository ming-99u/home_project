"""파이프라인 — 슬러그·상태·가공 행 갱신·DB payload 모양."""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import pipeline
from home_data.models import NormalizedProgram


def program(**kwargs) -> NormalizedProgram:
    base = dict(
        source="gh",
        source_id="844",
        name="안양냉천 경기행복주택 입주자 모집 공고",
        url="https://apply.gh.or.kr/sb/sr/sr7150/selectPbancDetailView.do?pbancNo=844",
        category="행복주택",
        region="경기",
        district="안양시",
        provider="GH",
        agency="GH",
        complex_name="안양냉천 행복주택",
        amount="보증금 3,900만원 · 월 15만원",
        apply_start="2026-12-07",
        apply_end="2026-12-09",
        deadline="2026-12-09",
        posted_at="2026-11-25",
        deposit_min=39_000_000,
        deposit_max=39_000_000,
        rent_min=150_000,
        rent_max=150_000,
        attachment_text="임대보증금 39,000,000원 / 월임대료 150,000원",
        extra={"supply": {"단지": "안양냉천 행복주택"}},
    )
    base.update(kwargs)
    return NormalizedProgram(**base)


class SlugTest(unittest.TestCase):
    def test_slug(self):
        self.assertEqual(pipeline.slug_for("lh", "2015122300021145"), "lh-2015122300021145")
        self.assertEqual(pipeline.slug_for("GH", "844"), "gh-844")


class StatusTest(unittest.TestCase):
    def test_expired_when_ended(self):
        past = (dt.date.today() - dt.timedelta(days=3)).isoformat()
        row = pipeline.program_to_row(program(apply_end=past, deadline=past))
        self.assertEqual(row["status"], "expired")

    def test_published_when_open(self):
        future = (dt.date.today() + dt.timedelta(days=10)).isoformat()
        row = pipeline.program_to_row(program(apply_end=future, deadline=future))
        self.assertEqual(row["status"], "published")


class RowTest(unittest.TestCase):
    def test_row_has_rental_fields(self):
        row = pipeline.program_to_row(program(), refined={"guide": {"rent": {}}, "pitfalls": [], "checklist_docs": []})
        self.assertEqual(row["provider_name"], "GH")
        self.assertEqual(row["managing_agency"], "GH")
        self.assertEqual(row["complex_name"], "안양냉천 행복주택")
        self.assertEqual(row["deposit_min"], 39_000_000)
        self.assertEqual(row["rent_max"], 150_000)
        self.assertEqual(row["slug"], "gh-844")

    def test_upsert_payload_keys(self):
        row = pipeline.program_to_row(program())
        payload = pipeline.upsert_payload(row)
        for key in ("id", "slug", "provider_name", "complex_name", "deposit_min", "rent_min", "content_hash"):
            self.assertIn(key, payload)
        self.assertEqual(payload["id"], "gh:844")

    def test_roundtrip_row_to_program(self):
        row = pipeline.program_to_row(program())
        back = pipeline.row_to_program(row)
        self.assertEqual(back.agency, "GH")
        self.assertEqual(back.deposit_max, 39_000_000)
        self.assertEqual(back.extra["supply"]["단지"], "안양냉천 행복주택")


class RefineRowsTest(unittest.TestCase):
    def test_refine_rows_adds_guide(self):
        rows = [pipeline.program_to_row(program())]
        refined, changed = pipeline.refine_rows(rows)
        self.assertEqual(len(refined), 1)
        self.assertGreaterEqual(changed, 0)
        self.assertIn("guide", refined[0])
        self.assertIsInstance(refined[0]["pitfalls"], list)


class ApplyRowsTest(unittest.TestCase):
    """apply_rows — 하루 신규 상한(건너뜀)과 마감 내림을 호출부까지 전달하는지."""

    class FakeDb:
        def __init__(self, results, closed=0):
            self.results = list(results)
            self.closed = closed
            self.upserts = []
            self.refined = 0
            self.close_calls = 0

        def upsert_program(self, payload, max_new=30):
            self.upserts.append((payload["id"], max_new))
            return self.results.pop(0) if self.results else "updated"

        def apply_refined(self, payload):
            self.refined += 1
            return "applied"

        def close_expired(self):
            self.close_calls += 1
            return self.closed

    def _rows(self, count):
        return [pipeline.upsert_payload(pipeline.program_to_row(program(source_id=str(900 + i)))) for i in range(count)]

    def test_max_new_is_passed_to_every_row(self):
        db = self.FakeDb(["inserted", "updated", "unchanged"])
        pipeline.apply_rows(self._rows(3), db, max_new=7)
        self.assertEqual([m for _, m in db.upserts], [7, 7, 7])

    def test_skipped_row_is_not_refined(self):
        db = self.FakeDb(["inserted", "skipped", "updated"])
        counts = pipeline.apply_rows(self._rows(3), db)
        self.assertEqual(counts["skipped"], 1)
        self.assertEqual(counts["inserted"], 1)
        self.assertEqual(db.refined, 2)  # 건너뛴 새 글은 해설도 반영하지 않는다

    def test_default_cap_is_30(self):
        db = self.FakeDb(["inserted"])
        pipeline.apply_rows(self._rows(1), db)
        self.assertEqual(db.upserts[0][1], 30)

    def test_closed_sweep_runs_after_apply(self):
        db = self.FakeDb(["inserted"], closed=4)
        counts = pipeline.apply_rows(self._rows(1), db)
        self.assertEqual(db.close_calls, 1)
        self.assertEqual(counts["closed"], 4)

    def test_close_can_be_skipped(self):
        db = self.FakeDb(["inserted"], closed=4)
        counts = pipeline.apply_rows(self._rows(1), db, close_expired=False)
        self.assertEqual(db.close_calls, 0)
        self.assertEqual(counts["closed"], 0)

    def test_dry_run_touches_nothing(self):
        db = self.FakeDb([], closed=4)
        counts = pipeline.apply_rows(self._rows(2), db, dry_run=True)
        self.assertEqual(db.upserts, [])
        self.assertEqual(db.close_calls, 0)
        self.assertEqual(counts["uploaded"], 2)


class RetiredListTest(unittest.TestCase):
    """retired.json — 규칙 변경 전에 들어간 글 내리기 목록."""

    def test_reads_ids_from_file(self):
        import json
        import tempfile

        from home_data.cli import _retired_ids

        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / "retired.json"
            path.write_text(
                json.dumps({"retired": [{"id": "sh:314317"}, "lh:0000061214", {"slug": "no-id"}]}),
                encoding="utf-8",
            )
            self.assertEqual(_retired_ids(path), ["sh:314317", "lh:0000061214"])

    def test_missing_file_is_empty(self):
        from home_data.cli import _retired_ids

        self.assertEqual(_retired_ids(pathlib.Path("없는파일.json")), [])

    def test_retire_patch_shape(self):
        """retire_programs 는 id 목록으로 status='expired' PATCH 를 보내고 내려간 건수를 돌려준다."""
        from home_data.supabase import Supabase

        calls: list[tuple[str, str, dict, str | None]] = []

        class Fake(Supabase):
            def __init__(self) -> None:  # noqa: D401 — URL·키 없이 호출 모양만 본다
                super().__init__("https://example.supabase.co", "service-key")

            def _request(self, method, path, payload=None, *, prefer=None):  # type: ignore[override]
                calls.append((method, path, payload or {}, prefer))
                return [{"id": "sh:314317"}]

        self.assertEqual(Fake().retire_programs(["sh:314317", "lh:0000061214"]), 1)
        method, path, payload, prefer = calls[0]
        self.assertEqual(method, "PATCH")
        self.assertIn("id=in.(sh:314317,lh:0000061214)", path)
        self.assertEqual(payload["status"], "expired")
        self.assertEqual(prefer, "return=representation")

    def test_retire_skips_empty(self):
        from home_data.supabase import Supabase

        self.assertEqual(Supabase("https://example.supabase.co", "k").retire_programs([]), 0)



if __name__ == "__main__":
    unittest.main()
