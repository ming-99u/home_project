r"""2026-12-23 점검 — lh:…1142 면적 소수 조각 금액 오염(소수부 제외 · 교정 SQL)과 lh:…1186 전환이율 문장.

원문은 실제 공고문(첨부 HWPX 글자 추출, LH 공고 본문)에서 그대로 잘라 왔다.

* `lh:2015122300021142`(서울공릉, 서울양원S1BL 행복주택 예비입주자):
  임대조건 표 40A,B형 줄 `… 17.7678 | 18.4431 | 99.3180 | 92,000 | 4,600 | 87,400 | 368,000` 에서
  `_NUM` 이 면적 소수의 끝자리(`7678`·`4431`·`3180`)를 정수로 읽어, `4431+3180≈7678`·
  `n4=92,000`(월세 허용 범위) 조건을 통과해 보증금 767만원·월 9만원으로 오염됐다
  (실제 3,365만1,000원~9,200만원 · 월 12만6,190원~36만8,000원).
  `_NUM` 에서 앞이 `.`·숫자이거나 뒤에 `.숫자` 가 붙은 조각(소수부)을 버린다.
* `lh:2015122300021186`(대전충남 청년 매입임대): 공고문에 `전환이율은 연 6%` 처럼 조사가 붙은
  이율 문장이 있는데 `_conversion_with_rate` 패턴이 `전환이율\s*연?\s*\d` 만 허용해 읽지 못했다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize, refine  # noqa: E402

# ── lh:…1142 임대조건 표 (실제 공고문 행 그대로) ──────────────────────────────
LH_1142_RENT_TABLE = "\n".join(
    [
        "2. 임대대상 및 임대조건",
        "■ 서울공릉 행복주택",
        "공급 형별 | 공급 대상 | 건설호수 | 현재예비자수 | 모집 예비자수 | 세대 당 계약면적(㎡) | 임대조건 | 전환 가능 보증금 한도액 (천원) | 최대전환시 임대조건 | 구조 및 난방",
        "주거 전용 | 주거 공용 | 그 밖의 공용면적 | 합계 | 임대보증금(천원) | 월 임대료 (원)",
        "기타 공용 | 주차장 | 계 | 계약금 | 잔금 | 임대 보증금 (천원) | 월 임대료 (원)",
        "16A | 대학생 | 35 | 5 | 11 | 16.77 | 9.4776 | 7.3900 | 7.6709 | 15.0609 | 34,000 | 1,700 | 32,300 | 136,000 | (+)15,000 | 49,000 | 61,000",
        "36A,B | 신혼부부 | 10 | 0 | 12 | 36.48 | 20.6169 | 16.0756 | 16.6866 | 89.8591 | 84,000 | 4,200 | 79,800 | 336,000 | (+)40,000 | 124,000 | 136,000",
        "40A,B | 신혼부부 | 10 | 0 | 5 | 40.32 | 22.7871 | 17.7678 | 18.4431 | 99.3180 | 92,000 | 4,600 | 87,400 | 368,000 | (+)44,000 | 136,000 | 148,000",
        "■ 서울양원S1BL",
        "공급 형별 | 공급 대상 | 건설호수 | 현재예비자수 | 모집 예비자수 | 세대 당 계약면적(㎡) | 임대조건 | 전환 가능 보증금 한도액 (천원) | 최대전환시 임대조건 | 구조 및 난방",
        "주거 전용 | 주거 공용 | 그 밖의 공용면적 | 합계 | 임대보증금(천원) | 월 임대료 (원)",
        "14A | 대학생 | 490 | 6 | 160 | 14.96 | 9.1661 | 2.6346 | 5.9636 | 32.7243 | 33,651 | 1,682 | 31,969 | 126,190 | (+)13,000 | 46,651 | 61,190",
        "26A1 | 고령자 (주거약자형) | 80 | 0 | 7 | 26.75 | 16.3899 | 4.7111 | 10.6635 | 58.5145 | 67,942 | 3,397 | 64,545 | 254,780 | (+)30,000 | 97,924 | 104,780",
    ]
)

LH_1142_ROW_40AB = (
    "40A,B | 신혼부부 | 10 | 0 | 5 | 40.32 | 22.7871 | 17.7678 | 18.4431 | 99.3180 | 92,000 | 4,600 | 87,400 | 368,000 "
    "| (+)44,000 | 136,000 | 148,000"
)

FIX_SQL = pathlib.Path(__file__).resolve().parents[1] / "tools" / "fix_1223_home_1142.sql"


class Lh1142DecimalAmountTest(unittest.TestCase):
    """면적 소수의 소수부(7678·4431·3180)는 금액 숫자가 아니다."""

    def test_decimal_fragments_are_not_numbers(self):
        self.assertEqual(normalize._numbers(LH_1142_ROW_40AB), [92000, 4600, 87400, 368000, 44000, 136000, 148000])

    def test_decimal_alone_is_skipped(self):
        self.assertEqual(normalize._numbers("99.3180"), [])
        self.assertEqual(normalize._numbers("17.7678 18.4431"), [])
        # 마침표 뒤 숫자가 아니면 숫자로 읽는다 — 문장 끝의 금액(`92,000.`)은 그대로
        self.assertEqual(normalize._numbers("92,000. 입주"), [92000])

    def test_1142_money_range_is_correct(self):
        self.assertEqual(
            normalize.money_table(LH_1142_RENT_TABLE),
            ((33_651_000, 92_000_000), (126_190, 368_000)),
        )
        self.assertEqual(
            normalize.rent_money(LH_1142_RENT_TABLE),
            ((33_651_000, 92_000_000), (126_190, 368_000)),
        )

    def test_1142_polluted_range_is_gone(self):
        (deposit, rent) = normalize.money_table(LH_1142_RENT_TABLE)
        self.assertNotEqual(deposit[0], 7_678_000)
        self.assertNotEqual(rent[0], 92_000)

    def test_fix_sql_targets_real_columns(self):
        sql = FIX_SQL.read_text(encoding="utf-8")
        self.assertIn("lh:2015122300021142", sql)
        self.assertIn("deposit_min = 33651000", sql)
        self.assertIn("rent_min = 126190", sql)
        self.assertIn("7678000", sql)
        self.assertIn("guide", sql)


class ConversionRateParticleTest(unittest.TestCase):
    """`전환이율은 연 6%` 처럼 조사가 붙은 이율 문장을 읽는다 (lh:…1186)."""

    def test_particle_eun(self):
        sentence = refine._conversion_with_rate(
            "보증금을 10만원 단위로 증액해 월세를 낮출 수 있고, 전환한도는 기본 월임대료의 최대 60%, 전환이율은 연 6%입니다."
        )
        self.assertIn("6%", sentence)
        self.assertIn("전환이율", sentence)

    def test_spaced_and_particle(self):
        self.assertIn("3.5%", refine._conversion_with_rate("전환 이율은 연 3.5% 적용"))
        self.assertIn("6%", refine._conversion_with_rate("전환이율이 연 6%인 경우"))

    def test_existing_parenthesis_phrase_still_read(self):
        self.assertEqual(refine._conversion_with_rate("(증액 전환이율) 연 6%"), "(증액 전환이율) 연 6%")
        self.assertEqual(refine._conversion_with_rate("(감액 전환이율) 연 3.5%"), "(감액 전환이율) 연 3.5%")

    def test_rate_without_percent_is_not_read(self):
        self.assertEqual(
            refine._conversion_with_rate(
                "재계약 시 관계법령이 정한 범위 내에서 임대보증금 및 월임대료가 인상될 수 있으며 전환이율, 하한기준액 등은 실제 적용 시점에 변동될 수 있습니다."
            ),
            "",
        )

    def test_1186_faq_sentence(self):
        faq = (
            '   "a": "임대보증금은 1순위 100만원, 2·3순위 200만원이고 월임대료는 시중 시세의 40~50% 수준입니다. '
            "보증금을 10만원 단위로 증액해 월세를 낮출 수 있고, 전환한도는 기본 월임대료의 최대 60%, "
            '전환이율은 연 6%입니다.",'
        )
        self.assertIn("전환이율은 연 6%", refine._conversion_with_rate(faq))


if __name__ == "__main__":
    unittest.main()
