"""2차 가공 — 공고문에 있는 값만 뽑는지 (임대조건·자격·일정·함정·서류)."""

from __future__ import annotations

import json
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import pipeline, refine
from home_data.models import NormalizedProgram

# LH 2026.11.30 공고문(PDF)에서 실제로 확인한 문장들
TEXT = """[서울가좌.휘경행복주택_예비자모집(261130공고).pdf]
서울가좌 ⁃ 휘경 행복주택 입주자 모집
전년도 도시근로자 가구원수별 가구당 월평균소득의 70% 이하인 자
무주택세대구성원인 자로서 총자산가액 34,500만원 이하이고, 자동차가액이 4,542만원 이하
임대보증금 39,900,000원 / 월임대료 150,000원
전환 가능 보증금 한도액 20,000,000원
월임대료의 임대보증금으로 전환시 이율 7%, 임대보증금의 월임대료로 전환시 이율 3.5%
1세대 1주택 신청을 원칙으로 하며, 중복 신청하는 경우 전부 무효처리 합니다.
소득·자산은 사회보장정보시스템을 통해 확인합니다.
청약통장 순위(가입)확인서를 제출해야 합니다.
제출서류: 주민등록등본, 가족관계증명서, 소득증빙서류
서류제출 대상자로 선정된 후 기한 안에 서류를 내지 않으면 당첨이 취소됩니다.
"""


def program(**kwargs) -> NormalizedProgram:
    base = dict(
        source="lh",
        source_id="2015122300021145",
        name="서울가좌,휘경 행복주택 예비입주자 모집공고(2026.11.30)",
        url="https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancInfo.do?panId=2015122300021145",
        category="행복주택",
        region="서울",
        provider="LH",
        agency="LH",
        target="대학생, 청년, 신혼부부",
        amount="보증금 3,990만원 · 월 15만원",
        apply_start="2026-12-14",
        apply_end="2026-12-15",
        deadline="2026-12-15",
        attachment_text=TEXT,
        extra={"schedule": {"접수": "2026.12.14 ~ 2026.12.15", "당첨자발표": "2027.03.31"}},
        deposit_min=39_900_000,
        deposit_max=45_000_000,
        rent_min=120_000,
        rent_max=150_000,
    )
    base.update(kwargs)
    return NormalizedProgram(**base)


class RentTest(unittest.TestCase):
    # 영암남풍 고령자복지주택(2026.12.09) 임대조건 표 발췌 — `26형 | 「가」군 | 2,509,000 | 121,000 …`
    YEONGAM = "\n".join(
        [
            "1. 주택위치 : 전라남도 영암군 영암읍 잠곡동길 81 영구임대주택 100호",
            "2. 모집대상 주택 및 임대조건",
            "■ 임대조건",
            "주택형 | 적용 구분 | 기본임대조건(원) | 전환가능보증금 한도액(원) | 최대전환 시 임대조건(원)",
            "임대보증금 | 월임대료",
            "계 | 계약금 | 잔금",
            "26형 | 「가」군 | 2,509,000 | 121,000 | 2,315,000 | 49,930 | (+) | 3,000,000 | 5,509,000 | 34,930",
            "「나」군 | 9,808,000 | 476,000 | 9,047,000 | 99,700 | (+) | 9,000,000 | 18,808,000 | 44,700",
            "• 임대보증금 100만원 단위로 전환 가능합니다.",
        ]
    )

    def test_deposit_and_monthly(self):
        guide = refine.refine_program(program())["guide"]
        self.assertEqual(guide["rent"]["deposit"], "3,990만원 ~ 4,500만원")
        self.assertEqual(guide["rent"]["monthly"], "12만원 ~ 15만원 (월)")

    def test_conversion_sentence_kept(self):
        guide = refine.refine_program(program())["guide"]
        self.assertIn("3.5%", guide["rent"]["conversion"])

    def test_conversion_unit_sentence_is_not_a_deposit(self):
        """임대보증금 100만원 단위로 전환 가능' 같은 전환 안내는 보증금이 아니다 (2026-12-10 영암남풍)."""
        text = "[공고문.hwpx]\n임대보증금 100만원 단위로 전환 가능합니다.\n임대보증금 4,500,000원\n"
        bare = program(
            amount=None,
            attachment_text=text,
            deposit_min=None,
            deposit_max=None,
            rent_min=None,
            rent_max=None,
            extra={},
        )
        self.assertEqual(refine.refine_program(bare)["guide"]["rent"]["deposit"], "4,500,000원")

    def test_deposit_only_without_monthly_does_not_crash(self):
        """공고문에 보증금 한 줄만 있고 월임대료 범위가 없어도 멈추지 않는다 (2026-12-10 영암남풍)."""
        text = "[공고문.pdf]\n영암남풍 고령자복지주택 예비입주자 모집\n임대보증금 4,500,000원\n신청자격 : 만 65세 이상 무주택자\n"
        bare = program(
            name="영암남풍 고령자복지주택(영구임대) 소득기준완화 예비입주자 모집",
            amount=None,
            attachment_text=text,
            deposit_min=None,
            deposit_max=None,
            rent_min=None,
            rent_max=None,
            extra={},
        )
        guide = refine.refine_program(bare)["guide"]
        self.assertEqual(guide["quick"]["amount"], "보증금 4,500,000원")
        self.assertNotIn("monthly", guide["rent"])
    def test_units_range_keeps_won(self):
        """공고문 표의 보증금·월세를 원 단위 그대로 범위로 쓴다 (2026-12-10 영암남풍)."""
        bare = program(
            name="영암남풍 고령자복지주택(영구임대) 예비입주자 모집",
            amount=None,
            attachment_text=self.YEONGAM,
            deposit_min=None,
            deposit_max=None,
            rent_min=None,
            rent_max=None,
            extra={},
        )
        guide = refine.refine_program(bare)["guide"]
        self.assertEqual(guide["rent"]["deposit"], "2,509,000원 ~ 9,808,000원")
        self.assertEqual(guide["rent"]["monthly"], "121,000원 ~ 476,000원 (월)")
        # 이 문자열이 deposit_min/max·rent_min/max 로 옮겨진다
        self.assertEqual(pipeline._rent_numbers(guide["rent"]), ((2_509_000, 9_808_000), (121_000, 476_000)))


