"""2026-12-27 점검 — 공공임대모아 파이프라인 회귀.

* `lh:…1226`(전북 신혼·신생아 매입임대Ⅰ · 109호) 금액 오추출 — 최저 보증금 549만원 vs 실제 401만 8,000원
  표 5~68호(효자도담하우스 64호)가 `임대조건 산정중(추후 안내예정)` 이고, 면적이 소수로 풀린
  `59.688000000000002`·`17.9024`·`77.590400000000002` 의 소수 조각을 `_ROW_MONEY` 가 금액으로 세어
  유효한 (보증금, 월세) 쌍 0 → 표를 닫았다(1~4호만 반영: 5,490,000 / 106,830).
  이제 ① `산정중`·`추후 안내` 행은 continue ② `_ROW_MONEY` 는 소수점·숫자에 붙은 조각을 버린다.
  실제 첨부 표(`fixtures/lh1226_units.txt`) → deposit 4,018,000~47,212,000 · rent 66,590~296,120.
  (2027-01-01: 표 머리글의 열 이름으로 기본 열만 읽도록 바꾸며, 최대전환 보증금을 deposit 에서 뺀다
   → deposit 4,018,000~9,810,000 · rent 66,590~296,120 그대로.)
* 회귀 0: `lh:…1227` · `sh:315155` · `lh:…1225` · `lh:…1206` (실제 첨부 표 발췌 fixture).
* 교정 SQL: `pipeline/tools/fix_1227_home_lh1226.sql` (실행하지 않고 파일만 둔다).

fixture 는 첨부 본문 추출본에서 표 부분을 그대로 옮겼다(PART 구분선만 뺐다). 1226·1225 표 머리글에는
`최대전환시`(전환) 가 있어 표 머리글이 아니라 그 앞의 안내 한 줄이 표를 여는 자리라, 그 줄부터 옮겼다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize  # noqa: E402
from home_data.sources.base import fill_amount  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"
FIX_SQL = ROOT / "tools" / "fix_1227_home_lh1226.sql"


def _fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class Lh1226RentSangjungTest(unittest.TestCase):
    """산정중 행을 건너뛰고, 면적 소수 조각을 금액으로 세지 않는다 (2026-12-27 lh:…1226)."""

    def test_real_attachment_table_reads_past_sangjung_rows(self):
        # 2027-01-01: 기본 임대보증금만 쓴다 — 최대전환 보증금(최대 47,212,000)은 빠진다
        self.assertEqual(
            normalize.rent_from_unit_table(_fixture("lh1226_units.txt")),
            ((4_018_000, 9_810_000), (66_590, 296_120)),
        )

    def test_amount_text_matches_summary(self):
        # 같은 글의 요약·FAQ(401만 8,000원 / 6만 6,590원)와 같은 금액이 된다
        self.assertEqual(
            fill_amount((4_018_000, 47_212_000), (66_590, 296_120)),
            "보증금 401만 8,000원~4,721만 2,000원 · 월 6만 6,590원~29만 6,120원",
        )

    def test_decimal_area_is_not_money(self):
        self.assertEqual(normalize._ROW_MONEY.findall("59.688000000000002 | 17.9024 | 77.590400000000002"), [])
        # 금액·쉼표 앞 공백은 그대로 읽는다
        self.assertEqual(
            normalize._ROW_MONEY.findall("8720000 | 166,930 | 37 ,620,000"),
            ["8720000", "166,930", "37 ,620,000"],
        )

    def test_sangjung_row_does_not_close_the_table(self):
        header = (
            "지역 | 명 | 주소 | 호 | 전용 면적 | 주거공용 면적 | 면적계 | 방수 | 층수 | 승강기 유무 | 주택유형 "
            "| 임대보증금 | 월임대료 | 임대보증금 | 월임대료"
        )
        rows = [
            "1 | 전북지역본부 | 전북 | 매입다가구 | 전북 전주시 | 101 | 전북전주시 | 84.54 | 30.75 | 115.29 "
            "| 3 | 18층 | Y | 아파트 | 8,720,000 | 166,930 | 8,720,000 | 229,540",
            "5 | 전북지역본부 | 전북 | 매입다가구 | 전북 전주시 | 201 | 전북전주시 | 59.688000000000002 | 17.9024 "
            "| 77.590400000000002 | 2 | 2층 | Y | 오피스텔 | 임대조건 산정중(추후 안내예정)",
            "69 | 전북지역본부 | 전북 | 매입다가구 | 전북 전주시 | 302 | 전북전주시 | 59.41 | 28.46 | 87.87 "
            "| 3 | 3층 | Y | 다가구주택 | 4,018,000 | 66,590 | 47,212,000 | 296,120",
        ]
        self.assertEqual(
            normalize.rent_from_unit_table("\n".join([header, *rows])),
            ((4_018_000, 47_212_000), (66_590, 296_120)),
        )


class RentTableRegressionTest(unittest.TestCase):
    """표 파서를 바꿔도 기존 표본의 값은 그대로다(회귀 0)."""

    def test_lh1227_unchanged(self):
        self.assertEqual(
            normalize.rent_from_unit_table(_fixture("lh1227_units.txt")),
            ((30_562_000, 137_749_000), (44_830, 147_150)),
        )

    def test_lh1206_unchanged(self):
        self.assertEqual(
            normalize.rent_from_unit_table(_fixture("lh1206_units.txt")),
            ((5_291_000, 13_349_000), (122_950, 479_480)),
        )

    def test_lh1225_unchanged(self):
        # 2026-12-31: 최대전환시 월세는 최저 월세 후보에서 뺀다(lh:…1250) — 52,610(2·3순위 최대전환)→71,040(기본)
        # 2027-01-01: 보증금도 기본 열만 쓴다 — 최대전환 보증금(최대 33,700,000)을 빼면 100만~200만원.
        self.assertEqual(
            normalize.rent_from_unit_table(_fixture("lh1225_units.txt")),
            ((1_000_000, 2_000_000), (71_040, 264_320)),
        )

    def test_lh1226_deposit_is_basic_column_only(self):
        # 2027-01-01: 최대전환시 보증금(최대 47,212,000)은 기본 임대보증금이 아니다 — 기본 최대 9,810,000
        deposit, rent = normalize.rent_from_unit_table(_fixture("lh1226_units.txt"))
        self.assertEqual(deposit, (4_018_000, 9_810_000))
        self.assertEqual(rent, (66_590, 296_120))

    def test_sh315155_unchanged(self):
        text = _fixture("sh315155_jeonse.txt")
        self.assertEqual(normalize.rent_from_unit_table(text), ((None, None), (None, None)))
        self.assertEqual(normalize.jeonse_table(text), (156_000_000, 1_388_400_000))
        self.assertEqual(
            normalize.rent_money(text),
            ((156_000_000, 1_388_400_000), (None, None)),
        )


class FixSqlTest(unittest.TestCase):
    """교정 SQL — 멱등 조건과 함께 1226 구조화 금액·amount·guide 금액을 담는다."""

    def test_sql_targets_real_row_and_columns(self):
        sql = FIX_SQL.read_text(encoding="utf-8")
        for needle in (
            "lh:2015122300021226",
            "deposit_min = 4018000",
            "deposit_max = 47212000",
            "rent_min = 66590",
            "rent_max = 296120",
            "amount = '보증금 401만 8,000원~4,721만 2,000원 · 월 6만 6,590원~29만 6,120원'",
            "'{rent,deposit}'",
            "'401만 8,000원 ~ 4,721만 2,000원'",
            "'{rent,monthly}'",
            "'6만 6,590원 ~ 29만 6,120원 (월)'",
            "'{quick,amount}'",
            "begin;",
            "commit;",
        ):
            self.assertIn(needle, sql)


if __name__ == "__main__":
    unittest.main()
