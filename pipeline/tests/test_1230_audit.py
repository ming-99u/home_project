"""2026-12-30 점검 — 공공임대모아 기계 필드·임대차 계약기간 교정.

`reports/moa-4sites-audit-2026-12-30.md` 2-1·2-2 항목의 회귀 시험.

* gh:949(경기도형 창업특화주택, 운영기관 나눔과미래)
  - 신청 방법이 GH청약센터 기본값이었다. 실제는 운영기관 접수 — 구글폼 입주신청서(`forms.gle`)와
    서류 업로드(`app.e-zip.net`)를 **둘 다** 해야 접수된다. 링크는 `extra.apply_links` 로 보관.
  - 문의 번호 주인이 운영기관인데 `GH 070-…` 로 나갔다.
  - `apply_start` 가 접수처 운영기간(2026.12.24~2027.01.28)으로 나가 한눈에 보기(공고문
    `신청접수 2027.1.4.~1.28.`)와 어긋났다. 상세만으로는 시작일을 모르므로 비워 두고 공고문에서 채운다.
  - 지원 대상이 "장애인, 무주택세대구성원" — 가점 서류(`장애인등록증`)·민감정보 안내
    (`장애인 해당여부`)를 자격으로 읽었다. 대상은 창업 계층이다.
  - 주택형별 표가 `보증금 최대 증액 | 1,600만원 기준 | 기본 임대조건` 3열인데 열을 섞어
    `39.4㎡ 32,600,000원 / 434,900원`(최대증액 보증금 + 1,600만 기준 월세)으로 나갔다.
* lh:2015122300021232(문산당동1, 50년 공공임대) — 상세의 `계약기간 2027.03.16 ~ 2028.03.15` 는
  당첨자발표(2027.03.15) 다음 날부터 1년인 **임대차 기간**이다. 모집 일정의 계약으로 보이면
  "계약이 1년짜리"로 읽힌다.

fixture:
  · `gh949_notice.txt` — 2026-12-30 내려받은 공고문 HWP(`…공고문(2026.12.24. 공고).hwp`)에서
    주택개요·임대조건 표·공급일정·신청방법·운영기관 연락처를 잘라 이어 붙였다(중략 표시 포함).
  · `gh_sr7155_detail.html`, `gh_sr7155_list.html` — 2026-12-29 라이브 원문(기존 fixture).
  · `lh1232_schedule.txt` — 같은 날 LH 상세의 `공급일정` 표를 그대로 옮겼다.
"""

from __future__ import annotations

import pathlib
import re
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import units  # noqa: E402
from home_data.sources import base, gh, lh  # noqa: E402
from home_data.sources.base import Detail, ListEntry  # noqa: E402

FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"

TITLE_949 = "'26년 경기도형 창업특화주택 입주자 추가(2차) 모집 공고(운영기관 : 나눔과미래)"


def fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class Gh949MachineFieldsTest(unittest.TestCase):
    """gh:949 — 신청 방법·문의·접수 시작일·지원 대상·주택형별 표."""

    def setUp(self) -> None:
        self.notice = fixture("gh949_notice.txt")

    def test_apply_method_is_operator_reception(self):
        self.assertEqual(gh.apply_method(self.notice), gh.OPERATOR_APPLY_METHOD)
        self.assertEqual(gh.OPERATOR_APPLY_METHOD, "운영기관 온라인 접수(입주신청서 폼 + 서류 업로드)")

    def test_apply_links_are_kept_apart(self):
        self.assertEqual(
            gh.apply_links(self.notice),
            {
                "입주신청서 폼": "https://forms.gle/DnXVUhz4PsXG41Ev6",
                "서류 업로드": "https://app.e-zip.net/o/nanum",
            },
        )

    def test_default_method_still_used_without_operator(self):
        # 운영기관 접수 근거가 없는 공고문은 예전 그대로 (PC 전용 안내도 없으면 기본값)
        self.assertEqual(gh.apply_method("GH주택청약센터에서 접수합니다"), gh.DEFAULT_APPLY_METHOD)

    def test_notice_apply_period_from_schedule_table(self):
        # 공급일정 표 `신청접수 | 2027.1.4.\n~2027.1.28.`
        self.assertEqual(gh.notice_apply_period(self.notice), ("2027-01-04", "2027-01-28"))

    def test_notice_apply_period_from_sentence(self):
        self.assertEqual(
            gh.notice_apply_period("■ 입주신청(접수) 기간 : 2027.1.4. ~ 1.28. (마감 18:00)"),
            ("2027-01-04", "2027-01-28"),
        )
        self.assertIsNone(gh.notice_apply_period("문의 : 031-000-0000"))

    def test_operator_contact_replaces_gh_prefix(self):
        detail = self._detail()
        entry = gh.ListEntry(
            source_id="949",
            title=TITLE_949,
            url="https://apply.gh.or.kr/sb/sr/sr7155/selectPbancDetailView.do?pbancNo=949",
            posted_at="2026-12-24",
            deadline="2027-01-28",
            region_raw="경기도",
            category_raw="매입임대",
            extra={"board": "sr7155"},
        )
        program = gh.GhSource().to_program(entry, detail)
        # 번호 주인은 운영기관 — `GH 070-…` 로 두면 공사 대표번호로 오해한다
        self.assertEqual(program.contact, "나눔과미래 070-4149-6540")

    def test_target_is_startup_tenants_not_disabled(self):
        target = gh.target_from_attachment(self.notice, TITLE_949)
        self.assertIn("창업자", target)
        self.assertIn("예비창업자", target)
        self.assertIn("창업기업 근로자", target)
        self.assertIn("창업지원 관계자", target)
        self.assertIn("청년", target)
        self.assertNotIn("장애인", target)
        self.assertEqual(
            target, "청년, 창업자, 예비창업자, 창업기업 근로자, 창업지원 관계자, 무주택세대구성원"
        )

    def test_units_keep_deposit_and_rent_from_same_column(self):
        rows = units.parse_units(self.notice)
        self.assertEqual(len(rows), 4)
        self.assertEqual(rows[0]["area"], "39.4㎡")
        # 기본 임대조건 — 보증금 328만 8,000원 · 월 49만 9,000원
        self.assertEqual(rows[0]["deposit"], "3,288,000원")
        self.assertEqual(rows[0]["monthly"], "499,000원")
        # 최대증액 보증금(32,600,000원)이 보증금 칸에, 1,600만 기준 월세(434,900원)가 월세 칸에 섞이지 않는다
        deposits = {row["deposit"] for row in rows}
        self.assertNotIn("32,600,000원", deposits)
        self.assertEqual(
            [(row["deposit"], row["monthly"]) for row in rows],
            [
                ("3,288,000원", "499,000원"),
                ("3,222,000원", "485,400원"),
                ("3,222,000원", "482,600원"),
                ("3,222,000원", "482,600원"),
            ],
        )

    def _detail(self) -> Detail:
        html = fixture("gh_sr7155_detail.html")
        from home_data import normalize as N

        body = N.html_to_text(html)
        return Detail(
            title=TITLE_949,
            posted_at="2026-12-24",
            body_text=gh._body_slice(body),
            attachments=[],
            supply=gh._supply(body),
            schedule=gh._schedule(body),
            contact=gh._contact(body),
        )


class TargetHeaderScopeTest(unittest.TestCase):
    """자격 머리글은 **문서에서 가장 먼저** 나오는 자리 — 동의서 뒤 `입주대상자` 를 잡지 않는다."""

    def test_earliest_header_wins_over_later_privacy_notice(self):
        text = (
            "3. 입주자격\n(신청자격) 만 19세 이상 미혼 청년\n"
            + "채움" * 400
            + "\n[필수] 민감정보 수집·이용 안내\n입주대상자] 5년\n장애인 해당여부, 장애유형·정도\n"
        )
        self.assertEqual(base.target_labels(text, labels=("청년", "장애인"), title=""), "청년")

    def test_clustered_headers_share_one_window(self):
        # lh:…1200 처럼 `입주자격`·`신청자격`·`입주대상자` 가 잇달아 나오면 같은 자격 칸으로 본다
        text = "3. 입주자격\n예비신혼부부·신혼부부·한부모가족 계층에게 공급\n" + "채움" * 60 + "\n입주대상자 고령자"
        self.assertEqual(
            base.target_labels(text, labels=("신혼부부", "한부모가족", "고령자"), title=""),
            "신혼부부, 한부모가족, 고령자",
        )

    def test_disabled_still_found_when_it_is_the_eligibility(self):
        self.assertEqual(
            base.target_labels("입주자격 : 장애인 및 무주택세대구성원", labels=("장애인", "무주택세대구성원"), title=""),
            "장애인, 무주택세대구성원",
        )
        # 서류·연금·복지·편의 같은 꼴은 자격이 아니다
        self.assertEqual(
            base.target_labels("제출서류 : 장애인등록증, 장애인연금 수급자 확인서", labels=("장애인",), title=""),
            "",
        )


class GhTargetLabelsTest(unittest.TestCase):
    def test_startup_labels_declared(self):
        for label in ("창업자", "예비창업자", "창업기업 근로자", "창업지원 관계자"):
            self.assertIn(label, gh.GH_TARGET_LABELS)

    def test_general_reservation_is_not_startup(self):
        # `예비 창업자` 만 있는 공고문에 `창업자` 를 함께 달지 않는다
        target = gh.target_from_attachment("입주자격 : 예비 창업자로 창업 계획이 있는 자", "창업지원주택 모집")
        self.assertEqual(target, "예비창업자")