class QualificationTest(unittest.TestCase):
    def test_income_asset_vehicle(self):
        qual = refine.refine_program(program())["guide"]["qualification"]
        self.assertIn("도시근로자", qual["income"])
        self.assertIn("34,500", qual["asset"])
        self.assertIn("4,542", qual["vehicle"])

    def test_no_invention(self):
        bare = program(attachment_text="공고문입니다.", extra={})
        guide = refine.refine_program(bare)["guide"]
        self.assertNotIn("qualification", guide)


class AmountRangeTest(unittest.TestCase):
    """같은 금액이 띄어쓰기만 달라 두 값처럼 보이던 표기 (2026-12-04)."""

    def test_same_value_with_spaces_is_single(self):
        text = (
            "총자산가액 24,500만원 이하\n"
            "총자산가액 24,500 만원 이하\n"
            "자동차가액 4,542만원 이하, 자동차가액 4,542 만원 이하\n"
        )
        qual = refine.qualification(text)
        self.assertEqual(qual["asset"], "총자산 24,500만원 이하")
        self.assertEqual(qual["vehicle"], "자동차 4,542만원 이하")

    def test_tiers_sorted_small_to_large(self):
        text = "총자산가액 34,500만원 이하\n총자산가액 1억 800만원 이하\n"
        qual = refine.qualification(text)
        self.assertEqual(qual["asset"], "총자산 계층별 1억 800만원 ~ 34,500만원 이하")


class MoveInTest(unittest.TestCase):
    """2026년 모집 공고에 실린 옛 예시·사업준공일을 입주 예정일로 쓰지 않는다."""

    def test_past_move_in_dropped(self):
        for value in ("2022.02", "2018.04", "2011.04"):
            p = program(extra={"schedule": {}, "supply": {"입주예정": value}})
            guide = refine.refine_program(p)["guide"]
            self.assertNotIn("입주예정", guide.get("schedule", {}), value)

    def test_future_move_in_kept(self):
        p = program(extra={"schedule": {}, "supply": {"입주예정": "2027.03"}})
        guide = refine.refine_program(p)["guide"]
        self.assertEqual(guide["schedule"]["입주예정"], "2027.03")

    def test_unknown_value_kept(self):
        p = program(extra={"schedule": {}, "supply": {"입주예정": "입주 시기 미정"}})
        guide = refine.refine_program(p)["guide"]
        self.assertEqual(guide["schedule"]["입주예정"], "입주 시기 미정")


