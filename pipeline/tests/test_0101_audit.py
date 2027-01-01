"""2027-01-01 점검 — 공공임대모아 lh:…1245·1246 금액 혼입 교정 회귀.

`reports/moa-4sites-audit-2027-01-01.md` 1-1 항목.

* lh:2015122300021245 ([경기남부] 신혼·신생아 매입임대주택Ⅰ) — xlsx 공급주택 표 금액 열이 10개다:
    [기본 보증금, 기본 월세, 증액전환시 하한기준액, 최대증액 보증금, 최대증액 월세] × 2구분(수급자 / 그 외)
  예전 8칸 가정이 하한기준액·최대증액 보증금을 기본으로 읽어 69,016,000~106,242,000원(최대증액)이 보증금이 됐고
  월세는 AI 요약의 두 조건(수급자 325,070 · 그 외 648,650)을 합친 값이 들어갔다.
  기본(그 외 소득 70% 이하): 보증금 14,942,000~28,542,000원 · 월 450,360~648,650원.
* lh:2015122300021246 ([경기남부] 신혼·신생아 매입임대주택Ⅱ 전세형) — 8열이지만 두 번째 짝이
  `보증금 최대감액시` 조건이다([기본, 월세, 최대감액 보증금, 월세] × 2구분 80% 이하/초과).
  기본(80% 이하): 보증금 108,778,000~187,372,000원 · 월 181,870~307,080원.
* AI 요약의 두 조건을 min~max 로 합치던 `summary_money` 도 첫 조건(기본)만 쓰도록 고친다.

fixture 는 2026-12-30 공고 첨부 xlsx 를 파이프라인 `attachments.extract_xlsx` 로 편 것에서 머리줄(안내·구분·조건·열 이름)과
극값 행을 그대로 옮겼다(1245: 131·135·36·18호, 1246: 156·67·1호).
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import ai_refine, normalize  # noqa: E402
from home_data.sources.base import fill_amount  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"
FIX_SQL = ROOT / "tools" / "fix_0101_home_lh1245_1246_amounts.sql"

SUMMARY_1245 = (
    "LH 경기남부지역본부가 군포·수원·안양·화성의 신혼·신생아 매입임대주택Ⅰ 142호 예비입주자를 모집합니다. "
    "기본 보증금 1,494만 2,000원~2,854만 2,000원·월 45만 360원~64만 8,650원(소득 70% 이하), "
    "수급자·차상위는 월 32만 5,070원~46만 2,610원입니다. 2027년 1월 11일~13일 LH청약플러스에서 접수합니다."
)
SUMMARY_1246 = (
    "LH 경기남부지역본부가 군포·오산의 신혼·신생아 매입임대주택Ⅱ(전세형) 256호 예비입주자를 모집합니다. "
    "기본 보증금 1억 877만 8,000원~1억 8,737만 2,000원·월 18만 1,870원~30만 7,080원(소득 80% 이하), "
    "80% 초과는 보증금 1억 2,431만 8,000원~2억 1,413만 9,000원·월 20만 2,590원~34만 2,770원입니다. "
    "2027년 1월 11일~13일 LH청약플러스에서 접수합니다."
)


def _fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class Lh1245TenColumnTableTest(unittest.TestCase):
    """10열 표 — 하한기준액·최대증액 열을 빼고 '그 외(소득 70% 이하)' 기본 조건만 읽는다."""

    def setUp(self) -> None:
        self.text = _fixture("lh1245_units.txt")

    def test_layout_reads_ten_columns_with_floor_column(self):
        lines = self.text.splitlines()
        header = next(i for i, line in enumerate(lines) if "임대보증금 | 월임대료" in line)
        layout = normalize._unit_table_layout(lines, header)
        self.assertEqual(layout["columns"], 10)
        self.assertEqual(layout["group_labels"], ["수급자, 지원대상 한부모가족, 차상위계층", "그외(소득 70%이하)"])
        self.assertEqual(normalize._primary_unit_block(layout["group_labels"], 2), 1)
        self.assertEqual(len(layout["blocks"]), 2)
        self.assertTrue(layout["has_conversion"])
        # 기본 짝은 0·1(첫 구분)과 5·6(그 외), 최대증액 짝은 3·4와 8·9 — 하한기준액 열(2·7)은 어느 짝도 아니다
        self.assertEqual(layout["blocks"][0]["basic"], {"deposit": 0, "rent": 1, "conversion": False})
        self.assertEqual(layout["blocks"][0]["conversion"], {"deposit": 3, "rent": 4, "conversion": False})
        self.assertEqual(layout["blocks"][1]["basic"], {"deposit": 5, "rent": 6, "conversion": False})
        self.assertEqual(layout["blocks"][1]["conversion"], {"deposit": 8, "rent": 9, "conversion": False})

    def test_basic_condition_is_other_70_percent_group(self):
        deposit, rent = normalize.rent_from_unit_table(self.text)
        self.assertEqual(deposit, (14_942_000, 28_542_000))
        self.assertEqual(rent, (450_360, 648_650))
        # 최대증액 보증금·수급자 월세가 섞이지 않는다
        self.assertNotIn(69_016_000, deposit)
        self.assertNotIn(106_242_000, deposit)
        self.assertNotIn(325_070, rent)

    def test_rent_money_matches(self):
        self.assertEqual(
            normalize.rent_money(self.text),
            ((14_942_000, 28_542_000), (450_360, 648_650)),
        )

    def test_max_conversion_rents_are_the_max_increase_monthly(self):
        conversion = normalize.max_conversion_rents(self.text)
        self.assertIn(180_360, conversion)   # 그 외 최대증액 월세(69,042,000 짝)
        self.assertIn(259_650, conversion)   # 최대증액 최고 월세
        self.assertNotIn(450_360, conversion)
        self.assertNotIn(648_650, conversion)
        self.assertNotIn(130_220, conversion)  # 하한기준액은 최대전환 월세가 아니다

    def test_amount_text(self):
        self.assertEqual(
            fill_amount(*normalize.rent_from_unit_table(self.text)),
            "보증금 1,494만 2,000원~2,854만 2,000원 · 월 45만 360원~64만 8,650원",
        )


class Lh1246MaxReductionTableTest(unittest.TestCase):
    """8열 표 — 뒤 짝이 '보증금 최대감액시'다. 80% 이하 기본 조건만 읽는다."""

    def setUp(self) -> None:
        self.text = _fixture("lh1246_units.txt")

    def test_layout_splits_two_income_groups(self):
        lines = self.text.splitlines()
        header = next(i for i, line in enumerate(lines) if "임대보증금 | 월임대료" in line)
        layout = normalize._unit_table_layout(lines, header)
        self.assertEqual(layout["columns"], 8)
        self.assertEqual(layout["group_labels"], ["신혼부부2(전세형) 소득80%이하", "신혼부부2(전세형) 소득80%초과"])
        self.assertEqual(normalize._primary_unit_block(layout["group_labels"], 2), 0)
        self.assertTrue(layout["has_conversion"])

    def test_basic_condition_is_80_percent_or_less(self):
        deposit, rent = normalize.rent_from_unit_table(self.text)
        self.assertEqual(deposit, (108_778_000, 187_372_000))
        self.assertEqual(rent, (181_870, 307_080))
        # 최대감액 보증금(10,878,000~)과 80% 초과 기본(최대 214,139,000)·최대감액 월세(904,810)가 섞이지 않는다
        self.assertNotIn(10_878_000, deposit)
        self.assertNotIn(214_139_000, deposit)
        self.assertNotIn(904_810, rent)
        self.assertNotIn(342_770, rent)

    def test_rent_money_matches(self):
        self.assertEqual(
            normalize.rent_money(self.text),
            ((108_778_000, 187_372_000), (181_870, 307_080)),
        )

    def test_max_conversion_rents_are_the_max_reduction_monthly(self):
        conversion = normalize.max_conversion_rents(self.text)
        self.assertIn(467_410, conversion)   # 80% 이하 최대감액 월세
        self.assertIn(798_830, conversion)
        self.assertNotIn(181_870, conversion)
        self.assertNotIn(307_080, conversion)

    def test_amount_text(self):
        self.assertEqual(
            fill_amount(*normalize.rent_from_unit_table(self.text)),
            "보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원",
        )


class SummaryMoneySingleConditionTest(unittest.TestCase):
    """AI 요약에 조건이 둘 이상이면 첫 조건(기본)만 읽는다 — 다른 조건끼리 min~max 를 합치지 않는다."""

    def test_1245_summary_uses_basic_condition_only(self):
        deposit, rent = normalize.summary_money(SUMMARY_1245)
        self.assertEqual(deposit, (14_942_000, 28_542_000))
        self.assertEqual(rent, (450_360, 648_650))
        self.assertNotIn(325_070, rent)

    def test_1246_summary_uses_basic_condition_only(self):
        deposit, rent = normalize.summary_money(SUMMARY_1246)
        self.assertEqual(deposit, (108_778_000, 187_372_000))
        self.assertEqual(rent, (181_870, 307_080))
        self.assertNotIn(214_139_000, deposit)
        self.assertNotIn(342_770, rent)

    def test_money_fields_fill_empty_row_with_single_condition(self):
        row = {"id": "lh:2015122300021245", "category": "매입·전세임대", "deposit_min": None, "rent_min": None, "amount": ""}
        fields = ai_refine._money_fields(row, SUMMARY_1245)
        self.assertEqual(fields["deposit_min"], 14_942_000)
        self.assertEqual(fields["deposit_max"], 28_542_000)
        self.assertEqual(fields["rent_min"], 450_360)
        self.assertEqual(fields["rent_max"], 648_650)
        self.assertEqual(fields["amount"], "보증금 1,494만 2,000원~2,854만 2,000원 · 월 45만 360원~64만 8,650원")

    def test_money_fields_1246(self):
        row = {"id": "lh:2015122300021246", "category": "매입·전세임대", "deposit_min": None, "rent_min": None, "amount": ""}
        fields = ai_refine._money_fields(row, SUMMARY_1246)
        self.assertEqual(fields["deposit_min"], 108_778_000)
        self.assertEqual(fields["deposit_max"], 187_372_000)
        self.assertEqual(fields["rent_min"], 181_870)
        self.assertEqual(fields["rent_max"], 307_080)


class Fix0101SqlTest(unittest.TestCase):
    """교정 SQL — 실제 행·컬럼·기본 조건 값과 멱등 조건."""

    def test_sql_targets_both_rows_and_correct_values(self):
        sql = FIX_SQL.read_text(encoding="utf-8")
        for needle in (
            "public.home_programs",
            "lh:2015122300021245",
            "lh:2015122300021246",
            "deposit_min = 14942000",
            "deposit_max = 28542000",
            "rent_min = 450360",
            "rent_max = 648650",
            "보증금 1,494만 2,000원~2,854만 2,000원 · 월 45만 360원~64만 8,650원",
            "1,494만 2,000원 ~ 2,854만 2,000원",
            "45만 360원 ~ 64만 8,650원 (월)",
            "deposit_min = 108778000",
            "deposit_max = 187372000",
            "rent_min = 181870",
            "rent_max = 307080",
            "보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원",
            "1억 877만 8,000원 ~ 1억 8,737만 2,000원",
            "18만 1,870원 ~ 30만 7,080원 (월)",
            "{rent,deposit}",
            "{rent,monthly}",
            "content_html = replace(",
            "begin;",
            "commit;",
        ):
            self.assertIn(needle, sql)

    def test_sql_is_idempotent_and_non_destructive(self):
        text = FIX_SQL.read_text(encoding="utf-8")
        sql = "\n".join(line for line in text.splitlines() if not line.lstrip().startswith("--")).lower()
        for forbidden in ("delete ", "drop ", "truncate ", "alter table"):
            self.assertNotIn(forbidden, sql)
        # 아직 틀린 값일 때만 고친다
        self.assertIn("and (deposit_min = 69016000 or deposit_max = 106242000 or rent_min = 325070)", sql)
        self.assertIn("and (deposit_min = 10878000 or deposit_max = 214139000 or rent_max = 904810)", sql)

    def test_sql_lives_in_tools_not_migrations(self):
        self.assertEqual(FIX_SQL.parent.name, "tools")


if __name__ == "__main__":
    unittest.main()
