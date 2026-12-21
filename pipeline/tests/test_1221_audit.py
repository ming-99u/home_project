"""2026-12-21 이용자 점검 — 전환 예시 월세 문맥 판정(1150), LH 1105·GH 930 기계 칸 교정.

원문은 실제 공고문(첨부 HWPX/PDF 글자 추출)에서 그대로 잘라 왔다.

* `lh:…1150`(구리시 기숙사형 청년주택): 임대조건은 보증금 60만원·월세 "시중 시세 40%(주택별 별도)"인데,
  전환 예시 문장 "임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소"의 15,000원이
  월세로 굳어 카드·JSON-LD·계산기 딥링크까지 번졌다. 보증금 60만원/월 1만원 같은 실제 조건과 숫자
  조합이 겹치므로, 그 금액이 **전환 예시 문장에만** 나오는지 첨부 본문 문맥으로 가른다.
* `lh:…1105`(서울 고령자 매입임대): 대상이 65세 이상 고령자뿐인데 '청년·한부모가족·일반'이 붙었고,
  신청 방법이 온라인 접수로 나갔다(실제 주민등록지 행정복지센터 방문만). 단지 위치는 "강동구 10
  서울시 강동구 소재"만 보였다(실제 강동·금천·은평). 일정에 자리표시 날짜 9999.01.01 이 남았다.
* `gh:930`(힐스테이트 구리역 장기전세): 일반공급(무주택세대구성원)인데 현장접수 편의 대상인 '고령자'가
  대상 계층으로 붙었고, 상세 표의 현장접수기간(12.21~24)이 공고문의 사전예약 기간(12.16~17)과 달랐다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize, pipeline, units  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402
from home_data.sources import gh, lh  # noqa: E402

# ── lh:…1150 — 공고문(첨부) 임대조건·전환 예시 줄 (실제 문장 그대로) ─────────────────
LH_1150_NOTICE = "\n".join(
    [
        "임대조건 | • 시중 시세 40% • 공급대상 주택별 임대조건은 첨부 “주택내역” 참조",
        "임대보증금-월임대료 전환 | • 임대보증금을 10만원 단위로 증액하여 월임대료를 낮출 수 있음 "
        "- (전환한도) 기본 월임대료의 최대 60%를 보증금으로 전환 가능 "
        "- (증액 전환이율) 연 6% - (계산방법) 임대보증금 증액분 × 6% ÷ 12개월 = 월임대료 감소분 "
        "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소",
        "* 재계약 시 관계 법령이 정한 범위 내에서 임대보증금 및 월임대료가 인상될 수 있으며 "
        "전환이율, 하한기준액 등은 실제 적용 시점에 변동될 수 있습니다.",
    ]
)

# 실제 월세가 함께 적힌 글 — 예시 문장이 있어도 15,000원이 실제 조건이면 월세로 남겨야 한다
LH_REAL_AND_EXAMPLE = "\n".join(
    [
        "임대보증금 60만원",
        "월임대료 15,000원",
        "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소",
    ]
)

# ── lh:…1105 — 공고문(첨부) 자격·신청장소·모집지역 표 ───────────────────────────
LH_1105_ATTACHMENT = "\n".join(
    [
        "서울지역본부 고령자 매입임대주택 예비입주자 모집 공고 (강동구, 금천구, 은평구)",
        "• (고령자 기준) 고령자 매입임대주택은 65세 이상 고령자만 신청 가능합니다.",
        "• 서류접수는 방문접수로만 받으며, 1순위에서 모집인원 마감시 2순위 모집은 하지 않습니다.",
        "1 | | 모집지역 및 모집세대수 : 총 110세대",
        "구분 | 1인 가구(1형) | 대상주택 소재지",
        "강동구 | 10 | 서울시 강동구 소재",
        "금천구 | 10 | 서울시 금천구 소재",
        "은평구 | 90 | 서울시 은평구 소재",
        "4 | | 신청 및 입주절차",
        "주민등록지 행정복지센터 (주민센터) | 지자체",
        "■ 신청장소 및 접수기간",
        "순위 | 접수기간 | 신청장소",
        "1순위 | 2026.12.21(월)~12.22(화) | 주민등록지 행정복지센터 (주민센터)",
        "2순위 | 2026.12.23.(수) | 주민등록지 행정복지센터 (주민센터)",
        "■ 신청자격 및 입주자 선정기준",
        "• 입주자 모집공고일(2026.11.24) 현재 사업대상지역에 주민등록이 등재되어 있는 65세 이상(1961.11.24 이전 출생)의 "
        "무주택세대구성원으로서 아래의 1, 2순위 자격을 갖춘 자",
        "※ 단, 고령자 매입임대주택 기입주자는 신청 불가함",
    ]
)

# PDF 글자처럼 칸 구분자(|) 없이 풀린 모집지역 표
LH_1105_PDF_LOCATION = "\n".join(
    [
        "1 모집지역 및 모집세대수 : 총 110세대",
        "구분 1인 가구(1형) 대상주택 소재지",
        "강동구 10 서울시 강동구 소재",
        "금천구 10 서울시 금천구 소재",
        "은평구 90 서울시 은평구 소재",
        " * 모집지역 및 주택 유형 등에 따라 승강기가 설치되지 않은 주택이 있으니 신청 시 참고 부탁드립니다.",
    ]
)

# ── gh:930 — 공고문(HWP) 본문 곳곳의 '고령자' 편의 안내와 자격 문장 ──────────────
GH_930_ATTACHMENT = "\n".join(
    [
        "힐스테이트 구리역 (59형) 장기전세주택 입주자 및 예비입주자 모집",
        "▪ 주택청약은 GH주택청약센터를 통한 인터넷 청약 신청을 원칙으로 합니다. (※모바일청약 불가)",
        "단, 만 65세 이상 고령자·장애인으로서 인터넷 신청이 어려운 경우 예약자에 한하여 ‘현장청약접수’를 진행합니다",
        "입주자 모집공고일(‘26.12.11.) 현재 무주택세대구성원으로서 ‘소득·총자산,자동차 보유기준’ 및 기타 관련법에서 정한 요건을 충족하는 자",
        "■ 현장방문 신청방법 (만 65세 이상 고령자 · 장애인 등 사전예약자에 한함)",
        "▪ 현장접수 예약기간 : ‘26.12.16.(수) ~ 12.17.(목) 10:00~17:00",
        "▪ 현장접수 예약방법 : 주택관리공단으로 전화 예약 (전화번호 : 031-378-1040 *내선2번)",
    ]
)

GH_930_DETAIL_SCHEDULE = "\n".join(
    [
        "공급일정",
        "온라인접수기간 : 2026.12.21 10:00 ~ 2026.12.24 16:00",
        "현장접수기간 : 2026.12.21 10:00 ~ 2026.12.24 16:00",
        "서류제출대상자 발표일 : 2026.12.28 17:00",
        "서류제출기간 : 2026.12.28 10:00 ~ 2027.01.06 17:00",
        "당첨자발표일 : 2027.04.23 17:00",
    ]
)


class TransitionExampleContextTest(unittest.TestCase):
    """lh:…1150 — 숫자 조합이 아니라 첨부 문맥(예시 문장에만 등장)으로 월세를 가른다."""

    def test_15000_appears_only_in_example_sentence(self):
        self.assertTrue(normalize.is_transition_example_rent_in_text(15_000, LH_1150_NOTICE))
        self.assertFalse(normalize.is_transition_example_rent_in_text(10_000, LH_1150_NOTICE))

    def test_60_man_deposit_with_15000_is_example_only_with_context(self):
        # 숫자만 보면 실제 조건(보증금 60만원/월 1만원)과 겹쳐 예시라고 단정하지 않는다
        self.assertFalse(normalize.is_transition_example_rent((600_000, 600_000), (15_000, 15_000)))
        # 첨부 문맥을 주면 예시로 판정한다
        self.assertTrue(
            normalize.is_transition_example_rent((600_000, 600_000), (15_000, 15_000), text=LH_1150_NOTICE)
        )
        self.assertTrue(
            normalize.is_transition_example_rent((600_000, 600_000), (10_000, 10_000), text=LH_1150_NOTICE)
            is False
        )

    def test_drop_keeps_real_deposit_60man(self):
        deposit, rent = normalize.drop_transition_example(
            (600_000, 600_000), (15_000, 15_000), text=LH_1150_NOTICE
        )
        self.assertEqual(deposit, (600_000, 600_000), "보증금 60만원은 실제 조건이라 남긴다")
        self.assertEqual(rent, (None, None), "전환 예시 문장에만 있는 월 15,000원은 비운다")

    def test_real_condition_sentence_keeps_15000(self):
        self.assertFalse(normalize.is_transition_example_rent_in_text(15_000, LH_REAL_AND_EXAMPLE))
        self.assertFalse(
            normalize.is_transition_example_rent((600_000, 600_000), (15_000, 15_000), text=LH_REAL_AND_EXAMPLE)
        )

    def test_amount_text_uses_context(self):
        self.assertTrue(
            normalize.is_transition_example_amount("보증금 60만원 · 월 1만 5,000원", context=LH_1150_NOTICE)
        )
        self.assertFalse(normalize.is_transition_example_amount("보증금 60만원 · 월 1만 5,000원"))
        self.assertFalse(
            normalize.is_transition_example_amount("보증금 60만원 · 월 1만원", context=LH_1150_NOTICE)
        )

    def test_rent_money_with_notice_text_has_no_monthly(self):
        deposit, rent = normalize.rent_money(LH_1150_NOTICE)
        self.assertEqual(rent, (None, None))

    def test_reconcile_money_clears_saved_example_rent(self):
        class Db:
            def __init__(self):
                self.patched: list[tuple[str, dict]] = []

            def patch_program(self, program_id, fields, content_hash=""):
                self.patched.append((program_id, fields))
                return True

        db = Db()
        counts: dict[str, int] = {}
        row = {
            "id": "lh:2015122300021150",
            "category": "매입·전세임대",
            "attachment_text": LH_1150_NOTICE,
        }
        state = {
            "id": "lh:2015122300021150",
            "content_hash": "h1150",
            "deposit_min": 600_000,
            "deposit_max": 600_000,
            "rent_min": 15_000,
            "rent_max": 15_000,
            "amount": "보증금 60만원 · 월 1만 5,000원",
        }
        pipeline._reconcile_money(db, row, state, counts)
        self.assertEqual(len(db.patched), 1)
        fields = db.patched[0][1]
        self.assertIsNone(fields["rent_min"])
        self.assertIsNone(fields["rent_max"])
        self.assertEqual(fields["amount"], "보증금 60만원")
        self.assertEqual(counts.get("patched"), 1)


class Lh1105Test(unittest.TestCase):
    def test_target_is_senior_only(self):
        target = lh.target_from_attachment(LH_1105_ATTACHMENT, "[서울지역본부] 고령자 매입임대주택 예비입주자 모집공고")
        self.assertEqual(target, "고령자, 무주택세대구성원")

    def test_apply_method_is_visit_to_community_center(self):
        self.assertEqual(
            lh.apply_method(LH_1105_ATTACHMENT, default=""),
            "현장 접수 — 주민등록지 행정복지센터",
        )

    def test_location_reads_all_three_districts(self):
        self.assertEqual(units.parse_location(LH_1105_ATTACHMENT), "강동구·금천구·은평구")
        self.assertEqual(units.parse_location(LH_1105_PDF_LOCATION), "강동구·금천구·은평구")

    def test_guide_schedule_drops_placeholder_9999(self):
        row = {
            "source": "lh",
            "apply_start": "2026-12-21",
            "apply_end": "2026-12-23",
            "attachment_text": LH_1105_ATTACHMENT,
        }
        guide = {
            "schedule": {
                "접수": "당첨자발표일 : 9999.01.01",
                "당첨자발표": "9999.01.01",
                "마감": "2026-12-23",
            }
        }
        fixed = pipeline.tidy_guide_schedule(row, guide)
        self.assertEqual(fixed["schedule"], {"마감": "2026-12-23", "접수": "2026.12.21 ~ 2026.12.23"})

    def test_guide_location_fixes_table_row(self):
        row = {"source": "lh", "attachment_text": LH_1105_ATTACHMENT}
        guide = {"location": "강동구 10 서울시 강동구 소재"}
        fixed = pipeline.tidy_guide_location(row, guide)
        self.assertEqual(fixed["location"], "강동구·금천구·은평구")

    def test_attachment_fields_fix_existing_row(self):
        row = {
            "source": "lh",
            "name": "[서울지역본부] 고령자 매입임대주택 예비입주자 모집공고",
            "target": "청년, 한부모가족, 고령자, 일반, 무주택세대구성원",
            "apply_method": "LH청약플러스 온라인 접수(또는 모바일 앱)",
            "attachment_text": LH_1105_ATTACHMENT,
        }
        fields = pipeline.attachment_fields(row)
        self.assertEqual(fields["target"], "고령자, 무주택세대구성원")
        self.assertEqual(fields["apply_method"], "현장 접수 — 주민등록지 행정복지센터")


class Gh930Test(unittest.TestCase):
    def test_target_is_household_member_only(self):
        target = gh.target_from_attachment(
            GH_930_ATTACHMENT, "[정정공고] 힐스테이트 구리역(59형) 장기전세주택 입주자 및 예비입주자 모집"
        )
        self.assertEqual(target, "무주택세대구성원")

    def test_apply_method_pc_and_reserved_onsite(self):
        self.assertEqual(
            gh.apply_method(GH_930_ATTACHMENT, default=""),
            "GH주택청약센터 PC 접수(현장은 사전예약)",
        )

    def test_onsite_reservation_period_is_12_16_to_17(self):
        self.assertEqual(gh.onsite_reservation_period(GH_930_ATTACHMENT), ("2026-12-16", "2026-12-17"))

    def test_detail_schedule_onsite_is_reconciled_with_notice(self):
        schedule = gh._schedule(GH_930_DETAIL_SCHEDULE)
        self.assertEqual(schedule.get("현장접수"), "2026.12.21 10:00 ~ 2026.12.24 16:00")
        fixed = gh.reconcile_schedule_with_notice(GH_930_ATTACHMENT, schedule)
        self.assertEqual(fixed.get("현장접수"), "2026.12.16 ~ 2026.12.17 (사전예약)")
        self.assertEqual(fixed.get("접수"), "2026.12.21 10:00 ~ 2026.12.24 16:00")
        # 두 번 돌려도 같다
        self.assertEqual(gh.reconcile_schedule_with_notice(GH_930_ATTACHMENT, fixed), fixed)

    def test_pipeline_refresh_schedule_for_gh(self):
        program = NormalizedProgram(
            source="gh",
            source_id="930",
            name="[정정공고] 힐스테이트 구리역(59형) 장기전세주택 입주자 및 예비입주자 모집",
            url="",
            attachment_text=GH_930_ATTACHMENT,
        )
        program.extra = {"schedule": gh._schedule(GH_930_DETAIL_SCHEDULE)}
        pipeline._refresh_schedule(program)
        self.assertEqual(program.extra["schedule"]["현장접수"], "2026.12.16 ~ 2026.12.17 (사전예약)")

    def test_guide_schedule_fixes_onsite(self):
        row = {
            "source": "gh",
            "apply_start": "2026-12-21",
            "apply_end": "2026-12-24",
            "attachment_text": GH_930_ATTACHMENT,
        }
        guide = {
            "schedule": {
                "접수": "2026.12.21 10:00 ~ 2026.12.24 16:00",
                "현장접수": "2026.12.21 10:00 ~ 2026.12.24 16:00",
            }
        }
        fixed = pipeline.tidy_guide_schedule(row, guide)
        self.assertEqual(fixed["schedule"]["현장접수"], "2026.12.16 ~ 2026.12.17 (사전예약)")

    def test_attachment_fields_fix_existing_row(self):
        row = {
            "source": "gh",
            "name": "[정정공고] 힐스테이트 구리역(59형) 장기전세주택 입주자 및 예비입주자 모집",
            "target": "고령자, 무주택세대구성원",
            "apply_method": "GH청약센터 온라인 접수 또는 현장 접수",
            "attachment_text": GH_930_ATTACHMENT,
        }
        fields = pipeline.attachment_fields(row)
        self.assertEqual(fields["target"], "무주택세대구성원")
        self.assertEqual(fields["apply_method"], "GH주택청약센터 PC 접수(현장은 사전예약)")


if __name__ == "__main__":
    unittest.main()