class LhLeasePeriodTest(unittest.TestCase):
    """lh:…1232 — 모집 일정의 `계약기간` 이 임대차 기간이면 일정에서 뺀다."""

    def setUp(self) -> None:
        self.text = fixture("lh1232_schedule.txt")

    def test_lease_term_moved_out_of_schedule(self):
        schedule = lh._schedule(self.text)
        self.assertNotIn("계약", schedule)
        self.assertEqual(schedule["당첨자발표"], "2027.03.15")
        self.assertEqual(schedule["임대차계약기간"], "2027.03.16 ~ 2028.03.15")

    def test_short_contract_period_stays(self):
        # 체결 기간이 짧으면(당첨 다음 날 ~ 3일) 모집 일정의 계약이다
        text = "당첨자발표일 : 2027.03.15\n계약기간 : 2027.03.16 ~ 2027.03.18"
        schedule = lh._schedule(text)
        self.assertEqual(schedule["계약"], "2027.03.16 ~ 2027.03.18")
        self.assertNotIn("임대차계약기간", schedule)

    def test_to_program_moves_lease_term_to_supply(self):
        detail = Detail(
            title="문산당동1_(공임50년)예비입주자모집",
            posted_at="2026-12-29",
            body_text=self.text,
            attachments=[],
            supply={"단지": "문산당동1단지"},
            schedule=lh._schedule(self.text),
            contact="LH 031-952-7447",
        )
        entry = ListEntry(
            source_id="2015122300021232",
            title="문산당동1_(공임50년)예비입주자모집",
            url="https://apply.lh.or.kr/",
            posted_at="2026-12-29",
            deadline="2027-01-14",
            region_raw="경기",
            category_raw="국민임대",
        )
        program = lh.LhSource().to_program(entry, detail)
        self.assertNotIn("계약", program.extra["schedule"])
        self.assertEqual(program.extra["supply"]["임대차계약기간"], "2027.03.16 ~ 2028.03.15")
        self.assertEqual(program.extra["supply"]["단지"], "문산당동1단지")


class NoticePeriodWiringTest(unittest.TestCase):
    """pipeline._refresh_period — GH 매입임대는 공고문의 신청접수 기간으로 시작일을 채운다."""

    def test_gh_start_filled_from_notice(self):
        from home_data import pipeline
        from home_data.models import NormalizedProgram

        program = NormalizedProgram(
            source="gh",
            source_id="949",
            name=TITLE_949,
            url="https://apply.gh.or.kr/",
            category="매입·전세임대",
            region="경기",
            apply_start=None,
            apply_end="2027-01-28",
            deadline="2027-01-28",
        )
        program.attachment_text = fixture("gh949_notice.txt")
        program.extra = {"schedule": {"접수": "2026.12.24~2027.01.28"}, "supply": {}}
        pipeline._refresh_period(program)
        self.assertEqual(program.apply_start, "2027-01-04")
        self.assertEqual(program.extra["schedule"]["접수"], "2027.01.04 ~ 2027.01.28")

    def test_gh_start_untouched_when_notice_has_no_period(self):
        from home_data import pipeline
        from home_data.models import NormalizedProgram

        program = NormalizedProgram(source="gh", source_id="1", name="공고", url="https://apply.gh.or.kr/")
        program.attachment_text = "임대조건만 있는 공고문"
        program.extra = {"schedule": {"접수": "2027.01.13 ~ 2027.01.14"}, "supply": {}}
        pipeline._refresh_period(program)
        self.assertIsNone(program.apply_start)
        self.assertEqual(program.extra["schedule"]["접수"], "2027.01.13 ~ 2027.01.14")


class SqlFileTest(unittest.TestCase):
    """동반 SQL 은 멱등·조건부여야 하고, 되돌릴 수 없는 문장이 없어야 한다."""

    def _sql(self, name: str) -> str:
        path = pathlib.Path(__file__).resolve().parents[1] / "tools" / name
        text = path.read_text(encoding="utf-8")
        body = "\n".join(line for line in text.splitlines() if not line.strip().startswith("--"))
        self.assertNotRegex(body.upper(), r"\b(DELETE\s+FROM|DROP\s+TABLE|TRUNCATE)\b")
        self.assertRegex(body.lower(), r"begin;")
        self.assertRegex(body.lower(), r"commit;")
        return body

    def test_gh949_sql(self):
        body = self._sql("fix_1230_home_gh949.sql")
        self.assertIn("gh:949", body)
        for column in ("apply_method", "contact", "apply_start", "target"):
            self.assertIn(column, body)
        self.assertIn("guide", body)

    def test_lh1232_sql(self):
        body = self._sql("fix_1230_home_lh1232.sql")
        self.assertIn("lh:2015122300021232", body)
        self.assertIn("{schedule,계약}", body)
        self.assertIn("임대차계약기간", body)
        self.assertTrue(re.search(r"'2027\.03\.16", body), "현재 값일 때만 지우는 조건이 있어야 한다")
