"""2026-12-14 이용자 점검 — 매입임대 전환 예시문 오추출·접수 시작일 누락·전환이율 문장.

* 매입임대 3건(lh:…1105·…1156·…1157)의 임대조건에 "보증금 300만원 / 월 1만원"이 나갔다.
  공고문에는 "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소" 같은
  **전환 예시**만 있는데, 예시 표시가 금액 **앞**(☞·(예시))에 있어 뒤쪽 단어만 보던 규칙이 놓쳤다.
* 접수 시작일이 빈 매입임대 공고 — 공고문 일정 표가 `1순위 2026.12.21(월)~12.22(화)`(PDF 인라인)이거나
  머리글과 날짜가 줄마다 따로 풀린 세로 표(HWPX·PDF)라 `recruit_period_from_table` 이 읽지 못했다.
* 상세→계산기 딥링크에 전환이율이 없었다 — 해설의 전환 문장이 표 머리글("상호전환 * …")만 골랐기 때문.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize, refine  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402

# lh-2015122300021105 공고문(HWPX·PDF 글자 추출)의 임대조건 표 — 실제 문장 그대로
RENT_TABLE_1105 = "\n".join(
    [
        "임대조건",
        "• 시중 시세 40% 수준",
        "• 주택별 임대조건은 입주자 선정 후 계약 안내 시 개별 안내",
        "임대보증금 월임대료 상호전환 * 계약시점에 전환이율 변동될 수 있음",
        "① 임대보증금을 10만원 단위로 증액하여 월임대료를 낮출 수 있음",
        "- (전환한도) 월임대료의 최대 60%를 보증금으로 전환 가능",
        "- (증액 전환이율) 연 6%",
        "- (계산방법) 임대보증금 증액분 × 6% ÷ 12개월 = 월임대료 감소분",
        "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소",
        "② 임대보증금을 10만원 단위로 감액하고 월임대료를 올릴 수 있음",
        "- (감액 전환이율) 연 3.5%",
        "☞ (예시) 임대보증금을 300만원 낮출 경우 월임대료 8,750원 증가",
    ]
)


class ExampleAmountTest(unittest.TestCase):
    """전환 예시문의 숫자를 임대조건으로 읽지 않는다 (lh:…1105·1156·1157)."""

    def test_example_sentences_are_not_rent(self):
        deposit, rent = normalize.rent_money(RENT_TABLE_1105)
        self.assertEqual(deposit, (None, None))
        self.assertEqual(rent, (None, None))

    def test_example_with_marker_before_amount(self):
        # 표시가 앞에 있고 뒤에는 '낮출 경우'만 있는 문장 — 예전 규칙이 놓치던 형태
        sentence = "☞ (예시) 임대보증금을 300만원 낮출 경우 월임대료 8,750원 증가"
        self.assertEqual(normalize.rent_money(sentence), ((None, None), (None, None)))

    def test_summary_with_example_is_ignored(self):
        # 요약이 예시를 그대로 옮긴 경우 (요약→구조화 칸을 채우는 경로)
        self.assertEqual(
            normalize.summary_money("보증금 300만원을 월 1만원으로 전환할 수 있어요"),
            ((None, None), (None, None)),
        )

    def test_real_rent_is_still_read(self):
        text = "임대보증금 3,000만원\n월임대료 150,000원"
        self.assertEqual(normalize.rent_money(text), ((30_000_000, 30_000_000), (150_000, 150_000)))
        self.assertEqual(
            normalize.summary_money("보증금 5,500만원에 월 62만원으로 시세의 80% 수준"),
            ((55_000_000, 55_000_000), (620_000, 620_000)),
        )

    def test_refine_deposit_skips_example(self):
        program = NormalizedProgram(source="lh", source_id="2015122300021105", name="t", url="")
        rent = refine.rent_facts(RENT_TABLE_1105, program)
        self.assertNotIn("deposit", rent)
        self.assertNotIn("monthly", rent)


class ApplyStartTest(unittest.TestCase):
    """접수 시작일 — 순위별 표(PDF 인라인)와 세로로 풀린 일정 표."""

    def test_rank_table_inline(self):
        text = (
            "■ 신청장소 및 접수기간\n"
            "순위 접수기간 신청장소 | 1순위 2026.12.21(월)~12.22(화) 주민등록지 행정복지센터 | "
            "(주민센터)2순위 2026.12.23.(수)"
        )
        self.assertEqual(
            normalize.recruit_period_from_table(text, reference="2026-12-23"),
            ("2026-12-21", "2026-12-22"),
        )

    def test_rank_table_cells(self):
        text = (
            "■ 신청장소 및 접수기간\n"
            "순위 | 접수기간 | 신청장소\n"
            "1순위 | 2026.12.21(월)~12.22(화) | 주민등록지 행정복지센터 (주민센터)\n"
            "2순위 | 2026.12.23.(수)"
        )
        self.assertEqual(
            normalize.recruit_period_from_table(text, reference="2026-12-23"),
            ("2026-12-21", "2026-12-22"),
        )

    def test_vertical_flow_table(self):
        # lh:…1156·1157 PDF 글자 추출 — 머리글과 날짜가 줄마다 따로
        lines = [
            "■ 모집일정",
            "입주자 ",
            "모집",
            "공고 ⇨",
            "신청접수",
            "(PC,모바일)",
            "⇨",
            "서류심사",
            "12.3.(목)",
            "12.14(월)",
            "~",
            "12.16(수)",
            "12.18(금)",
            "12.21(월)",
            "~",
            "12.23(수)",
        ]
        self.assertEqual(
            normalize.recruit_period_from_table("\n".join(lines), reference="2026-12-16"),
            ("2026-12-14", "2026-12-16"),
        )

    def test_document_table_is_not_apply(self):
        # 서류접수 표는 신청 기간이 아니다
        self.assertEqual(
            normalize.recruit_period_from_table("구분 | 일정\n서류제출 | 12.21(월) ~ 12.23(수)", reference="2026-12-16"),
            (None, None),
        )


class ConversionRateTest(unittest.TestCase):
    """상세의 전환 문장이 표 머리글이 아니라 이율이 적힌 구절이 되게."""

    def test_rate_sentence_is_preferred(self):
        program = NormalizedProgram(source="lh", source_id="x", name="t", url="")
        rent = refine.rent_facts(RENT_TABLE_1105, program)
        # 2026-12-26 — 증액·감액 전환이율이 함께 있는 공고문은 둘 다 적는다(증액 먼저 · 계산기 기본 모드)
        self.assertEqual(rent.get("conversion"), "증액 전환이율 연 6% · 감액 전환이율 연 3.5%")

    def test_hwpx_one_line_row(self):
        # HWPX 는 표 한 행을 한 줄로 풀어 놓아 칸을 통째로 고르면 '최대 60%'가 섞인다
        one_line = (
            "임대보증금 월임대료 상호전환 * 계약시점에 전환이율 변동될 수 있음 | "
            "① 임대보증금을 10만원 단위로 증액하여 월임대료를 낮출 수 있음 - (전환한도) 월임대료의 최대 60%를 "
            "보증금으로 전환 가능 - (증액 전환이율) 연 6% - (계산방법) 임대보증금 증액분 × 6% ÷ 12개월"
        )
        program = NormalizedProgram(source="lh", source_id="x", name="t", url="")
        rent = refine.rent_facts(one_line, program)
        self.assertEqual(rent.get("conversion"), "(증액 전환이율) 연 6%")


if __name__ == "__main__":
    unittest.main()