class ScheduleTest(unittest.TestCase):
    def test_schedule_from_extra_and_dates(self):
        schedule = refine.refine_program(program())["guide"]["schedule"]
        self.assertEqual(schedule["접수"], "2026.12.14 ~ 2026.12.15")
        self.assertEqual(schedule["당첨자발표"], "2027.03.31")
        self.assertEqual(schedule["마감"], "2026-12-15")

    def test_apply_period_wins_when_schedule_is_another_date(self):
        """표에서 다른 일정 칸을 집어 온 접수 기간은 접수 시작·마감으로 고친다 (2026-12-12 lh:…1156).

        라이브에서는 모집 일정 표의 `접수 기간 2026.12.18`(서류제출대상자 발표일)이
        같은 화면의 `접수 마감 2026-12-16`·한눈에 보기의 `접수 12.14~16` 과 어긋났다.
        """
        p = program(
            extra={
                "schedule": {
                    "접수": "2026.12.18",
                    "서류제출대상자발표": "2026.12.18",
                    "서류제출": "2026.12.21 ~ 2026.12.23",
                }
            }
        )
        guide = refine.refine_program(p)["guide"]
        self.assertEqual(guide["schedule"]["접수"], "2026.12.14 ~ 2026.12.15")
        self.assertEqual(guide["schedule"]["서류제출대상자발표"], "2026.12.18")
        self.assertEqual(guide["quick"]["when"], "2026.12.14 ~ 2026.12.15")

    def test_same_day_keeps_notice_wording(self):
        """같은 날을 가리키면 공고문 표기(요일·시각)를 잃지 않는다."""
        p = program(extra={"schedule": {"접수": "2026. 12. 14.(월) 10:00 ~ 12. 15.(화) 16:00"}})
        schedule = refine.refine_program(p)["guide"]["schedule"]
        self.assertEqual(schedule["접수"], "2026. 12. 14.(월) 10:00 ~ 12. 15.(화) 16:00")

    def test_missing_dates_are_not_overwritten(self):
        """접수 시작·마감을 못 읽은 공고는 표 값을 그대로 둔다."""
        p = program(apply_start=None, apply_end=None, deadline=None, extra={"schedule": {"접수": "2026.12.18"}})
        schedule = refine.refine_program(p)["guide"]["schedule"]
        self.assertEqual(schedule["접수"], "2026.12.18")


class PitfallTest(unittest.TestCase):
    def test_top3_with_evidence(self):
        pitfalls = refine.refine_program(program())["pitfalls"]
        self.assertLessEqual(len(pitfalls), 3)
        self.assertGreaterEqual(len(pitfalls), 2)
        titles = " ".join(p["title"] for p in pitfalls)
        self.assertIn("중복", titles)

    def test_evidence_is_original_sentence(self):
        pitfalls = refine.refine_program(program())["pitfalls"]
        self.assertTrue(any("evidence" in p for p in pitfalls))


class DocumentsTest(unittest.TestCase):
    def test_documents(self):
        docs = refine.refine_program(program())["guide"]["documents"]
        joined = " ".join(docs)
        self.assertIn("주민등록등본", joined)
        self.assertIn("가족관계증명서", joined)

    def test_documents_table_row(self):
        """표로 된 서류 목록(| 로 이어진 줄)도 준비서류로 뽑는다 — 2026-12-02 보강."""
        table = (
            "[공고문.pdf]\n"
            "제출서류 | 주민등록등본, 가족관계증명서\n"
            "| 신분증 | 소득증빙서류 |\n"
        )
        docs = refine.refine_program(program(attachment_text=table))["guide"]["documents"]
        joined = " ".join(docs)
        for name in ("주민등록등본", "가족관계증명서", "신분증", "소득증빙서류"):
            self.assertIn(name, joined)

    def test_documents_heading_same_line(self):
        """'제출서류: A, B' 처럼 머리말과 서류가 한 줄에 있어도 빠뜨리지 않는다."""
        docs = refine.refine_program(
            program(attachment_text="[공고문.pdf]\n제출서류: 주민등록등본, 혼인관계증명서, 청약통장 사본\n")
        )["guide"]["documents"]
        joined = " ".join(docs)
        for name in ("주민등록등본", "혼인관계증명서", "청약통장 사본"):
            self.assertIn(name, joined)

    def test_documents_skip_sentences(self):
        """설명문은 서류로 올리지 않는다."""
        docs = refine.refine_program(
            program(attachment_text="[공고문.pdf]\n제출서류를 기한 안에 내지 않으면 당첨이 취소됩니다.\n")
        )["guide"].get("documents", [])
        self.assertEqual(docs, [])

    def test_checklist(self):
        items = refine.refine_program(program())["guide"]["checklist"]
        self.assertTrue(any("무주택" in item for item in items))


