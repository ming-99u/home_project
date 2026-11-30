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


if __name__ == "__main__":
    unittest.main()
