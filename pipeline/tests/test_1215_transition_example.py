"""2026-12-15 — 매입·전세임대 공고문의 '상호전환 예시' 금액이 요약·본문·금액 칸에 굳는 경로를 막는다.

무엇이 문제였나
  LH 매입·전세임대 공고문은 실제 임대조건 대신 전환 **예시**를 적는다.

      "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소"
      "☞ (예시) 임대보증금을 300만원 낮출 경우 월임대료 8,750원 증가"

  표·문장을 읽는 규칙은 2026-12-14 에 문맥(예시·낮출 경우·추가 납부)으로 이 문장을 걸렀지만,
  **금액이 이미 글자로 남은 뒤**에 쓰이는 경로는 그 문맥이 없다.

    * 해설(guide.rent) 의 "보증금 300만원" → `_fill_numbers_from_guide` → deposit_min·amount
    * AI 요약의 "표준 임대조건은 보증금 300만원, 월 1만원" → `ai_refine._money_fields`
    * `fill_amount` → `card_summary` → 요약 한 줄과 본문(content_html) 첫 줄

  그 결과 lh:…1086·1105·1156·1157 의 `amount` 가 "보증금 300만원"이 되고, 본문이
  "보증금 300만원 · 청년, 한부모가족, … 대상 · 12월 23일까지 접수" 한 줄로 굳었다.

  화면 쪽 같은 가드는 web/lib/rental-terms.ts 의 `isTransitionExampleRent`·`stripTransitionExampleLead`
  (2026-12-15, PR #59). 여기 규칙은 그 판정과 같게 맞춘다 — 두 곳이 어긋나면 화면·수집이 다른 말을 한다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import ai_refine, normalize, pipeline  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402
from home_data.sources.base import fill_amount  # noqa: E402

PURCHASE = "매입·전세임대"

# lh:…1086 공고문(PDF 글자)의 임대조건 칸 — 실제 문장 그대로
RENT_1086 = "\n".join(
    [
        "임대조건",
        "• 시중 시세 30% 수준",
        "• 주택별 임대조건은 입주자 선정 후 계약 안내 시 개별 안내",
        "임대보증금 월임대료 상호전환 * 계약시점에 전환이율 변동될 수 있음",
        "① 임대보증금을 10만원 단위로 증액하여 월임대료를 낮출 수 있음",
        "- (전환한도) 월임대료의 최대 60%를 보증금으로 전환 가능",
        "- (증액 전환이율) 연 6%",
        "- (계산방법) 임대보증금 증액분 × 6% ÷ 12개월 = 월임대료 감소분",
        "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소",
        "② 임대보증금을 10만원 단위로 감액하고 월임대료를 올릴 수 있음",
        "- (감액 전환이율) 연 3.5%",
        "- (계산방법) 임대보증금 감액분 × 3.5% ÷ 12개월 = 월임대료 증가분",
        "☞ (예시) 임대보증금을 300만원 낮출 경우 월임대료 8,750원 증가",
    ]
)

# 2026-12-15 라이브(/api/programs·/llms.txt)에서 확인한 실제 임대조건 — 오탐이 나면 안 되는 값
REAL_TERMS = [
    ("lh:…1163 기숙사형 청년주택", "보증금 60만원 · 월 60만원", (600_000, 600_000), (600_000, 600_000)),
    ("lh:…1150 기숙사형 청년주택", "보증금 60만원 · 월 1만원", (600_000, 600_000), (10_000, 10_000)),
    ("lh:…1154·1160 청년 매입임대", "보증금 100만원~200만원 · 월 1만원", (1_000_000, 2_000_000), (10_000, 10_000)),
    ("lh:…1166 매입임대", "보증금 238만원~1,700만원 · 월 20만원~22만원", (2_380_000, 17_000_000), (200_000, 220_000)),
    ("sh:314674 서초구 특화형 매입임대", "보증금 5,500만원", (55_000_000, 55_000_000), (None, None)),
    ("영구임대", "보증금 293만원~410만원 · 월 5만원~9만원", (2_930_000, 4_100_000), (50_000, 90_000)),
]


def _program(**kwargs) -> NormalizedProgram:
    base = {
        "source": "lh",
        "source_id": "2015122300021086",
        "name": "[서울지역본부] 일반 매입임대주택 예비입주자 모집공고",
        "url": "",
        "category": PURCHASE,
    }
    base.update(kwargs)
    program = NormalizedProgram(**base)
    program.extra = {"body_text": ""}
    return program


class RulesTest(unittest.TestCase):
    """숫자·글자 양쪽 판정 — 화면 가드(rental-terms.ts)와 같은 규칙."""

    def test_example_pair(self):
        for rent in (8_750, 10_000, 15_000):
            self.assertTrue(normalize.is_transition_example_rent((3_000_000, 3_000_000), (rent, rent)), rent)
        # 같은 값의 '범위' 표기도 한 값으로 본다
        self.assertTrue(normalize.is_transition_example_rent((3_000_000, 3_000_000), (15_000, 15_000)))

    def test_deposit_only_needs_permission(self):
        self.assertFalse(normalize.is_transition_example_rent((3_000_000, 3_000_000), (None, None)))
        self.assertTrue(
            normalize.is_transition_example_rent((3_000_000, 3_000_000), (None, None), allow_missing_monthly=True)
        )
        # 300만원이 아니면 월임대료가 비어 있어도 임대조건이다
        self.assertFalse(
            normalize.is_transition_example_rent((55_000_000, 55_000_000), (None, None), allow_missing_monthly=True)
        )

    def test_real_terms_are_not_examples(self):
        for name, _, deposit, rent in REAL_TERMS:
            self.assertFalse(normalize.is_transition_example_rent(deposit, rent, allow_missing_monthly=True), name)
        # 월임대료가 실제 금액이면 보증금 300만원이라도 임대조건이다
        self.assertFalse(normalize.is_transition_example_rent((3_000_000, 3_000_000), (300_000, 300_000)))

    def test_amount_text(self):
        self.assertTrue(normalize.is_transition_example_amount("보증금 300만원 · 월 1만원"))
        self.assertTrue(normalize.is_transition_example_amount("보증금 300만원", allow_missing_monthly=True))
        self.assertFalse(normalize.is_transition_example_amount("보증금 300만원"))
        self.assertFalse(normalize.is_transition_example_amount("보증금 5,500만원", allow_missing_monthly=True))
        self.assertFalse(normalize.is_transition_example_amount("보증금 300만원 · 월 30만원"))
        # 범위 표기는 실제 임대조건
        self.assertFalse(normalize.is_transition_example_amount("보증금 238만원~1,700만원 · 월 20만원~22만원"))
        self.assertFalse(normalize.is_transition_example_amount("보증금 100만원~200만원 · 월 1만원"))
        self.assertFalse(normalize.is_transition_example_amount(""))

    def test_strip_lead_segments(self):
        self.assertEqual(
            normalize.strip_transition_example_amount("보증금 300만원 · 월 1만원 · 신혼부부 대상", allow_missing_monthly=True),
            "신혼부부 대상",
        )
        self.assertEqual(
            normalize.strip_transition_example_amount("보증금 100만원~200만원 · 청년 대상", allow_missing_monthly=True),
            "보증금 100만원~200만원 · 청년 대상",
        )


class ParserPathTest(unittest.TestCase):
    """공고문 글자 → 금액 칸 (표·문장 경로)."""

    def test_example_sentences_are_not_rent(self):
        self.assertEqual(normalize.rent_money(RENT_1086), ((None, None), (None, None)))

    def test_example_pair_from_labels_is_dropped(self):
        # 문맥 표시가 다른 줄에 있어 놓친 경우에도 숫자 조합으로 막는다
        self.assertEqual(
            normalize.rent_money("임대보증금 300만원\n월임대료 1만원"),
            ((None, None), (None, None)),
        )

    def test_real_terms_still_read(self):
        self.assertEqual(
            normalize.rent_money("임대보증금 3,000만원\n월임대료 150,000원"),
            ((30_000_000, 30_000_000), (150_000, 150_000)),
        )

    def test_summary_money_drops_example(self):
        self.assertEqual(
            normalize.summary_money("표준 임대조건은 보증금 300만원에 월 1만원 수준이에요."),
            ((None, None), (None, None)),
        )
        self.assertEqual(
            normalize.summary_money("보증금 5,500만원에 월 62만원으로 시세의 80% 수준"),
            ((55_000_000, 55_000_000), (620_000, 620_000)),
        )

    def test_fill_amount_refuses_example(self):
        self.assertEqual(fill_amount((3_000_000, 3_000_000), (10_000, 10_000)), "")
        self.assertEqual(fill_amount((3_000_000, 3_000_000), (15_000, 15_000)), "")
        self.assertEqual(fill_amount((55_000_000, 55_000_000), (None, None)), "보증금 5,500만원")


class CardSummaryTest(unittest.TestCase):
    """카드 요약 한 줄 — 2차 가공 본문(content_html)의 재료."""

    def test_example_amount_is_not_used(self):
        self.assertEqual(
            normalize.card_summary(
                amount="보증금 300만원", target="청년, 한부모가족", end="2026-12-23", category=PURCHASE
            ),
            "청년, 한부모가족 대상 · 12월 23일까지 접수",
        )
        self.assertEqual(
            normalize.card_summary(amount="보증금 300만원 · 월 1만원", target="신혼부부", category=PURCHASE),
            "신혼부부 대상",
        )

    def test_other_categories_keep_the_amount(self):
        self.assertEqual(
            normalize.card_summary(amount="보증금 300만원", target="청년", end="2026-12-23", category="국민임대"),
            "보증금 300만원 · 청년 대상 · 12월 23일까지 접수",
        )

    def test_real_amount_kept(self):
        self.assertEqual(
            normalize.card_summary(amount="보증금 5,500만원 · 월 62만원", target="청년", category=PURCHASE),
            "보증금 5,500만원 · 월 62만원 · 청년 대상",
        )

    def test_no_amount_still_skips(self):
        # 금액이 아예 없으면 만들지 않는다 — 대상 낱말만으로 만든 요약은 공고를 잘못 짚는다(기존 규칙)
        self.assertEqual(normalize.card_summary(amount="", target="청년", end="2026-12-23"), "")
        self.assertEqual(normalize.card_summary(amount="", target="청년", fallback="대체"), "대체")


class BodyLeadTest(unittest.TestCase):
    """본문 첫 줄 — 요약으로 만든 한 줄에서 예시 금액만 걷어 낸다."""

    def test_lead_stripped(self):
        self.assertEqual(
            normalize.strip_transition_example_lead(
                "보증금 300만원 · 신혼부부, 한부모가족 대상 · 12월 16일까지 접수", category=PURCHASE
            ),
            "신혼부부, 한부모가족 대상 · 12월 16일까지 접수",
        )
        self.assertEqual(
            normalize.strip_transition_example_lead("보증금 300만원", category=PURCHASE),
            "",
        )

    def test_untouched(self):
        body = "보증금 300만원 · 신혼부부 대상 · 12월 16일까지 접수"
        self.assertEqual(normalize.strip_transition_example_lead(body, category=PURCHASE, has_terms=True), body)
        self.assertEqual(normalize.strip_transition_example_lead(body, category="국민임대"), body)
        multi = "보증금 300만원 · 신혼부부 대상\n\n둘째 문단은 그대로 둔다."
        self.assertEqual(normalize.strip_transition_example_lead(multi, category=PURCHASE), multi)
        self.assertEqual(
            normalize.strip_transition_example_lead("서울 215세대 모집", category=PURCHASE), "서울 215세대 모집"
        )

    def test_row_content_html(self):
        program = _program(summary="보증금 300만원 · 청년, 한부모가족 대상 · 12월 23일까지 접수")
        row = pipeline.program_to_row(program)
        self.assertEqual(row["content_html"], "<p>청년, 한부모가족 대상 · 12월 23일까지 접수</p>")
        # 카드 첫 줄로 나가는 요약도 같은 규칙
        self.assertEqual(row["summary"], "청년, 한부모가족 대상 · 12월 23일까지 접수")
        # 공고문에서 읽은 확정 금액이 있으면 본문을 건드리지 않는다
        confirmed = _program(summary="보증금 300만원 · 청년 대상", deposit_min=3_000_000, deposit_max=3_000_000)
        self.assertIn("보증금 300만원", pipeline.program_to_row(confirmed)["content_html"])


class GuideFillTest(unittest.TestCase):
    """해설(guide.rent) 의 금액 → DB 금액 칸 (2026-12-06 규칙의 예외)."""

    def _fill(self, rent: dict, category: str = PURCHASE) -> NormalizedProgram:
        program = _program(category=category)
        pipeline._fill_numbers_from_guide(program, {"guide": {"rent": rent}})
        return program

    def test_example_is_not_filled(self):
        for rent in ({"deposit": "300만원", "monthly": "1만원"}, {"deposit": "300만원"}):
            program = self._fill(rent)
            self.assertIsNone(program.deposit_min, rent)
            self.assertIsNone(program.rent_min, rent)
            self.assertEqual(program.amount, "", rent)

    def test_deposit_only_for_other_category_is_real(self):
        program = self._fill({"deposit": "300만원"}, category="국민임대")
        self.assertEqual((program.deposit_min, program.deposit_max), (3_000_000, 3_000_000))

    def test_real_terms_are_filled(self):
        program = self._fill({"deposit": "238만원 ~ 1,700만원", "monthly": "20만원 ~ 22만원"})
        self.assertEqual((program.deposit_min, program.deposit_max), (2_380_000, 17_000_000))
        self.assertEqual((program.rent_min, program.rent_max), (200_000, 220_000))
        self.assertEqual(program.amount, "보증금 238만원~1,700만원 · 월 20만원~22만원")


class RefreshMoneyTest(unittest.TestCase):
    """공고문 전문으로 금액 칸을 다시 맞추는 자리 — lh:…1086 실측 문장 그대로."""

    def test_example_table_leaves_no_amount(self):
        program = _program()
        program.attachment_text = RENT_1086
        pipeline._refresh_money(program)
        self.assertIsNone(program.deposit_min)
        self.assertIsNone(program.rent_min)
        self.assertEqual(program.amount, "")

    def test_amount_line_is_cleaned(self):
        # 앞선 단계가 예시 금액을 amount 로 남겼어도 그대로 두지 않는다
        program = _program(amount="보증금 300만원")
        program.attachment_text = RENT_1086
        pipeline._refresh_money(program)
        self.assertEqual(program.amount, "")


class AiRefineTest(unittest.TestCase):
    """AI 요약·요약 한 줄에서 금액 칸을 채우는 자리."""

    def test_example_summary_is_skipped(self):
        row = {"id": "lh:2015122300021086", "category": PURCHASE, "summary": ""}
        self.assertEqual(
            ai_refine._money_fields(row, "표준 임대조건은 보증금 300만원, 월 1만원 수준이에요. 시세의 30% 정도입니다."),
            {},
        )
        self.assertEqual(ai_refine._money_fields(row, "보증금 300만원 수준이에요."), {})

    def test_real_summary_is_used(self):
        row = {"id": "sh:314746", "category": "매입·전세임대"}
        self.assertEqual(
            ai_refine._money_fields(row, "보증금 5,500만원에 월 62만원으로 시세의 80% 수준입니다."),
            {"deposit_min": 55_000_000, "deposit_max": 55_000_000, "rent_min": 620_000, "rent_max": 620_000,
             "amount": "보증금 5,500만원 · 월 62만원"},
        )


class ReconcileMoneyTest(unittest.TestCase):
    """다음 수집이 빈 금액 칸을 요약으로 채우는 자리."""

    class Db:
        def __init__(self):
            self.patched: list[tuple[str, dict]] = []

        def patch_program(self, program_id, fields, content_hash=""):
            self.patched.append((program_id, fields))
            return True

    def test_example_summary_is_skipped(self):
        db = self.Db()
        counts: dict[str, int] = {}
        row = {"id": "lh:2015122300021086", "category": PURCHASE}
        state = {"id": "lh:2015122300021086", "content_hash": "h", "summary": "보증금 300만원 · 월 1만원"}
        pipeline._reconcile_money(db, row, state, counts)
        self.assertEqual(db.patched, [])
        self.assertEqual(counts, {})

    def test_real_summary_is_patched(self):
        db = self.Db()
        counts: dict[str, int] = {}
        row = {"id": "sh:314746", "category": PURCHASE}
        state = {"id": "sh:314746", "content_hash": "h", "summary": "보증금 5,500만원에 월 62만원으로 시세의 80% 수준"}
        pipeline._reconcile_money(db, row, state, counts)
        self.assertEqual(len(db.patched), 1)
        self.assertEqual(db.patched[0][1]["deposit_min"], 55_000_000)
        self.assertEqual(counts.get("patched"), 1)


if __name__ == "__main__":
    unittest.main()
