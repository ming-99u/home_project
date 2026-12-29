"""2026-12-25 점검 — 공공임대모아 파이프라인 회귀.

* `sh:315491`(2026년 제2차 일반주택형 미리내집 · 신혼·신생아 매입임대Ⅱ) 금액 오추출
  — SH '상세' 공급주택목록 8열 표(기본 60%·70% + 전세형 상한 천원 열)를 `sh_detail_table` 이 읽고,
    `rent_from_unit_table` 은 보증금 후보를 월세와 **짝지어 소비**한다. PDF 글자 추출의
    `37 ,620,000`(쉼표 앞 공백)도 한 금액으로 읽는다.
    기대: deposit 37,620,000~107,730,000 · rent 387,600~1,110,200
* `sh:315491` 전환 문장 — SH 는 "전환요율" 표기이고 방향별 이율이 다르다(월세→보증금 6.7%, 보증금→월세 2.5%).
  목차 줄(`임대기간 및 임대조건 ........ 12`)은 rent.note 로 쓰지 않는다.
* `lh:…1236`·`…1237` 만원 절사 · `lh:…1203` 월세 누락 — `ai_refine._money_fields` 가 구조값이 있으면
  `amount` 를 다시 계산해 다르면 갱신한다.
* `sources/gh.py` 목록 재시도 1 → 3.
* 교정 SQL: `pipeline/tools/fix_1225_home_sh315491.sql` (실행하지 않고 파일만 둔다).

원문 조각은 실제 공고문(첨부)에서 그대로 잘라 왔다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import ai_refine, normalize, refine  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402
from home_data.sources import gh  # noqa: E402
from home_data.sources.base import fill_amount  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIX_SQL = ROOT / "tools" / "fix_1225_home_sh315491.sql"

# ── sh:315491 실제 공고문 [상세] 공급주택목록 표 머리글 + 최소·최대 행 ─────────────
SH_HEADER = (
    "번 자치구 대상단지 주택형 전용면적 방(개) 동 호 임대보증금(원) 임대료(원) 임대보증금(천원) 임대료(원) "
    "임대보증금(원) 임대료(원) 임대보증금(천원) 임대료(원)"
)
SH_ROW_MAX = "28 강서구 스타힐스 2A 5 7.762 1 0603 92,340,000 951,600 228,690  190,300 107 ,730,000   1,110,200 266,810 222,000 "
SH_ROW_37 = "37 구로구 아이유하임 3A 57 .292 1 0302 83,520,000 860,700 206,850  172,100 97 ,440,000 1,004,100 241,310 200,800 "
SH_ROW_MIN = "79 도봉구 연자리 5A 48.7 3 1 0203 37 ,620,000 387 ,600  93,160  77 ,500 43,890,000 452,300 108,700  90,400 "
SH_TABLE = "\n".join([SH_HEADER, SH_ROW_MAX, SH_ROW_37, SH_ROW_MIN])

# ── sh:315491 상호전환 안내 (실제 PDF 글자 추출 그대로) ─────────────────────────
SH_CONVERSION = "\n".join(
    [
        "상호",
        "전환",
        "제도",
        "월임대료를 ",
        "보증금으로 전환",
        "보증금 ↑, 월 임대료 ↓",
        "•  전환비율 : 주택에 따라 표시된 월 임대료의 최대 80%(전세형)까지 보증금으로 ",
        "전환가능",
        "• 전환요율 : 연 6.7%",
        "   예시) 임대료 10,000원 당 보증금 약 180만원 추가납부",
        "보증금을 ",
        "월임대료로 전환",
        "보증금 ↓, 월 임대료 ↑",
        "• 전환비율 : 표시된 보증금의 최대 60%까지 월임대료로 전환가능",
        "• 전환요율 : 연 2.5%",
        "   예시) 보증금 1,000,000원 당 월임대료 약 2,000원 매월 추가납부",
    ]
)

# ── sh:315491 목차 줄 (rent.note 로 새던 값) ───────────────────────────────────
SH_TOC = "3. 임대기간 및 임대조건  ................................................................................................. 12"


class ShDetailTableTest(unittest.TestCase):
    """SH 8열 상세표 — 기본열(보증금 원·월세 원)만 읽고 천원 열을 보증금 후보로 세지 않는다."""

    def test_full_range_from_basic_columns(self):
        self.assertEqual(
            normalize.sh_detail_table(SH_TABLE),
            ((37_620_000, 107_730_000), (387_600, 1_110_200)),
        )
        self.assertEqual(
            normalize.money_table(SH_TABLE),
            ((37_620_000, 107_730_000), (387_600, 1_110_200)),
        )
        self.assertEqual(
            normalize.rent_money(SH_TABLE),
            ((37_620_000, 107_730_000), (387_600, 1_110_200)),
        )

    def test_comma_spacing_variants_are_same_amount(self):
        # PDF 추출의 `37 ,620,000` 과 깨끗한 `37,620,000` 이 같은 범위를 만든다
        clean = "\n".join(
            line.replace(" ,", ",").replace(" , ", ", ")
            for line in SH_TABLE.splitlines()
        )
        self.assertEqual(
            normalize.rent_money(clean),
            ((37_620_000, 107_730_000), (387_600, 1_110_200)),
        )
        self.assertEqual(normalize._num_value("37 ,620,000"), 37_620_000)
        self.assertEqual([v for _, v in normalize._number_spans("37 ,620,000 387 ,600")], [37_620_000, 387_600])

    def test_old_wrong_pair_is_gone(self):
        # 예전에는 70% 월세 1,004,100 을 보증금으로, 천원 보증금 241,310 을 월세로 잡았다
        deposit, rent = normalize.rent_money(SH_TABLE)
        self.assertNotIn(1_004_100, deposit)
        self.assertNotIn(241_310, rent)
        self.assertEqual(deposit[0], 37_620_000)
        self.assertEqual(rent[0], 387_600)

    def test_rent_from_unit_table_consumes_pairs(self):
        # 8열 표에 대해 마지막 그물인 rent_from_unit_table 도 같은 범위를 만든다(짝 소비)
        self.assertEqual(
            normalize.rent_from_unit_table(SH_TABLE),
            ((37_620_000, 107_730_000), (387_600, 1_110_200)),
        )

    def test_amount_line_matches_audit(self):
        deposit, rent = normalize.rent_money(SH_TABLE)
        self.assertEqual(
            fill_amount(deposit, rent),
            "보증금 3,762만원~1억 773만원 · 월 38만 7,600원~111만 200원",
        )


class ShConversionTest(unittest.TestCase):
    """SH `전환요율` 방향별 이율 — 계산기 기본 모드(보증금→월세 2.5%)를 앞에 둔 전환 문장."""

    def test_directional_rates(self):
        sentence = refine._conversion_with_rate(SH_CONVERSION)
        self.assertEqual(
            sentence,
            "보증금을 월임대료로 전환 시 전환요율 연 2.5% · 월임대료를 보증금으로 전환 시 전환요율 연 6.7%",
        )
        self.assertTrue(sentence.startswith("보증금을 월임대료로 전환 시 전환요율 연 2.5%"))

    def test_rent_facts_has_conversion_and_no_toc_note(self):
        program = NormalizedProgram(
            source="sh",
            source_id="315491",
            name="2026년 제2차 일반주택형 미리내집 입주자 모집공고",
            url="",
            deposit_min=37_620_000,
            deposit_max=107_730_000,
            rent_min=387_600,
            rent_max=1_110_200,
        )
        text = "\n".join([SH_TOC, "", SH_CONVERSION, "", "임대조건 시중 시세 60% 시중 시세 70%"])
        rent = refine.rent_facts(text, program)
        self.assertIn("2.5%", rent["conversion"])
        self.assertIn("6.7%", rent["conversion"])
        self.assertEqual(rent["deposit"], "3,762만원 ~ 1억 773만원")
        self.assertEqual(rent["monthly"], "38만 7,600원 ~ 111만 200원 (월)")
        self.assertNotIn("note", rent)

    def test_sentence_with_skips_toc_lines(self):
        text = "\n".join([SH_TOC, "임대기간 및 임대조건03", "임대조건은 공고문 표를 확인하세요."])
        self.assertEqual(refine._sentence_with(text, "임대조건"), "임대조건은 공고문 표를 확인하세요.")

    def test_rate_word_yoyul_alone(self):
        sentence = refine._conversion_with_rate("• 전환요율 : 연 6.7%")
        self.assertIn("전환요율", sentence)
        self.assertIn("6.7%", sentence)


class MoneyFieldsRecomputeTest(unittest.TestCase):
    """구조값이 있으면 amount 를 다시 계산 — 만원 절사·월세 누락이 남지 않는다."""

    def test_1236_truncated_amount_is_recomputed(self):
        row = {
            "id": "lh:2015122300021236",
            "category": "매입·전세임대",
            "deposit_min": 3_135_000,
            "deposit_max": 22_910_000,
            "rent_min": 159_570,
            "rent_max": 480_000,
            "amount": "보증금 313만원~2,291만원 · 월 15만원~48만원",
        }
        fields = ai_refine._money_fields(row, "부산 매입임대Ⅰ 24호를 모집합니다.")
        self.assertEqual(
            fields.get("amount"),
            "보증금 313만 5,000원~2,291만원 · 월 15만 9,570원~48만원",
        )
        self.assertNotIn("deposit_min", fields)

    def test_1237_truncated_amount_is_recomputed(self):
        row = {
            "id": "lh:2015122300021237",
            "category": "매입·전세임대",
            "deposit_min": 49_004_000,
            "deposit_max": 49_004_000,
            "rent_min": 273_310,
            "rent_max": 350_000,
            "amount": "보증금 4,900만원 · 월 27만원~35만원",
        }
        fields = ai_refine._money_fields(row, "부산 전세형 1호입니다.")
        self.assertEqual(fields.get("amount"), "보증금 4,900만 4,000원 · 월 27만 3,310원~35만원")

    def test_1203_missing_monthly_is_added(self):
        row = {
            "id": "lh:2015122300021203",
            "category": "매입·전세임대",
            "deposit_min": 1_000_000,
            "deposit_max": 2_000_000,
            "rent_min": 52_780,
            "rent_max": 52_780,
            "amount": "보증금 100만원~200만원",
        }
        fields = ai_refine._money_fields(row, "월세가 있는 매입임대입니다.")
        self.assertEqual(fields.get("amount"), "보증금 100만원~200만원 · 월 5만 2,780원")

    def test_correct_amount_is_left_alone(self):
        row = {
            "id": "x",
            "deposit_min": 1_000_000,
            "deposit_max": 2_000_000,
            "rent_min": 52_780,
            "rent_max": 52_780,
            "amount": "보증금 100만원~200만원 · 월 5만 2,780원",
        }
        self.assertEqual(ai_refine._money_fields(row, "요약입니다."), {})

    def test_newly_filled_rent_is_included_in_amount(self):
        row = {
            "id": "x",
            "deposit_min": 55_000_000,
            "deposit_max": 55_000_000,
            "amount": "보증금 5,500만원",
        }
        fields = ai_refine._money_fields(row, "보증금 5,500만원에 월 62만원입니다.")
        self.assertEqual(fields["rent_min"], 620_000)
        self.assertEqual(fields["amount"], "보증금 5,500만원 · 월 62만원")


class GhListRetryTest(unittest.TestCase):
    """GH 목록 요청은 일시 URLError 에 대비해 3회 재시도한다."""

    def test_list_requests_retries_three(self):
        seen: list[int] = []
        original = gh.http.get_text_checked

        def fake(url, *args, **kwargs):  # noqa: ANN002, ANN003
            seen.append(kwargs.get("retries"))
            return 200, url, "<html></html>"

        gh.http.get_text_checked = fake  # type: ignore[assignment]
        try:
            self.assertEqual(gh.GhSource().list(), [])
        finally:
            gh.http.get_text_checked = original  # type: ignore[assignment]
        self.assertEqual(seen, [3, 3])  # 2026-12-29: sr7150 + sr7155 두 게시판을 읽는다


class FixSqlTest(unittest.TestCase):
    """sh:315491 교정 SQL — 멱등 조건과 함께 금액·amount·guide.rent 를 담는다."""

    def test_sql_targets_real_row_and_columns(self):
        sql = FIX_SQL.read_text(encoding="utf-8")
        for needle in (
            "sh:315491",
            "deposit_min = 37620000",
            "deposit_max = 107730000",
            "rent_min = 387600",
            "rent_max = 1110200",
            "amount = '보증금 3,762만원~1억 773만원 · 월 38만 7,600원~111만 200원'",
            "'{rent,deposit}'",
            "'3,762만원 ~ 1억 773만원'",
            "'{rent,monthly}'",
            "'38만 7,600원 ~ 111만 200원 (월)'",
            "'{rent,conversion}'",
            "보증금을 월임대료로 전환 시 전환요율 연 2.5% · 월임대료를 보증금으로 전환 시 전환요율 연 6.7%",
            "guide #- '{rent,note}'",
            "begin;",
            "commit;",
        ):
            self.assertIn(needle, sql)


if __name__ == "__main__":
    unittest.main()