class FormsTest(unittest.TestCase):
    def test_forms_only_https(self):
        p = program(attachments=[
            {"name": "공고문.pdf", "url": "https://apply.lh.or.kr/lhFile.do?fileid=1"},
            {"name": "안내.hwp", "url": "http://apply.lh.or.kr/lhFile.do?fileid=2"},
        ])
        forms = refine.refine_program(p)["guide"]["forms"]
        self.assertEqual(len(forms), 1)
        self.assertTrue(forms[0]["url"].startswith("https://"))


class ScriptFragmentTest(unittest.TestCase):
    """원문 JS 조각이 해설·요약에 남지 않는지 (2026-12-01 [선계약후검증]이천갈산3 건)."""

    def test_schedule_drops_code_value(self):
        p = program(extra={"supply": {"입주예정": "function goGis0(){"}, "schedule": {}})
        guide = refine.refine_program(p)["guide"]
        self.assertNotIn("입주예정", guide.get("schedule", {}))

    def test_script_lines_never_reach_guide(self):
        noisy = TEXT + (
            "\n입주예정월 : \n"
            '<script>function goGis0(){ var pop_title = "지도보기"; }</script>\n'
            "단지 관련 이미지 정보"
        )
        blob = json.dumps(refine.refine_program(program(attachment_text=noisy)), ensure_ascii=False)
        self.assertNotIn("function", blob)
        self.assertNotIn("goGis0", blob)
        self.assertNotIn("pop_title", blob)

    def test_summary_that_is_code_is_cleared(self):
        p = program(summary="입주예정 : function goGis0(){", attachment_text="")
        refine.apply_refined(p, refine.refine_program(p))
        self.assertNotIn("function", p.summary)


class QualificationTableJunkTests(unittest.TestCase):
    """표 조각이 소득 문장에 섞이지 않게 (2026-12-05 하남풍산3단지)."""

    def test_income_sentence_stops_at_table_cell(self):
        text = (
            "하남풍산3단지 국민임대 예비입주자 모집\n"
            "전년도 도시근로자 가구원수별 가구당 월평균소득의 70% 이하이고 | 북한이탈주민등록확인서 | X | 시·군·구청 제출\n"
            "무주택세대구성원\n"
        )
        income = refine.qualification(text).get("income", "")
        self.assertIn("도시근로자", income)
        self.assertNotIn("북한이탈주민등록확인서", income)
        self.assertNotIn("|", income)

    def test_plain_sentence_with_connector_kept(self):
        # 표가 아닌 줄은 '이하이고' 같은 연결어에서 자르지 않는다
        text = (
            "무주택세대구성원인 자로서 총자산가액 34,500만원 이하이고, 자동차가액이 4,542만원 이하\n"
            "전년도 도시근로자 가구원수별 가구당 월평균소득의 70% 이하인 자\n"
        )
        qual = refine.qualification(text)
        self.assertEqual(qual.get("income"), "전년도 도시근로자 가구원수별 가구당 월평균소득의 70% 이하인 자")
        self.assertIn("4,542만원", qual.get("vehicle", ""))


class DocumentNameTests(unittest.TestCase):
    """서류 이름을 괄호 안에서 자르지 않는다 (2026-12-06 라이브 16건)."""

    def test_parenthesis_kept(self) -> None:
        items = refine._doc_items("금융정보 등 (금융·신용·보험정보) 제공 동의서")
        self.assertEqual(items, ["금융정보 등 (금융·신용·보험정보) 제공 동의서"])

    def test_documents_has_no_truncated_name(self) -> None:
        text = "제출서류\n금융정보 등 (금융·신용·보험정보) 제공 동의서\n주민등록표등본(전부표기, 상세)\n"
        docs = refine.documents(text)
        self.assertIn("금융정보 등 (금융·신용·보험정보) 제공 동의서", docs)
        self.assertNotIn("보험정보) 제공 동의서", docs)

    def test_table_cells_still_split(self) -> None:
        items = refine._doc_items("제출서류 | 주민등록등본, 가족관계증명서")
        self.assertEqual(items, ["주민등록등본", "가족관계증명서"])


if __name__ == "__main__":
    unittest.main()
