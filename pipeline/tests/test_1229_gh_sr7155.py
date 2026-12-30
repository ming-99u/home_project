"""2026-12-29 — GH 매입임대 게시판(sr7155) 추가 수집.

* 목록: sr7150(임대주택) + sr7155(매입임대)을 모두 읽고 게시일 최신순으로 합친다.
  pbancNo 는 두 게시판이 함께 쓰는 번호라 서로 겹치지 않는다(2026-12-29 전 페이지 대조 —
  sr7150 263건 · sr7155 13건, 겹침 0). id 는 그대로 `gh:{pbancNo}`.
* 상세: sr7155 는 sr7150 과 화면이 다르다 — `공급정보`·`공급일정` 표 없이 `청약공고 상세정보`
  (공고명·유형·공고일·첨부)와 `접수처 정보`(전화번호·접수처 운영기간), `안내사항`만 있고
  첨부 CDN 경로도 `/sr/sr7155/selectFileDown.do` 다. 접수처 운영기간(2026.12.24~2027.01.28)을
  접수 기간으로 읽는다.

fixture 는 2026-12-29 라이브 응답에서 잘랐다 — `gh_sr7155_list.html` 은 sr7155 목록 1·2행
(949·855), `gh_sr7155_detail.html` 은 pbancNo 949 상세의 sub_content 원문.
"""

from __future__ import annotations

import pathlib
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data.sources import gh  # noqa: E402

FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"


def fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


def _list_html(html7150: str, html7155: str):
    """`get_text_checked` 가 게시판 주소에 따라 다른 목록을 주는 가짜."""

    def fake(url, *args, **kwargs):  # noqa: ANN002, ANN003
        return 200, url, (html7155 if "sr7155" in url else html7150)

    return mock.patch.object(gh.http, "get_text_checked", side_effect=fake)


class GhBoardsListTest(unittest.TestCase):
    def test_reads_both_boards_newest_first(self):
        with _list_html(fixture("gh_list.html"), fixture("gh_sr7155_list.html")):
            entries = gh.GhSource().list()
        # 949(12-24, sr7155) → 855(11-27, sr7155) → 844(11-25, sr7150)
        self.assertEqual([entry.source_id for entry in entries], ["949", "855", "844"])
        first = entries[0]
        self.assertEqual(first.source_id, "949")
        self.assertEqual(first.extra["board"], "sr7155")
        self.assertIn("/sb/sr/sr7155/selectPbancDetailView.do?", first.url)
        self.assertIn("pbancNo=949", first.url)
        self.assertIn("pbancKndCd=01", first.url)
        self.assertEqual(first.posted_at, "2026-12-24")
        self.assertEqual(first.category_raw, "매입임대")
        self.assertEqual(first.region_raw, "경기도")
        self.assertIn("창업특화주택", first.title)
        self.assertEqual(entries[-1].extra["board"], "sr7150")
        self.assertIn("/sb/sr/sr7150/selectPbancDetailView.do?", entries[-1].url)

    def test_same_pbanc_number_on_both_boards_is_kept_once(self):
        with _list_html(fixture("gh_list.html"), fixture("gh_list.html")):
            entries = gh.GhSource().list()
        self.assertEqual([entry.source_id for entry in entries], ["844"])

    def test_one_board_failure_keeps_the_other(self):
        from home_data import http

        def fake(url, *args, **kwargs):  # noqa: ANN002, ANN003
            if "sr7150" in url:
                raise http.ApiError("HTTP 503 — sr7150")
            return 200, url, fixture("gh_sr7155_list.html")

        source = gh.GhSource()
        with mock.patch.object(gh.http, "get_text_checked", side_effect=fake):
            entries = source.list()
        self.assertEqual([entry.source_id for entry in entries], ["949", "855"])
        self.assertIn("sr7150", " ".join(source.notes))

    def test_both_boards_failure_raises(self):
        from home_data import http

        source = gh.GhSource()
        with mock.patch.object(gh.http, "get_text_checked", side_effect=http.ApiError("HTTP 503 — down")):
            with self.assertRaises(http.ApiError):
                source.list()
        self.assertIn("503", " ".join(source.notes))

    def test_detail_url_defaults_to_sr7150(self):
        url = gh.GhSource.detail_url("844", {"pbancKndCd": "01", "bizTyNm": "행복주택", "previewYn": "N"})
        self.assertIn("/sb/sr/sr7150/selectPbancDetailView.do?", url)


