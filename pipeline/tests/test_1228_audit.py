"""2026-12-28 점검 — 공공임대모아 파이프라인 회귀.

* SH 신규 2건(sh:315392 창동 · sh:315262 장안)의 `apply_start` 빈칸 —
  상세 본문은 `▷ 접 수 기 간 : 2026.12.28.(월) ~ 2027.01.04.(월) 까지` 처럼 라벨 글자 사이에 공백이 있고,
  첨부 공고문 모집일정 표는 `입주신청기간 / … / 26.12.28.(월) / ~ / 27.01.04.(월)` 로 `~` 가 따로 한 줄이다.
  ① `_PERIOD` 가 라벨 글자 사이 공백을 허용하고(본문), ② 모집일정 블록의 `입주신청기간` 라벨 다음 첫 날짜
  묶음(`~` 한 줄을 합친 구간)이 접수 기간이다(첨부). 두 공고 모두 ('2026-12-28', '2027-01-04') 로 읽힌다.
* `sh._summary` 가 본문 맨 앞 번호 붙은 유의사항 불릿("1.토지지원리츠 사회주택은 … 아닙니다.")을 요약으로
  고르지 않는다 — 그 줄이 content_html 이 되던 문제.
* 교정 SQL: pipeline/tools/fix_1228_home_sh_apply_start.sql (실행하지 않고 파일만 둔다).

fixture 는 실제 추출본에서 그대로 옮겼다 — `sh315392_notice.txt` 는 SH 상세 HTML 을 `html_to_text` →
`_body_slice` 로 자른 본문, `sh315392_schedule.txt`·`sh315262_schedule.txt` 는 첨부 PDF 글자 추출의
모집일정 블록 부분.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize  # noqa: E402
from home_data.sources import sh  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"
FIX_SQL = ROOT / "tools" / "fix_1228_home_sh_apply_start.sql"
SH_315392_TITLE = "[토지지원 사회주택]유니버설디자인하우스_창동 입주자 모집 공고"


def _fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class ShBodyPeriodTest(unittest.TestCase):
    """SH 상세 본문의 자간이 벌어진 `접 수 기 간` 라벨을 읽는다 (sh:315392·315262)."""

    def test_spaced_label_in_sh_notice(self):
        text = _fixture("sh315392_notice.txt")
        self.assertEqual(normalize.parse_period(text), ("2026-12-28", "2027-01-04"))
        # 마감일은 예전처럼 `까지` 문장에서 읽는다
        self.assertEqual(normalize.parse_deadline(text), "2027-01-04")

    def test_label_with_newline_tilde(self):
        text = "▷ 접 수 기 간 : 2026.12.28.(월)\n~\n2027.01.04.(월) 까지"
        self.assertEqual(normalize.parse_period(text), ("2026-12-28", "2027-01-04"))

    def test_ipju_sincheong_gigan_label(self):
        for text in (
            "입주신청기간 : 2026.12.28.(월) ~ 2027.01.04.(월)",
            "입주 신청 기간 : 2026.12.28.(월) ~ 2027.01.04.(월)",
            "입주신청기간\n2026.12.28.(월)\n~\n2027.01.04.(월)",
        ):
            self.assertEqual(normalize.parse_period(text), ("2026-12-28", "2027-01-04"), text)

    def test_document_period_with_spaces_is_still_not_apply(self):
        self.assertEqual(normalize.parse_period("서류 접 수 기 간 : 2026. 12. 21. ~ 2026. 12. 23."), (None, None))


class ShAttachmentScheduleTest(unittest.TestCase):
    """첨부 공고문 모집일정 표의 `입주신청기간` 칸 — `~` 한 줄을 합친 첫 날짜 묶음이 접수 기간이다."""

    def test_schedule_reads_apply_period(self):
        for name in ("sh315392_schedule.txt", "sh315262_schedule.txt"):
            text = _fixture(name)
            for reference in (None, "2026-12-28", "2027-01-04"):
                self.assertEqual(
                    normalize.recruit_period_from_table(text, reference=reference),
                    ("2026-12-28", "2027-01-04"),
                    f"{name} ref={reference}",
                )
                self.assertEqual(
                    sh._apply_period(text, reference=reference),
                    ("2026-12-28", "2027-01-04"),
                    f"{name} ref={reference}",
                )

    def test_schedule_block_period(self):
        text = _fixture("sh315392_schedule.txt")
        self.assertEqual(normalize.schedule_block_period(text, reference="2027-01-04"), ("2026-12-28", "2027-01-04"))


class PeriodRegressionTest(unittest.TestCase):
    """이미 읽고 있던 기간 표기는 그대로다 (회귀 0)."""

    def test_existing_period_forms(self):
        self.assertEqual(
            normalize.parse_period("접수기간 : 2026.12.07 10:00 ~ 2026.12.09 17:00"),
            ("2026-12-07", "2026-12-09"),
        )
        self.assertEqual(
            normalize.parse_period("인터넷 접수: 2026. 12. 15.(화) 10:00 ~ 12. 17.(목) 17:00"),
            ("2026-12-15", "2026-12-17"),
        )
        self.assertEqual(
            normalize.parse_period("모집공고일 이후 상시 접수 (모집신청일: 2026년 12월 9일(수) ~ 2026년 12월 15일(화))"),
            ("2026-12-09", "2026-12-15"),
        )
        self.assertEqual(
            normalize.parse_period("모집공고/서류접수 2026.12.15.~2027.01.03.(일) 23:59"),
            ("2026-12-15", "2027-01-03"),
        )
        self.assertEqual(normalize.parse_period("서류접수기간 : 2026. 12. 04. ~ 12. 09."), (None, None))


class ShSummaryDisclaimerTest(unittest.TestCase):
    """번호 붙은 유의사항 불릿은 요약이 아니다 (sh:315392·315262 content_html)."""

    def test_summary_skips_numbered_disclaimer(self):
        summary = sh._summary(_fixture("sh315392_notice.txt"), SH_315392_TITLE)
        self.assertNotIn("토지지원리츠", summary)
        self.assertFalse(summary.startswith("1."))
        self.assertEqual(summary, "※ 계약자가 없는 경우, 모집 완료 시까지 접수 진행")

    def test_numbered_disclaimer_is_not_a_summary_candidate(self):
        text = "\n".join(
            [
                "1.토지지원리츠 사회주택은 서울주택도시개발공사가 직접 공급하는 주택이 아닙니다.",
                "2.임대보증금 미반환 사고 발생 시 민간사업자 책임임을 알려드립니다.",
                "4.입주 신청 시 입주자격 및 일정은 입주자모집공고문을 통해 확인하시기 바랍니다.",
                "창동 유니버설디자인하우스 입주자 28세대를 모집합니다.",
            ]
        )
        self.assertEqual(sh._summary(text, "공고"), "창동 유니버설디자인하우스 입주자 28세대를 모집합니다.")

    def test_date_line_is_not_a_numbered_bullet(self):
        self.assertFalse(bool(sh._NUMBERED_NOTICE.match("2026.12.28. 현재 모집합니다")))
        self.assertFalse(bool(sh._NUMBERED_NOTICE.match("12.31까지 모집합니다")))
        self.assertTrue(bool(sh._NUMBERED_NOTICE.match("1.토지지원리츠 사회주택은 서울주택도시개발공사가 직접 공급하는 주택이 아닙니다.")))
        self.assertTrue(bool(sh._NUMBERED_NOTICE.match("3. [유니버설디자인하우스_창동] 입주자 선정 및 임대운영에 대한 권한은 …")))


class FixSqlTest(unittest.TestCase):
    """교정 SQL — 멱등 조건과 함께 두 글의 apply_start 를 채운다."""

    def test_sql_targets_both_ids_and_apply_start(self):
        sql = FIX_SQL.read_text(encoding="utf-8")
        for needle in (
            "sh:315392",
            "sh:315262",
            "apply_start = '2026-12-28'",
            "coalesce(apply_start, '') = ''",
            "begin;",
            "commit;",
        ):
            self.assertIn(needle, sql)


if __name__ == "__main__":
    unittest.main()
