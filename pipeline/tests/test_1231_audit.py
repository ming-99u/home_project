"""2026-12-31 점검 — 공공임대모아 유형 분류·최대전환 월세 교정.

`reports/moa-4sites-audit-2026-12-31.md` 2-2 항목의 회귀 시험.

* lh:2015122300021247([서울지역본부] 집주인 임대주택 예비입주자 모집공고(건설개량형))
  - 제목에 유형 낱말이 없어 본문 개인정보 동의서 문구 "행복주택 공급 시 …" 가 키워드 점수를 받아
    `행복주택` 으로 분류됐다. LH 는 매입·전세임대 중 건설개량형·매입형을 `집주인 임대주택` 이라 적는다.
  - `CATEGORY_KEYWORDS["매입·전세임대"]` 에 `집주인 임대주택`·`집주인임대` 를 더한다(제목 3배).
* lh:2015122300021250([경기남부] 수원시 청년 매입임대) — 최대전환 최저 월세(`8만 20원`) 혼입
  - 공고문 xlsx 공급주택 표는 `임대보증금 | 월임대료 | 최대전환시 임대보증금 | 최대전환시 월 임대료`
    4열 × 2묶음(순위)이다. 8칸을 [보증금, 월세] 짝으로 차례로 읽던 `rent_from_unit_table` 이
    최대전환시 월세 80,020원을 최저 월세로 잡았다. 기본 조건은 월 199,520~392,480원.
  - `rent_from_unit_table`·`rent_money`·`money_table` 은 최대전환 문맥의 월세를 최저 월세 후보에서 뺀다.
  - 이미 80,020원으로 굳은 글은 `ai_refine._money_fields` 가 AI 요약의 기본 월세(19만 9,520원~)로 덮는다.

fixture: `lh1250_units.txt` — 2026-12-31 내려받은 첨부 본문에서 임대조건 안내(15~22행)와
xlsx 공급주택 표 머리글·대표 3행(301호 8칸, 1001호 9칸, 1012호 최고 월세 행)을 그대로 옮겼다.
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
SQL_1247 = ROOT / "tools" / "fix_1231_home_lh1247_category.sql"
SQL_1250 = ROOT / "tools" / "fix_1231_home_lh1250_rent.sql"

TITLE_1247 = "[서울지역본부] 집주인 임대주택 예비입주자 모집공고(건설개량형)"
BODY_1247 = (
    "공고일 현재 무주택세대구성원 … 개인정보 수집 및 제3자 제공 동의서 "
    "행복주택 공급 시 남성에게만 해당하는 사항입니다."
)
SUMMARY_1250 = (
    "LH 경기남부지역본부가 수원시 권선구 평동 도시형생활주택(원룸형) 168호의 청년 매입임대 "
    "예비입주자를 모집합니다. 공고일 현재 무주택 미혼 청년(만 19~39세) 또는 대학생·취업준비생이 "
    "대상이고, 보증금 100만~200만원·월 19만 9,520원~39만 2,480원입니다. 2027년 1월 11일 10시부터 "
    "13일 오후 4시까지 LH청약플러스에서 접수합니다."
)


def _fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class Category1247Test(unittest.TestCase):
    """집주인 임대주택(건설개량형) — 본문 '행복주택' 문구보다 제목의 유형 표기를 믿는다."""

    def test_jipjuin_rental_is_purchase_lease(self):
        self.assertEqual(normalize.classify(TITLE_1247, BODY_1247, default="행복주택"), "매입·전세임대")

    def test_maintenance_variant_still_purchase_lease(self):
        title = "[서울] 집주인 임대주택(매입형) 예비입주자 모집공고"
        self.assertEqual(normalize.classify(title, "행복주택 공급 시 …"), "매입·전세임대")

    def test_keywords_declared(self):
        words = dict(normalize.CATEGORY_KEYWORDS["매입·전세임대"])
        self.assertEqual(words.get("집주인 임대주택"), 6)
        self.assertEqual(words.get("집주인임대"), 6)

    def test_happy_housing_title_still_happy(self):
        self.assertEqual(normalize.classify("서울 행복주택 예비입주자 모집", "국민임대 안내"), "행복주택")


class Rent1250MaxConversionTest(unittest.TestCase):
    """최대전환시 월세(80,020원)는 기본 조건 월세(199,520원~)가 아니다."""

    def setUp(self) -> None:
        self.text = _fixture("lh1250_units.txt")

    def test_rent_money_reads_basic_condition(self):
        self.assertEqual(
            normalize.rent_money(self.text),
            ((1_000_000, 2_000_000), (199_520, 392_480)),
        )

    def test_unit_table_rent_excludes_max_conversion(self):
        _, rent = normalize.rent_from_unit_table(self.text)
        self.assertEqual(rent, (199_520, 392_480))
        self.assertNotIn(80_020, rent)

    def test_max_conversion_rents_are_identified(self):
        conv = normalize.max_conversion_rents(self.text)
        self.assertIn(80_020, conv)
        self.assertNotIn(199_520, conv)

    def test_amount_text_matches_live_summary(self):
        self.assertEqual(
            fill_amount(*normalize.rent_money(self.text)),
            "보증금 100만원~200만원 · 월 19만 9,520원~39만 2,480원",
        )

    def test_label_with_max_conversion_context_is_skipped(self):
        text = "최대전환시 월 임대료 80,020원\n임대보증금 1,000,000원"
        deposit, rent = normalize.rent_money(text)
        self.assertEqual(deposit, (1_000_000, 1_000_000))
        self.assertEqual(rent, (None, None))

    def test_money_table_skips_max_conversion_quadruple(self):
        text = "최대전환시 임대보증금 24,900,000 계약금 7,000,000 잔금 17,900,000 월임대료 80,020"
        self.assertEqual(normalize.money_table(text), ((None, None), (None, None)))
        basic = "임대보증금 24,900,000 계약금 7,000,000 잔금 17,900,000 월임대료 80,020"
        self.assertEqual(normalize.money_table(basic), ((24_900_000, 24_900_000), (80_020, 80_020)))


class MoneyFields1250Test(unittest.TestCase):
    """이미 최대전환 최저값으로 굳은 rent_min 은 AI 요약의 기본 월세로 덮는다."""

    def _row(self, **extra):
        row = {
            "id": "lh:2015122300021250",
            "category": "매입·전세임대",
            "deposit_min": 1_000_000,
            "deposit_max": 2_000_000,
            "rent_min": 80_020,
            "rent_max": 392_480,
            "amount": "보증금 100만원~200만원 · 월 8만 20원~39만 2,480원",
        }
        row.update(extra)
        return row

    def test_summary_rent_parses_man_won_with_remainder(self):
        deposit, rent = normalize.summary_money(SUMMARY_1250)
        self.assertEqual(deposit, (1_000_000, 2_000_000))
        self.assertEqual(rent, (199_520, 392_480))

    def test_max_conversion_min_is_overridden_by_summary(self):
        fields = ai_refine._money_fields(self._row(), SUMMARY_1250)
        self.assertEqual(fields["rent_min"], 199_520)
        self.assertEqual(fields["rent_max"], 392_480)
        self.assertEqual(fields["amount"], "보증금 100만원~200만원 · 월 19만 9,520원~39만 2,480원")

    def test_override_verified_against_attachment_text(self):
        row = self._row(attachment_text=_fixture("lh1250_units.txt"))
        fields = ai_refine._money_fields(row, SUMMARY_1250)
        self.assertEqual(fields["rent_min"], 199_520)

    def test_correct_basic_row_is_left_alone(self):
        row = self._row(
            rent_min=199_520,
            amount="보증금 100만원~200만원 · 월 19만 9,520원~39만 2,480원",
        )
        self.assertEqual(ai_refine._money_fields(row, SUMMARY_1250), {})

    def test_different_rent_max_is_not_overridden(self):
        # 요약이 1순위만 옮겨 상한이 다르면 규칙값을 덮지 않는다
        row = self._row()
        self.assertEqual(
            ai_refine._money_fields(row, "보증금 100만~200만원 · 월 19만 9,520원~32만 1,280원입니다."),
            {},
        )


class SqlFileTest(unittest.TestCase):
    """교정 SQL — 멱등 조건(아직 그 값일 때만)과 실제 행·컬럼."""

    def test_1247_category_sql(self):
        sql = SQL_1247.read_text(encoding="utf-8")
        for needle in (
            "lh:2015122300021247",
            "set category = '매입·전세임대'",
            "and category = '행복주택'",
            "begin;",
            "commit;",
        ):
            self.assertIn(needle, sql)

    def test_1250_rent_sql(self):
        sql = SQL_1250.read_text(encoding="utf-8")
        for needle in (
            "lh:2015122300021250",
            "rent_min = 199520",
            "rent_max = 392480",
            "and rent_min = 80020",
            "보증금 100만원~200만원 · 월 19만 9,520원~39만 2,480원",
            "begin;",
            "commit;",
        ):
            self.assertIn(needle, sql)

    def test_sql_is_in_tools_not_migrations(self):
        self.assertEqual(SQL_1247.parent.name, "tools")
        self.assertEqual(SQL_1250.parent.name, "tools")


if __name__ == "__main__":
    unittest.main()
