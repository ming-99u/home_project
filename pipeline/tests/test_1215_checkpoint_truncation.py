"""2026-12-15 — 상세 '확인 포인트(자주 막히는 함정)' 문장이 중간에서 `…` 로 잘리던 문제.

무엇이 문제였나
  화면(web/lib/detail-blocks.ts `line()`)이 함정 한 줄을 80자에서 잘라 `…` 를 붙였다. 그래서 2차 가공이
  쓴 문장형 '놓치기 쉬운 점'(guide.mistakes)이 어절 중간에서 끊겼다 — 2026-12-15 라이브 39건 중 9건.

      lh:…1145  "…서류를 내지 않으면 청약의사가 없는 것으로 보고 제…"
      lh:…1154  "…전환 이율은 연 6%입니다. 300만원을 더 내면 월 15…"   ← 전환 예시 문장까지 섞임
      sh:314144 "…내 순위를 확인하지 않으면 헛걸음할 수 있습니…"

  저장된 글은 멀쩡한 문장인데 화면이 자른 것이라, 고칠 곳이 두 군데다.
    * 파이프라인: 확인 포인트를 잘린 꼴로 저장하지 않는다 — 전환 예시 문장을 걷어 내고, 넘치면
      글자 수가 아니라 **문장 끝**에서 자른다 (refine.tidy_mistakes · tidy_pitfalls)
    * 화면: 이미 저장된 39건도 문장 경계에서 자르고, 자른 나머지는 설명 칸으로 넘긴다
      (web/lib/text-fit.ts `fitSentences`, web/lib/rental-terms.ts `stripTransitionExampleSentences`)

  두 곳의 판정은 같아야 한다 — 어긋나면 저장된 글과 화면 글이 다른 말을 한다(화면 규칙은
  web/tests/checkpoint-truncation.test.cjs 가, 여기는 파이프라인 쪽을 지킨다).
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import ai_refine, normalize, refine  # noqa: E402

# lh:…1145·1128 의 guide.mistakes — 실제 저장값(lh:…1145 는 라이브 화면 앞 79자와 같다)
MISTAKE_1145 = (
    "서류제출대상자는 경쟁이 있으면 추첨으로 뽑아요. 대상자로 뽑혀도 12. 22.~24. 안에 서류를 내지 않으면 "
    "청약의사가 없는 것으로 보고 제외됩니다."
)
MISTAKE_1128 = (
    "동호지정은 현장에서 하고, 계약금 50만원을 낸 뒤 계약서를 씁니다. 자격검증은 그 뒤에 이뤄지므로 "
    "신청 자격을 미리 확인하지 않으면 계약 후 취소될 수 있습니다."
)
# lh:…1154·1186 의 guide.mistakes — 실제 DB 저장값(대기열 pipeline/queue 에서 확인)
MISTAKE_1154 = (
    "보증금을 10만원 단위로 올려 월세를 낮출 수 있지만 월세의 60%까지만 전환되고, 전환 이율은 연 6%입니다. "
    "300만원을 더 내면 월 15,000원이 줄어듭니다."
)
KEPT_1154 = "보증금을 10만원 단위로 올려 월세를 낮출 수 있지만 월세의 60%까지만 전환되고, 전환 이율은 연 6%입니다."


class SentenceEndTest(unittest.TestCase):
    def test_date_periods_are_not_sentence_ends(self):
        # "12. 22." 의 마침표에서 끊으면 바로 고치려던 잘림이다
        text = "신청은 2026. 12. 14. 10시부터 12. 15. 16시까지 접수하고, 마감 뒤에는 접수할 수 없습니다. 서류는 따로 냅니다."
        self.assertEqual(
            normalize.fit_sentences(text, 40),
            "신청은 2026. 12. 14. 10시부터 12. 15. 16시까지 접수하고, 마감 뒤에는 접수할 수 없습니다.",
            "첫 문장이 조금 넘어도 통째로 남긴다",
        )

    def test_short_value_is_untouched(self):
        self.assertEqual(normalize.fit_sentences("무주택 요건", 80), "무주택 요건")

    def test_cut_at_sentence_end(self):
        self.assertEqual(normalize.fit_sentences(MISTAKE_1145, 80), "서류제출대상자는 경쟁이 있으면 추첨으로 뽑아요.")

    def test_ellipsis_only_when_no_sentence_end(self):
        value = "가" * 10 + " " + "나" * 10 + " " + "다" * 10 + " " + "라" * 60
        cut = normalize.fit_sentences(value, 30)
        self.assertTrue(cut.endswith("…"), cut)
        self.assertLessEqual(len(cut), 31)
        self.assertNotIn("…", cut[:-1])

    def test_long_item_stays_within_quality_limit(self):
        # quality.check 는 mistakes 한 항목 250자를 본다 — 다듬은 값이 그 안에 들어와야 반려되지 않는다
        self.assertLessEqual(len(normalize.fit_sentences("가" * 300, 250, overflow=0)), 250)


class TransitionExampleSentenceTest(unittest.TestCase):
    def test_example_sentence_is_dropped(self):
        self.assertEqual(normalize.strip_transition_example_sentences(MISTAKE_1154), KEPT_1154)

    def test_real_condition_with_300manwon_is_kept(self):
        text = "보증금 300만원 이하인 무주택 세대에 공급합니다."
        self.assertFalse(normalize.is_transition_example_sentence(text), "금액만으로 예시라고 단정하지 않는다")
        self.assertEqual(normalize.strip_transition_example_sentences(text), text)

    def test_example_only_becomes_empty(self):
        self.assertEqual(normalize.strip_transition_example_sentences("300만원을 더 내면 월 15,000원이 줄어듭니다."), "")

    def test_multiple_sentences_keep_order(self):
        self.assertEqual(
            normalize.strip_transition_example_sentences(MISTAKE_1154 + " 계약 전에 확인하세요."),
            KEPT_1154 + " 계약 전에 확인하세요.",
        )


class TidyTest(unittest.TestCase):
    def test_mistakes_keep_long_sentences(self):
        out = refine.tidy_mistakes([MISTAKE_1145, MISTAKE_1154, MISTAKE_1128, "무주택 요건"])
        self.assertEqual(out, [MISTAKE_1145, KEPT_1154, MISTAKE_1128, "무주택 요건"], "문장은 끝까지 남긴다")

    def test_mistakes_drop_duplicates_and_cap_five(self):
        out = refine.tidy_mistakes(["가" * 12, "가" * 12, *["나" * (12 + i) for i in range(6)]])
        self.assertEqual(len(out), 5)

    def test_pitfalls_are_trimmed_at_sentence_end(self):
        out = refine.tidy_pitfalls(
            [{"title": "중복 신청은 전부 무효", "detail": "1인 1주택만 신청할 수 있고, " + "가" * 300, "evidence": "원문 근거"}]
        )
        self.assertEqual(out[0]["title"], "중복 신청은 전부 무효")
        self.assertLessEqual(len(out[0]["detail"]), 220)
        self.assertEqual(out[0]["evidence"], "원문 근거")

    def test_pitfall_with_only_example_is_removed(self):
        self.assertEqual(refine.tidy_pitfalls([{"title": "300만원을 더 내면 월 15,000원이 줄어듭니다."}]), [])


class SavedGuideTest(unittest.TestCase):
    """2차 가공 결과가 저장되기 전에 다듬어지는지 — AI 쪽(ai_refine.build_guide)과 규칙 쪽(refine.refine_program)."""

    def test_ai_guide_mistakes_are_tidied(self):
        row = {"guide": {}, "pitfalls": [], "content_hash": "h", "attachment_hash": "a"}
        item = {"guide": {"quick": {"who": "청년", "amount": "보증금 4,350만원", "when": "12월 23일까지", "where": "LH청약플러스"}, "mistakes": [MISTAKE_1154]}}
        guide, problems = ai_refine.build_guide(item, row)
        self.assertEqual(problems, [])
        self.assertEqual(guide["mistakes"], [KEPT_1154])

    def test_ai_guide_pitfalls_are_tidied(self):
        row = {"guide": {}, "pitfalls": [], "content_hash": "h", "attachment_hash": "a"}
        item = {
            "guide": {
                "quick": {"who": "청년", "amount": "보증금 4,350만원", "when": "12월 23일까지", "where": "LH청약플러스"},
                "pitfalls": [{"title": "전환은 예시예요", "detail": "300만원을 더 내면 월 15,000원이 줄어듭니다. 공고문을 보세요."}],
            }
        }
        guide, problems = ai_refine.build_guide(item, row)
        self.assertEqual(problems, [])
        self.assertEqual(guide["pitfalls"][0]["detail"], "공고문을 보세요.")

    def test_rule_guide_mistakes_are_tidied(self):
        # 규칙 가공은 원문 줄에서 mistakes 를 뽑는다 — 전환 예시 줄이 섞여도 그대로 저장하지 않는다
        from home_data.models import NormalizedProgram

        program = NormalizedProgram(
            source="lh",
            source_id="2015122300021154",
            name="청년 매입임대",
            url="https://example.go.kr/1",
            attachment_text=MISTAKE_1154 + "\n중복 신청하면 모두 무효 처리됩니다.",
        )
        guide = refine.refine_program(program)["guide"]
        self.assertEqual(guide.get("mistakes"), ["중복 신청하면 모두 무효 처리됩니다."])


if __name__ == "__main__":
    unittest.main()