class GhSr7155ListFilterTest(unittest.TestCase):
    """sr7155 매입임대 목록에서도 비주거(상가 분양 등) 줄은 상세를 받지 않는다."""

    @staticmethod
    def row(pbanc_no: str, title: str) -> str:
        return (
            "<tr><td>1</td><td>매입임대</td>"
            '<td><a href="#a" data-previewYn="0" '
            f'data-pbancNo="{pbanc_no}" data-pbancKndCd="01" data-bizTyNm="매입임대">{title}</a></td>'
            "<td>경기도<td><td>2026-12-24</td><td>-<td>-<td><button>확인</button></td><td>100</td></tr>"
        )

    def test_skips_non_residential_row(self):
        html7155 = (
            "<table class='board_tbl'><tbody>"
            + self.row("9001", "매입임대주택 단지 내 상가 분양 공고")
            + self.row("9002", "2026년 창업특화주택 입주자 모집 공고")
            + "</tbody></table>"
        )
        with _list_html("<html></html>", html7155):
            entries = gh.GhSource().list()
        self.assertEqual([entry.source_id for entry in entries], ["9002"])


class GhSr7155DetailTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        with _list_html(fixture("gh_list.html"), fixture("gh_sr7155_list.html")):
            cls.entry = next(entry for entry in gh.GhSource().list() if entry.source_id == "949")
        cls.detail_html = fixture("gh_sr7155_detail.html")

    def _detail(self):
        with mock.patch.object(gh.http, "get_text", return_value=self.detail_html):
            return gh.GhSource().detail(self.entry)

    def test_attachments_from_sr7155_cdn(self):
        detail = self._detail()
        self.assertEqual(
            [attachment.name for attachment in detail.attachments],
            [
                "수원 창업특화주택 입주자 모집 공고문(2026.12.24. 공고).hwp",
                "수원 창업특화주택 입주자 모집 공고문(2026.12.24. 공고).pdf",
            ],
        )
        self.assertTrue(all("/sr/sr7155/selectFileDown.do" in a.url for a in detail.attachments))
        self.assertIn("atchFileSn=1811417", detail.attachments[0].url)

    def test_detail_fields(self):
        detail = self._detail()
        # `접수처 정보` 의 소재지 칸에는 `지도보기` 버튼 글자만 있다 — 소재지로 넣지 않는다
        self.assertEqual(detail.supply, {})
        # 접수처 운영기간 = 접수 기간 (sr7155 상세에는 공급일정 표가 없다)
        self.assertEqual(detail.schedule, {"접수": "2026.12.24~2027.01.28"})
        self.assertEqual(detail.contact, "GH 070-4149-6540")
        self.assertTrue(detail.body_text.startswith("청약공고 상세정보"))
        self.assertIn("안내사항", detail.body_text)

    def test_to_program_dates_amount_category(self):
        program = gh.GhSource().to_program(self.entry, self._detail())
        self.assertEqual(program.source_id, "949")
        self.assertEqual(program.category, "매입·전세임대")
        self.assertEqual(program.subcategory, "매입임대")
        self.assertEqual(program.region, "경기")
        # 2026-12-30: 접수처 운영기간(2026.12.24~2027.01.28)은 신청 시작일이 아니다.
        #   상세만으로는 신청 시작일을 모르므로 비워 두고, 공고문의 `신청접수 2027.1.4.~1.28.` 을
        #   첨부를 읽은 뒤(pipeline._refresh_period) 채운다 — 같은 화면의 한눈에 보기와 어긋나던 값.
        self.assertIsNone(program.apply_start)
        self.assertEqual(program.apply_end, "2027-01-28")
        self.assertEqual(program.deadline, "2027-01-28")
        self.assertEqual(program.extra["schedule"], {"접수": "2026.12.24~2027.01.28"})
        self.assertEqual(len(program.attachments), 2)
        # 요약이 첨부 파일 이름(`…공고문.hwp (2344448 Byte)`)이 되지 않는다
        self.assertEqual(
            program.summary,
            "경기도형 창업특화주택(특화형 매입임대주택) 입주자 추가 모집 공고(운영기관 : 나눔과미래)",
        )
        self.assertTrue(program.url.startswith("https://apply.gh.or.kr/sb/sr/sr7155/"))


if __name__ == "__main__":
    unittest.main()
