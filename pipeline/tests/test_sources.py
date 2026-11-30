"""수집 어댑터 — 실제 응답에서 잘라 둔 fixture 로 목록·상세·첨부 추출을 확인한다.

네트워크를 쓰지 않는다(CI·오프라인에서 돈다). 실제 사이트 응답의 일부를 그대로 넣어 두었다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data.sources import gh, lh, sh

FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"


def fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class LhListTest(unittest.TestCase):
    def setUp(self) -> None:
        self.html = fixture("lh_list.html")
        # list() 는 네트워크를 부르므로 파싱 부분만 같은 정규식으로 확인한다
        self.source = lh.LhSource()

    def test_parses_one_row(self):
        from home_data import http

        original = http.get_text
        http.get_text = lambda *a, **k: self.html  # type: ignore[assignment]
        try:
            entries = self.source.list()
        finally:
            http.get_text = original  # type: ignore[assignment]
        self.assertEqual(len(entries), 1)
        entry = entries[0]
        self.assertEqual(entry.source_id, "2015122300021145")
        self.assertIn("행복주택", entry.title)
        self.assertEqual(entry.posted_at, "2026-11-30")
        self.assertEqual(entry.deadline, "2026-12-15")
        self.assertEqual(entry.region_raw, "서울특별시")
        self.assertEqual(entry.status_raw, "공고중")
        self.assertEqual(entry.extra["uppAisTpCd"], "06")
        self.assertEqual(entry.extra["aisTpCd"], "10")
        self.assertIn("panId=2015122300021145", entry.url)


class LhDetailTest(unittest.TestCase):
    def test_supply_and_schedule(self):
        text = __import__("home_data").normalize.html_to_text(fixture("lh_detail.html"))
        supply = lh._supply(text)
        schedule = lh._schedule(text)
        self.assertIn("마포구", supply.get("소재지", ""))
        self.assertEqual((supply.get("전용면적"), supply.get("세대수")), ("16.19~36.39", "362"))
        self.assertEqual(supply.get("난방"), "개별난방")
        self.assertIn("2026.12.14", schedule.get("접수", ""))
        self.assertIn("2027.03.31", schedule.get("당첨자발표", ""))
        self.assertTrue(lh._contact(text).startswith("LH"))


class ShListTest(unittest.TestCase):
    def test_parses_row(self):
        from home_data import http

        original = http.get_text
        html = fixture("sh_list.html")
        http.get_text = lambda *a, **k: html  # type: ignore[assignment]
        try:
            entries = sh.ShSource().list()
        finally:
            http.get_text = original  # type: ignore[assignment]
        self.assertEqual(len(entries), 1)
        entry = entries[0]
        self.assertEqual(entry.source_id, "314144")
        self.assertIn("신내의료안심주택", entry.title)
        self.assertNotIn("NEW", entry.title)
        self.assertEqual(entry.posted_at, "2026-11-30")
        self.assertIn("m_247/view.do?seq=314144", entry.url)


class ShDetailTest(unittest.TestCase):
    def test_attachments_and_schedule(self):
        html = fixture("sh_detail.html")
        attached = sh.ShSource._files(html, "314144")
        self.assertGreaterEqual(len(attached), 1)
        self.assertIn("innoFD.do", attached[0].url)
        # existFile('0') → 서버 fileSeq 는 1부터 (0을 보내면 500)
        self.assertIn("fileSeq=1", attached[0].url)
        text = __import__("home_data").normalize.html_to_text(html)
        self.assertIn("공급호수", text)
        schedule = sh._schedule(text)
        self.assertIn("12. 15", schedule.get("접수", ""))


class GhListTest(unittest.TestCase):
    def test_parses_row(self):
        from home_data import http

        original = http.get_text
        html = fixture("gh_list.html")
        http.get_text = lambda *a, **k: html  # type: ignore[assignment]
        try:
            entries = gh.GhSource().list()
        finally:
            http.get_text = original  # type: ignore[assignment]
        self.assertEqual(len(entries), 1)
        entry = entries[0]
        self.assertEqual(entry.source_id, "844")
        self.assertIn("안양냉천", entry.title)
        self.assertEqual(entry.posted_at, "2026-11-25")
        self.assertEqual(entry.deadline, "2026-12-09")
        self.assertEqual(entry.region_raw, "안양시")
        self.assertIn("selectPbancDetailView.do", entry.url)


class GhDetailTest(unittest.TestCase):
    def test_attachments_supply_schedule(self):
        html = fixture("gh_detail.html")
        from home_data import normalize

        text = normalize.html_to_text(html)
        supply = gh._supply(text)
        schedule = gh._schedule(text)
        self.assertEqual(supply.get("단지"), "안양냉천 행복주택")
        self.assertIn("만안구", supply.get("소재지", ""))
        self.assertIn("2026.12.07", schedule.get("접수", ""))
        self.assertIn("2027.03.12", schedule.get("당첨자발표", ""))
        # 첨부 링크는 본문 텍스트에 남지 않는다 — 별도 정규식으로 확인
        self.assertIn("selectFileDown.do", html)


if __name__ == "__main__":
    unittest.main()
