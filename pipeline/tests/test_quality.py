"""표시 가드 — 표 행 조각(`|`)·첨부 원문 덤프가 화면 값에 남지 않는지 (2026-12-05)."""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import quality  # noqa: E402


class CleanTextTest(unittest.TestCase):
    def test_table_row_keeps_first_cell(self):
        line = (
            "북한이탈주민으로서 해당 세대의 월평균소득이 전년도 도시근로자 가구원수별 가구당 "
            "월평균소득의 70퍼센트 이하이고 영구임대주택의 자산요건을 충족한 자 | 북한이탈주민등록확인서 | X | 시·군·구청"
        )
        cleaned = quality.clean_text(line)
        self.assertNotIn("|", cleaned)
        self.assertTrue(cleaned.endswith("자"))
        self.assertIn("도시근로자", cleaned)

    def test_plain_sentence_is_untouched(self):
        line = "보증금은 1,944만원부터 3,194만원까지이며 월세는 14만원입니다."
        self.assertEqual(quality.clean_text(line), line)

    def test_header_only_row_is_dropped(self):
        self.assertEqual(quality.clean_text("구분 | 서류 | 제출처"), "")

    def test_clean_guide_nested(self):
        guide = {
            "quick": {"who": "무주택세대주이며 소득이 기준 이하인 분 | 서류 | X", "amount": "보증금 1,944만원"},
            "checklist": ["소득 70% 이하인가요?", "서류 | X"],
            "empty": [],
        }
        cleaned = quality.clean_guide(guide)
        self.assertEqual(cleaned["quick"]["who"], "무주택세대주이며 소득이 기준 이하인 분")
        self.assertEqual(cleaned["quick"]["amount"], "보증금 1,944만원")
        self.assertEqual(cleaned["checklist"], ["소득 70% 이하인가요?"])
        self.assertNotIn("empty", cleaned, "비게 된 칸은 싣지 않는다")


class BodyProblemTest(unittest.TestCase):
    def test_clean_body(self):
        self.assertEqual(quality.body_problems("<p>보증금 1,944만원 · 월 14만원</p>"), [])

    def test_long_paragraph(self):
        html = "<p>" + "아주 긴 문장입니다. " * 200 + "</p>"
        self.assertTrue(any("한 문단" in problem for problem in quality.body_problems(html)))

    def test_dump_marks(self):
        html = "<p>Ⅰ. 적용 대상 ············· 1</p><p>- 12 -</p><p>[공고문.hwp]</p>"
        problems = quality.body_problems(html)
        self.assertEqual(len(problems), 3, problems)


if __name__ == "__main__":
    unittest.main()
