"""2026-12-10 통합 점검에서 나온 공공임대모아 수집·표시 문제의 회귀 테스트.

근거: `/workspace/_audit1210/REPORT.md` 1-3장과 아침 보고(sh:314619, LH 광주전남지역본부·충주연수2·김제하동).
네트워크를 쓰지 않는다 — 실제 응답에서 잘라 낸 조각과 같은 모양의 글을 넣어 둔다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize
from home_data.models import NormalizedProgram
from home_data.pipeline import _label_rounds
from home_data.sources import lh, sh
from home_data.sources.base import Attachment, Detail, ListEntry


class ShBodySliceTest(unittest.TestCase):
    """`이전글/다음글` 아래 다른 공고 문장이 본문·모집 일정에 섞이지 않는다 (sh:314619)."""

    def test_stops_before_previous_next_posts(self):
        text = (
            "옥류서원 입주자 모집 공고문\n"
            "옥류서원 입주자 모집 공고문\n"
            "- 신청접수기간: 모집공고일 이후 상시 접수 (모집신청일: 2026년 12월 9일(수) ~ 2026년 12월 15일(화))\n"
            "감사합니다.\n"
            "이전글/다음글\n"
            "이전글 [당첨자발표] 2026년 지원주택 입주자 모집공고(2026. 7. 24.) 당첨자 및 예비자 발표2026-12-09\n"
            "다음글 2026년 가양동 육아 협동조합주택 잔여세대 입주자 모집공고 예비 3차 당첨자 발표2026-12-08\n"
        )
        piece = sh._body_slice(text, "옥류서원 입주자 모집 공고문")
        self.assertNotIn("이전글", piece)
        self.assertNotIn("당첨자 및 예비자 발표", piece)
        self.assertIn("2026년 12월 15일", piece)


class ShAttachmentSeqTest(unittest.TestCase):
    """첨부는 화면 번호(existFile)가 아니라 downList 의 fileSeq 로 받는다 (500 방지)."""

    HTML = """
    <script>
      initParam.downList = [{"brdId":"GS0401","seq":"314619","fileSeq":"3","fileSize":"1654036",
        "oriFileNm":"옥류서원 입주자모집공고문.pdf","fileTp":"A"}];
    </script>
    <a href="#" class="btnAttach v1" onclick="existFile('0'); return false;">옥류서원 입주자모집공고문.pdf</a>
    """

    def test_uses_downlist_file_seq(self):
        files = sh.ShSource._files(self.HTML, "314619")
        self.assertEqual(len(files), 1)
        self.assertIn("fileSeq=3", files[0].url)
        self.assertNotIn("fileSeq=1", files[0].url)
        self.assertIn("seq=314619", files[0].url)

    def test_falls_back_to_exist_file_order(self):
        html = '<a href="#" class="btnAttach v1" onclick="existFile(\'0\'); return false;">공고문.pdf</a>'
        files = sh.ShSource._files(html, "314619")
        self.assertEqual(len(files), 1)
        self.assertIn("fileSeq=1", files[0].url)


class PeriodFromNoticeTest(unittest.TestCase):
    """공고문·본문의 `모집신청일: … ~ …` 도 접수 기간으로 읽는다 (옥류서원 '기간 확인' 제거)."""

    def test_mo_jip_sin_cheong_il(self):
        text = "신청접수기간: 모집공고일 이후 상시 접수 (모집신청일: 2026년 12월 9일(수) ~ 2026년 12월 15일(화))"
        self.assertEqual(normalize.parse_period(text), ("2026-12-09", "2026-12-15"))

    def test_day_suffix_with_dotted_date(self):
        text = "접수기간 : 2026.12.02(화) 10:00 ~ 2026.12.07(월) 17:00"
        self.assertEqual(normalize.parse_period(text), ("2026-12-02", "2026-12-07"))

    def test_document_upload_period_is_not_application(self):
        self.assertEqual(normalize.parse_period("서류접수기간 : 2026. 12. 04. ~ 12. 09."), (None, None))


class SummaryBoilerplateTest(unittest.TestCase):
    """카드 요약은 면책·서비스 안내문 대신 금액·대상·마감을 보여 준다 (의왕월암·김제하동)."""

    def test_disclaimer_is_boilerplate(self):
        line = (
            "• 입주자 모집 공고내용과 관련하여 자세한 안내가 이루어질 수 있도록 상담을 실시하고 있으나, "
            "신청자 개별상황 등에 대한 의사소통 오류로 관련사항 착오안내가 이루어지는 경우가 있습니다."
        )
        self.assertTrue(normalize.is_boilerplate_summary(line))

    def test_service_notice_is_boilerplate(self):
        self.assertTrue(normalize.is_boilerplate_summary("본 단지는 LH MyMy서비스 적용 단지입니다."))

    def test_notice_headline_is_boilerplate(self):
        # 2026-12-11: 카드 14건 요약이 공고문 머리말이었다 — 무슨 공고인지 알 수 없다
        for head in (
            "(기준일) 모집공고일은 2026.11.26(목)이며, 이는 입주자격 판단 기준일이 됩니다.",
            "자세한 활용 방법은 공고문을 참고하시기 바랍니다.",
            "세부적인 사항은 아래 공고문 숙지사항과 [예비입주자 발표 및 계약 안내]를 참조하시기 바랍니다.",
            # 대괄호가 낀 형태 — /open 카드에 남아 있던 문장(2026-12-11 실측)
            "세부적인 사항은 아래 [공고문 숙지사항] 및 [당첨 발표 및 계약안내] 내용을 참조하시기 바랍니다.",
        ):
            self.assertTrue(normalize.is_boilerplate_summary(head), head)
        # 실제 내용이 있는 요약은 그대로 둔다
        self.assertFalse(normalize.is_boilerplate_summary("부천 옥길·상동 5개 단지에서 행복주택 예비입주자 420호를 모집합니다."))

    def test_summary_falls_back_to_facts(self):
        text = (
            "• 입주자 모집 공고내용과 관련하여 자세한 안내가 이루어질 수 있도록 상담을 실시하고 있으나, "
            "신청자 개별상황 등에 대한 의사소통 오류로 관련사항 착오안내가 이루어지는 경우가 있습니다.\n"
        )
        summary = lh._summary(text, "의왕월암 A-1블록") or normalize.card_summary(
            amount="보증금 1억 3,000만원 · 월 56만원", target="고령자, 일반", end="2026-12-10"
        )
        self.assertNotIn("상담을", summary)
        self.assertIn("보증금", summary)
        self.assertIn("12월 10일까지 접수", summary)

    def test_lh_draft_summary_is_left_to_the_notice(self):
        self.assertEqual(lh._summary("아무 본문", "의왕월암"), "")

    def test_attachment_sentence_fills_the_summary(self):
        text = "의왕월암 A-1블록 신혼희망타운 행복주택 입주자를 모집합니다.\n상담을 실시하고 있으나 착오안내가 있을 수 있습니다.\n"
        self.assertEqual(normalize.first_useful_sentence(text), "의왕월암 A-1블록 신혼희망타운 행복주택 입주자를 모집합니다.")


class LhRegionTest(unittest.TestCase):
    """`[광주전남지역본부]` 공고가 전국으로 빠지지 않는다 (목록 지역 칸이 '전국')."""

    def _region(self, title: str, body: str = "", names: list[str] | None = None):
        entry = ListEntry(source_id="1", title=title, region_raw="전국")
        detail = Detail(body_text=body, attachments=[Attachment(name=n, url="https://x") for n in names or []])
        return lh._region(entry, detail)

    def test_single_region_prefix(self):
        self.assertEqual(self._region("[경기남부지역본부] 행복주택 입주자 모집"), ("경기", ""))

    def test_combined_prefix_uses_project_area(self):
        # 광주전남 = 두 지역 → 첨부 파일 이름의 `전남광주통합특별시광산구` 로 광주를 가른다
        region = self._region(
            "[광주전남지역본부] 고령자 매입임대주택 예비입주자 모집",
            names=["고령자매입임대주택보유주택목록(전남광주통합특별시광산구).xlsx"],
        )
        self.assertEqual(region, ("광주", ""))

    def test_combined_prefix_stays_national_when_ambiguous(self):
        self.assertEqual(self._region("[광주전남지역본부] 고령자 매입임대주택 모집"), ("전국", ""))

    def test_list_region_wins(self):
        entry = ListEntry(source_id="1", title="[광주전남지역본부] 아무 공고", region_raw="서울특별시")
        self.assertEqual(lh._region(entry, Detail()), ("서울", ""))


class LhApplyMethodTest(unittest.TestCase):
    """현장 접수만 하는 공고에 '온라인 접수'를 붙이지 않는다 (충주연수2·김제하동)."""

    def test_on_site_place_center(self):
        text = "접수장소 : 주민등록거주지 관할 읍면동 행정복지센터\n- 당첨자발표일 : 2026.07.06(화)"
        self.assertEqual(lh.apply_method(text), "현장 접수 — 주민등록거주지 관할 읍면동 행정복지센터")

    def test_on_site_only_phrase(self):
        text = "5. 현장방문 접수장소 : 전북 김제시 하동1길 127, 김제하동관리사무소 (☎063-545-0440)\n6. 참고사항 : 현장접수만 가능"
        self.assertEqual(lh.apply_method(text), "현장 접수 — 전북 김제시 하동1길 127, 김제하동관리사무소")

    def test_template_sentence_is_not_a_signal(self):
        text = "인터넷청약신청 가능 여부는 공고문을 확인하시기 바랍니다. 현장신청만 가능한 경우에는 신청장소를 방문하여 신청하시기 바랍니다."
        self.assertEqual(lh.apply_method(text), lh.DEFAULT_APPLY_METHOD)


class RoundLabelTest(unittest.TestCase):
    """같은 제목 공고 둘이 한 배치에 오면 제목에 게시일을 병기한다 — 회차(1차/2차)는 만들지 않는다."""

    @staticmethod
    def program(source_id: str, name: str, posted: str) -> NormalizedProgram:
        return NormalizedProgram(
            source="sh", source_id=source_id, name=name, url="https://x", posted_at=posted
        )

    def test_same_title_gets_posted_date(self):
        first = self.program("314244", "옥류서원 입주자 모집 공고문", "2026-12-01")
        second = self.program("314619", "옥류서원 입주자 모집 공고문", "2026-12-09")
        _label_rounds([second, first])
        self.assertEqual(first.name, "옥류서원 입주자 모집 공고문 (12.01 공고)")
        self.assertEqual(second.name, "옥류서원 입주자 모집 공고문 (12.09 공고)")

    def test_different_titles_untouched(self):
        one = self.program("1", "가 공고", "2026-12-01")
        two = self.program("2", "나 공고", "2026-12-02")
        _label_rounds([one, two])
        self.assertEqual((one.name, two.name), ("가 공고", "나 공고"))

    def test_same_day_is_not_labelled(self):
        one = self.program("1", "같은 공고", "2026-12-01")
        two = self.program("2", "같은 공고", "2026-12-01")
        _label_rounds([one, two])
        self.assertEqual((one.name, two.name), ("같은 공고", "같은 공고"))


if __name__ == "__main__":
    unittest.main()
