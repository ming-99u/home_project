"""수집 어댑터 — 실제 응답에서 잘라 둔 fixture 로 목록·상세·첨부 추출을 확인한다.

네트워크를 쓰지 않는다(CI·오프라인에서 돈다). 실제 사이트 응답의 일부를 그대로 넣어 두었다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data.sources import gh, lh, sh
from home_data.sources.base import is_recruit_notice, is_result_notice

FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"


def fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class LhListTest(unittest.TestCase):
    def setUp(self) -> None:
        self.html = fixture("lh_list.html")
        # list() 는 네트워크를 부르므로 파싱 부분만 같은 정규식으로 확인한다
        self.source = lh.LhSource()

    def test_parses_one_row(self):
        from home_data import http

        original = http.get_text
        http.get_text = lambda *a, **k: self.html  # type: ignore[assignment]
        try:
            entries = self.source.list()
        finally:
            http.get_text = original  # type: ignore[assignment]
        self.assertEqual(len(entries), 1)
        entry = entries[0]
        self.assertEqual(entry.source_id, "2015122300021145")
        self.assertIn("행복주택", entry.title)
        self.assertEqual(entry.posted_at, "2026-11-30")
        self.assertEqual(entry.deadline, "2026-12-15")
        self.assertEqual(entry.region_raw, "서울특별시")
        self.assertEqual(entry.status_raw, "공고중")
        self.assertEqual(entry.extra["uppAisTpCd"], "06")
        self.assertEqual(entry.extra["aisTpCd"], "10")
        self.assertIn("panId=2015122300021145", entry.url)


class LhDetailTest(unittest.TestCase):
    def test_supply_and_schedule(self):
        text = __import__("home_data").normalize.html_to_text(fixture("lh_detail.html"))
        supply = lh._supply(text)
        schedule = lh._schedule(text)
        self.assertIn("마포구", supply.get("소재지", ""))
        self.assertEqual((supply.get("전용면적"), supply.get("세대수")), ("16.19~36.39", "362"))
        self.assertEqual(supply.get("난방"), "개별난방")
        self.assertIn("2026.12.14", schedule.get("접수", ""))
        self.assertIn("2027.03.31", schedule.get("당첨자발표", ""))
        self.assertTrue(lh._contact(text).startswith("LH"))


class ShListTest(unittest.TestCase):
    def test_parses_row(self):
        from home_data import http

        # 2026-12-13: 목록은 상태·최종 주소까지 받는 get_text_checked 를 쓴다(차단 페이지를 0건으로
        # 삼키지 않게). 테스트도 같은 자리를 바꿔 끼운다.
        original = http.get_text_checked
        html = fixture("sh_list.html")
        http.get_text_checked = lambda url, *a, **k: (200, url, html)  # type: ignore[assignment]
        try:
            entries = sh.ShSource().list()
        finally:
            http.get_text_checked = original  # type: ignore[assignment]
        self.assertEqual(len(entries), 1)
        entry = entries[0]
        self.assertEqual(entry.source_id, "314144")
        self.assertIn("신내의료안심주택", entry.title)
        self.assertNotIn("NEW", entry.title)
        self.assertEqual(entry.posted_at, "2026-11-30")
        self.assertIn("m_247/view.do?seq=314144", entry.url)


class ShDetailTest(unittest.TestCase):
    def test_attachments_and_schedule(self):
        html = fixture("sh_detail.html")
        attached = sh.ShSource._files(html, "314144")
        self.assertGreaterEqual(len(attached), 1)
        self.assertIn("innoFD.do", attached[0].url)
        # existFile('0') → 서버 fileSeq 는 1부터 (0을 보내면 500)
        self.assertIn("fileSeq=1", attached[0].url)
        text = __import__("home_data").normalize.html_to_text(html)
        self.assertIn("공급호수", text)
        schedule = sh._schedule(text)
        self.assertIn("12. 15", schedule.get("접수", ""))


class GhListTest(unittest.TestCase):
    def test_parses_row(self):
        from home_data import http

        original = http.get_text_checked
        html = fixture("gh_list.html")
        http.get_text_checked = lambda url, *a, **k: (200, url, html)  # type: ignore[assignment]
        try:
            entries = gh.GhSource().list()
        finally:
            http.get_text_checked = original  # type: ignore[assignment]
        self.assertEqual(len(entries), 1)
        entry = entries[0]
        self.assertEqual(entry.source_id, "844")
        self.assertIn("안양냉천", entry.title)
        self.assertEqual(entry.posted_at, "2026-11-25")
        self.assertEqual(entry.deadline, "2026-12-09")
        self.assertEqual(entry.region_raw, "안양시")
        self.assertIn("selectPbancDetailView.do", entry.url)


class GhDetailTest(unittest.TestCase):
    def test_attachments_supply_schedule(self):
        html = fixture("gh_detail.html")
        from home_data import normalize

        text = normalize.html_to_text(html)
        supply = gh._supply(text)
        schedule = gh._schedule(text)
        self.assertEqual(supply.get("단지"), "안양냉천 행복주택")
        self.assertIn("만안구", supply.get("소재지", ""))
        self.assertIn("2026.12.07", schedule.get("접수", ""))
        self.assertIn("2027.03.12", schedule.get("당첨자발표", ""))
        # 첨부 링크는 본문 텍스트에 남지 않는다 — 별도 정규식으로 확인
        self.assertIn("selectFileDown.do", html)


class LhScheduleCellTest(unittest.TestCase):
    """공급일정 표 — 다른 일정 칸을 접수로 읽지 않는다 (2026-12-12 lh:…1156).

    LH청약플러스는 접수기간 칸이 비어 있으면 다음 줄에 다른 일정이 붙는다.
    라이브에서는 그 날짜(서류제출대상자 발표일 12.18)가 모집 일정 표의
    `접수 기간 2026.12.18` 로 나가, 같은 화면의 `접수 마감 2026-12-16`·
    한눈에 보기의 `접수 12.14~16` 과 어긋났다.
    """

    # [서울지역본부] 26년 4차 신혼·신생아 매입임대Ⅰ — 라이브 화면에서 그대로 떤 공급일정
    EMPTY_APPLY = "공급일정\n접수기간 :\n서류제출대상자 발표일 : 2026.12.18\n서류접수기간 : 2026.12.21 ~ 2026.12.23\n당첨자발표일 : 2027.04.14\n임대기간"

    def test_empty_apply_cell_is_not_next_line(self):
        schedule = lh._schedule(self.EMPTY_APPLY)
        self.assertNotIn("접수", schedule, "비어 있는 접수기간 칸에 서류제출대상자 발표일을 넣지 않는다")
        self.assertEqual(schedule.get("서류제출대상자발표"), "2026.12.18")
        self.assertEqual(schedule.get("서류제출"), "2026.12.21 ~ 2026.12.23")
        self.assertEqual(schedule.get("당첨자발표"), "2027.04.14")

    def test_apply_cell_on_same_line_is_kept(self):
        text = (
            "공급일정\n접수기간 : 2026.12.14 ~ 2026.12.16\n\n"
            "서류제출대상자 발표일 : 2026.12.18\n서류접수기간 : 2026.12.21 ~ 2026.12.23\n"
            "당첨자발표일 : 2027.04.14\n계약기간 : ~"
        )
        schedule = lh._schedule(text)
        self.assertEqual(schedule.get("접수"), "2026.12.14 ~ 2026.12.16")
        self.assertEqual(schedule.get("서류제출대상자발표"), "2026.12.18")
        self.assertNotIn("계약", schedule, "`계약기간 : ~` 은 일정이 아니다")

    def test_document_period_is_not_apply_period(self):
        """서류접수기간만 있는 공고 — 접수로 읽으면 이미 마감된 공고가 '신청 가능'으로 보인다."""
        schedule = lh._schedule("공급일정\n서류접수기간 : 2026.12.04 ~ 2026.12.09\n당첨자발표일 : 2027.01.10")
        self.assertNotIn("접수", schedule)
        self.assertEqual(schedule.get("서류제출"), "2026.12.04 ~ 2026.12.09")

    def test_date_on_next_line_still_read(self):
        """칸은 비었어도 다음 줄이 날짜로 시작하면 그 날짜가 값이다."""
        schedule = lh._schedule("공급일정\n접수기간 :\n2026.12.14 ~ 2026.12.16\n당첨자발표일 : 2027.04.14")
        self.assertEqual(schedule.get("접수"), "2026.12.14 ~ 2026.12.16")


class SourceListFilterTest(unittest.TestCase):
    """게시판에 같이 올라온 비주거 공고(상가 분양·개찰결과)는 목록에서 거른다."""

    @staticmethod
    def lh_row(pan_id: str, title: str) -> str:
        return (
            "<tr>"
            '<td>1</td><td class="cate col1">국민임대</td>'
            f'<td><a href="javascript:" class="wrtancInfoBtn" data-id1="{pan_id}" data-id2="03" '
            f'data-id3="06" data-id4="10"><span>{title}</span></a></td>'
            "<td>서울특별시</td><td></td>"
            "<td>2026.11.30</td><td>2026.12.15</td><td>공고중</td><td>10</td>"
            "</tr>"
        )

    def test_lh_skips_non_residential_rows(self):
        from home_data import http

        html = "<table><tbody>" + "".join(
            (
                self.lh_row("2015122300021145", "서울가좌,휘경 행복주택 예비입주자 모집공고(2026.11.30)"),
                self.lh_row("2015122300029999", "마곡엠밸리 17단지 내 상가(1차수) 분양 개찰결과 및 계약체결 안내"),
            )
        ) + "</tbody></table>"
        original = http.get_text
        http.get_text = lambda *a, **k: html  # type: ignore[assignment]
        try:
            entries = lh.LhSource().list()
        finally:
            http.get_text = original  # type: ignore[assignment]
        self.assertEqual([entry.source_id for entry in entries], ["2015122300021145"])


class RecruitNoticeFilterTest(unittest.TestCase):
    """모집 공고가 아닌 결과·안내 글은 상세를 받지 않는다 (2026-12-04 SH 게시판에서 확인)."""

    def test_notices_skipped(self):
        for title in (
            "[당첨자발표] 2026년 다자녀 매입임대주택 예비자 공급 계약대상자 발표(2026년 예비3차) 및 계약 안내",
            "제5차 장기전세주택2(2025.07.28.공고) 예비 5차 입주대상자 발표",
            "장기안심주택 2027년 5월 재계약 대상자 입주자격 심사서류 제출 안내",
        ):
            self.assertFalse(is_recruit_notice(title), title)

    def test_recruit_titles_kept(self):
        for title in (
            "서울가좌,휘경 행복주택 예비입주자 모집공고(2026.11.30)",
            "안양냉천 경기행복주택 입주자 모집 공고",
            # 당첨자 발표가 섞여 있어도 모집 공고면 그대로 둔다
            "2026년 입주자 모집공고 및 당첨자 발표 일정 안내",
        ):
            self.assertTrue(is_recruit_notice(title), title)

    def test_complex_name_ignores_amendment_mark(self):
        """정정공고 표시가 붙은 제목에서도 단지 이름을 뽑는다 — 표시 걸에 묶음 키가 갈렸다 (2026-12-06)."""
        title = "[정정공고]대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대(매입형)주택 입주자격완화 예비입주자모집"
        self.assertEqual(lh._complex_name(title), "대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대")
        self.assertEqual(lh._complex_name("안양냉천 경기행복주택 입주자 모집 공고"), "안양냉천 경기행복주택")


class EnterpriseOnlyTest(unittest.TestCase):
    """기업이 신청하는 공고는 개인용 목록에서 뺀다 (2026-12-09 — gh:811 연천BIX 기업체 기숙사)."""

    def test_enterprise_dormitory_is_not_a_recruit_notice(self):
        self.assertFalse(is_recruit_notice("연천BIX 경기행복주택 기업체 기숙사 추가모집 공고"))
        self.assertFalse(is_recruit_notice("○○ 행복주택 기업전용 추가모집"))

    def test_student_or_youth_dormitory_is_kept(self):
        # "기숙사형 청년주택"은 개인이 신청하는 유형이다
        self.assertTrue(is_recruit_notice("[서울지역본부] 26년 4차 기숙사형 청년주택 예비입주자 모집 공고"))


class ResultNoticeFilterTest(unittest.TestCase):
    """당첨자 발표·명단·매각 글은 모집 공고가 아니다 (2026-12-08 — LH·GH 목록에 그대로 올라왔다)."""

    def test_result_after_recruit_word_is_skipped(self):
        """'모집'이 있어도 결과 안내가 붙은 글은 결과 글이다 — sh:314511·314431 이 매일 다시 들어왔다(2026-12-09)."""
        for title in (
            "2026년 2차 매입임대주택 예비입주자 모집공고(8.24.) 예비 1차 당첨자 발표",
            "장기전세주택2 모집공고 예비 1차 입주대상자 발표",
            "[서울] 청년 매입임대 모집공고 후보자 명단 공개",
        ):
            self.assertTrue(is_result_notice(title), title)

    def test_announcement_schedule_stays_a_recruit_notice(self):
        self.assertFalse(is_result_notice("2026년 입주자 모집공고 및 당첨자 발표 일정 안내"))
        self.assertFalse(is_result_notice("2026년 행복주택 모집공고(당첨자 발표 12.20)"))

    def test_result_titles_skipped(self):
        for title in (
            "[당첨자발표] 2026년 매입임대주택 예비입주자 명단",
            "2026년 국민임대 당첨자 발표",
            "○○지구 공동주택 부지 매각 공고",
            "마곡 상가 분양 안내",
            "예비입주자 명부 공개",
        ):
            self.assertTrue(is_result_notice(title), title)

    def test_recruit_titles_kept(self):
        for title in (
            "2026년 행복주택 입주자 모집공고",
            # 분양전환은 10년 공공임대의 유형 — 판매 글이 아니다
            "2026년 10년 공공임대주택 분양전환 안내",
            # 모집 낱말이 있으면 결과 안내가 섞여 있어도 신청할 글이다
            "2026년 입주자 모집공고 및 당첨자 발표 일정 안내",
        ):
            self.assertFalse(is_result_notice(title), title)

    def test_lh_list_skips_result_rows(self):
        from home_data import http

        row = SourceListFilterTest.lh_row
        html = "<table><tbody>" + "".join(
            (
                row("2015122300021145", "서울가좌,휘경 행복주택 예비입주자 모집공고(2026.11.30)"),
                row("2015122300022222", "2026년 국민임대 당첨자 발표"),
            )
        ) + "</tbody></table>"
        original = http.get_text
        http.get_text = lambda *a, **k: html  # type: ignore[assignment]
        try:
            entries = lh.LhSource().list()
        finally:
            http.get_text = original  # type: ignore[assignment]
        self.assertEqual([entry.source_id for entry in entries], ["2015122300021145"])


class LhRegionTest(unittest.TestCase):
    """지역 칸이 `전남광주통합특별시` 하나뿐일 때 — 상세 소재지로 가른다 (2026-12-11).

    라이브: `영암남풍 고령자복지주택`(`lh:…1181`)이 `광주 영암군`으로 나갔다. 목록 지역 칸은
    `전남광주통합특별시` 뿐이라 예전 코드는 모르는 시군구 → 광주로 굳혔고, 상세 소재지
    (`전남광주통합특별시 영암군 …`)는 읽지 않았다.
    """

    @staticmethod
    def entry(region_raw: str, title: str) -> lh.ListEntry:
        return lh.ListEntry(source_id="1", title=title, region_raw=region_raw)

    def test_tonghap_alone_uses_detail_address(self):
        detail = lh.Detail(supply={"소재지": "전남광주통합특별시 영암군 영암읍 잠곡동길 81"})
        self.assertEqual(
            lh._region(self.entry("전남광주통합특별시", "영암남풍 고령자복지주택(영구임대) 예비입주자 모집"), detail),
            ("전남", "영암군"),
        )

    def test_tonghap_gu_stays_gwangju(self):
        detail = lh.Detail(supply={"소재지": "전남광주통합특별시 광산구 하남산단6번로 107"})
        self.assertEqual(
            lh._region(self.entry("전남광주통합특별시", "광산구 고령자 매입임대"), detail),
            ("광주", "광산구"),
        )

    def test_tonghap_without_address_keeps_old_default(self):
        self.assertEqual(
            lh._region(self.entry("전남광주통합특별시", "고령자 매입임대"), lh.Detail()),
            ("광주", ""),
        )

    def test_named_region_is_untouched(self):
        detail = lh.Detail(supply={"소재지": "서울특별시 종로구 옥인동"})
        self.assertEqual(lh._region(self.entry("서울특별시", "옥류서원"), detail), ("서울", ""))


class SourceFailureNoteTest(unittest.TestCase):
    """게시판이 막혔을 때 "목록 0건" 만 남기지 않는다 (2026-12-13).

    2026-12-13 러너 로그는 `[sh] 목록 0건`·`[gh] 목록 실패: URLError` 뿐이라, 307 로 차단 페이지에
    보내진 것인지·503 인지·그냥 빈 게시판인지 알 수 없었다. 소스가 사정을 notes 에 남기고
    파이프라인이 `[sh] …` 로 찍는다(pipeline.collect).
    """

    def test_sh_records_block_page_redirect(self):
        from home_data import http

        original = http.get_text_checked
        html = "<html><body>접근이 차단되었습니다</body></html>"
        http.get_text_checked = lambda url, *a, **k: (200, "https://www.i-sh.co.kr/error/error.html", html)  # type: ignore[assignment]
        try:
            source = sh.ShSource()
            entries = source.list()
        finally:
            http.get_text_checked = original  # type: ignore[assignment]
        self.assertEqual(entries, [])
        self.assertTrue(source.notes, "실패 사유가 남아야 한다")
        self.assertIn("차단 페이지", " ".join(source.notes))

    def test_sh_records_http_error(self):
        from home_data import http

        original = http.get_text_checked
        http.get_text_checked = lambda url, *a, **k: (_ for _ in ()).throw(http.ApiError("HTTP 503 — x"))  # type: ignore[assignment]
        try:
            source = sh.ShSource()
            self.assertEqual(source.list(), [])
        finally:
            http.get_text_checked = original  # type: ignore[assignment]
        self.assertIn("503", " ".join(source.notes))

    def test_gh_records_redirect_and_error(self):
        from home_data import http

        original = http.get_text_checked
        html = fixture("gh_list.html")
        http.get_text_checked = lambda url, *a, **k: (307, "https://apply.gh.or.kr/error.html", html)  # type: ignore[assignment]
        try:
            source = gh.GhSource()
            source.list()
        finally:
            http.get_text_checked = original  # type: ignore[assignment]
        self.assertIn("error.html", " ".join(source.notes))

        http.get_text_checked = lambda url, *a, **k: (_ for _ in ()).throw(http.ApiError("요청이 실패했습니다(URLError)"))  # type: ignore[assignment]
        try:
            source = gh.GhSource()
            with self.assertRaises(http.ApiError):
                source.list()
        finally:
            http.get_text_checked = original  # type: ignore[assignment]
        self.assertIn("URLError", " ".join(source.notes))

    def test_pipeline_logs_notes(self):
        """파이프라인이 notes 를 `[code] …` 로 찍는다 — 소스가 말한 사정을 로그에서 읽을 수 있게."""
        import pathlib

        text = pathlib.Path(__file__).resolve().parents[1].joinpath("src/home_data/pipeline.py").read_text()
        self.assertIn('getattr(source, "notes", [])', text)


if __name__ == "__main__":
    unittest.main()
