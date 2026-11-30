"""1차 가공 — 공급 유형·지역·날짜·금액 규칙."""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize


class ClassifyTest(unittest.TestCase):
    def test_each_type(self):
        cases = {
            "서울가좌,휘경 행복주택 예비입주자 모집공고(2026.11.30)": "행복주택",
            "안양냉천 경기행복주택 입주자 모집 공고": "행복주택",
            "다산메트로3단지 국민임대주택 예비입주자 모집공고": "국민임대",
            "나주용산1 영구임대주택 예비입주자 모집": "영구임대",
            "2026년 제2차 보증금지원형 장기안심주택 입주자 모집공고": "장기전세·안심주택",
            "2026-2차 신내의료안심주택 잔여세대 입주자 모집공고": "장기전세·안심주택",
            "청년 매입임대주택 우선공급 입주자 모집공고": "매입·전세임대",
            "2026년 전세임대 입주자 모집 공고": "매입·전세임대",
            "신혼희망타운 입주자 모집 공고": "신혼희망타운",
        }
        for title, expected in cases.items():
            self.assertEqual(normalize.classify(title), expected, title)

    def test_title_wins_over_body(self):
        body = "국민임대주택 소득·자산 기준 안내"
        self.assertEqual(normalize.classify("행복주택 예비입주자 모집", body), "행복주택")

    def test_default(self):
        self.assertEqual(normalize.classify("안내"), "행복주택")
        self.assertEqual(normalize.classify("안내", default="국민임대"), "국민임대")


class RegionTest(unittest.TestCase):
    def test_sido_names(self):
        self.assertEqual(normalize.normalize_region("서울특별시"), ("서울", ""))
        self.assertEqual(normalize.normalize_region("경기도"), ("경기", ""))
        self.assertEqual(normalize.normalize_region("전남광주통합특별시"), ("광주", ""))

    def test_city_to_sido(self):
        self.assertEqual(normalize.normalize_region("안양시"), ("경기", "안양시"))
        self.assertEqual(normalize.normalize_region("남양주시"), ("경기", "남양주시"))
        self.assertEqual(normalize.normalize_region("중랑구"), ("서울", "중랑구"))

    def test_region_with_district(self):
        sido, district = normalize.normalize_region("서울특별시 중랑구")
        self.assertEqual(sido, "서울")
        self.assertEqual(district, "중랑구")

    def test_unknown(self):
        self.assertEqual(normalize.normalize_region(""), ("전국", ""))
        self.assertEqual(normalize.normalize_region("어딘가"), ("전국", "어딘가"))


class DateTest(unittest.TestCase):
    def test_ymd(self):
        self.assertEqual(normalize.ymd("2026.11.30"), "2026-11-30")
        self.assertEqual(normalize.ymd("2026-1-5"), "2026-01-05")
        self.assertEqual(normalize.ymd("2026년 3월 5일"), "2026-03-05")
        self.assertIsNone(normalize.ymd("없음"))

    def test_period(self):
        start, end = normalize.parse_period("접수기간 : 2026.12.07 10:00 ~ 2026.12.09 17:00")
        self.assertEqual((start, end), ("2026-12-07", "2026-12-09"))

    def test_period_same_year(self):
        start, end = normalize.parse_period("인터넷 접수: 2026. 12. 15.(화) 10:00 ~ 12. 17.(목) 17:00")
        self.assertEqual((start, end), ("2026-12-15", "2026-12-17"))

    def test_deadline(self):
        self.assertEqual(normalize.parse_deadline("2026.12.09.(수) 까지"), "2026-12-09")

    def test_status(self):
        import datetime as dt

        today = dt.date(2026, 11, 30)
        self.assertEqual(normalize.recruit_status("2026-12-07", "2026-12-09", today), "soon")
        self.assertEqual(normalize.recruit_status("2026-11-01", "2027-01-30", today), "open")
        self.assertEqual(normalize.recruit_status("2026-11-01", "2026-11-20", today), "closed")


class MoneyTest(unittest.TestCase):
    def test_won(self):
        self.assertEqual(normalize.won("39,900,000원"), 39_900_000)
        self.assertEqual(normalize.won("3억 9,900만원"), 399_000_000)
        self.assertEqual(normalize.won("15만원"), 150_000)
        self.assertIsNone(normalize.won("없음"))

    def test_money_values_and_range(self):
        text = (
            "임대보증금 39,900,000원 / 월임대료 150,000원\n"
            "임대보증금 45,000,000원 / 월임대료 120,000원"
        )
        deposits = normalize.money_values(text, labels=("임대보증금",), lo=100_000, hi=900_000_000)
        self.assertEqual(normalize.money_range(deposits), (39_900_000, 45_000_000))
        rents = normalize.money_values(text, labels=("월임대료",), lo=10_000, hi=3_000_000)
        self.assertEqual(normalize.money_range(rents), (120_000, 150_000))

    def test_ignores_out_of_range(self):
        values = normalize.money_values("보증금 1,200,000,000원", labels=("보증금",), lo=100_000, hi=900_000_000)
        self.assertEqual(values, [])


if __name__ == "__main__":
    unittest.main()
