"""2026-12-22 점검 — SH 장기전세 금액·접수기간·대상 교정, 충주 정정 승계, LH 현장 접수처, xlsx 표.

원문은 실제 공고문(첨부 PDF·HWPX 글자 추출, LH 공고 본문)에서 그대로 잘라 왔다.

* `sh:315160`(제9차 장기전세주택2 미리내집)·`sh:315155`(제52차 장기전세):
  공고문 표는 `전세금액(천원) | 계약금(10%) | 잔금(90%) | 면적…` 인데 `money_table` 이
  넷째 숫자(다음 행의 전세금)를 월임대료로 읽어 `월 25만원~56만원`·`월 3만원~56만원` 을 만들었고,
  보증금 9억 상한이 13억 8,840만원(1,388,400천원)을 잘라 3억 배증금만 남겼다.
* `sh:315155` 접수 기간: 본문의 `[1순위] 2027. 1. 14. ~ 1. 15.`·표지의 `’27.01.14.` 표기를
  읽지 못해, "당첨자 발표 14일 전인 2027.07.02.까지 수정 가능" 문장이 마감일이 됐다.
* `sh:315160`·`sh:315155` 신청 방법: `서류제출(우편접수)` 문구를 신청 방법으로 읽어 "우편 접수"가 됐다.
* `sh:315160` 대상: 자격 문단의 신혼부부·예비신혼부부가 빠졌고, `sh:315155` 는 우선공급 가점표의
  수급자·차상위가 붙었다.
* `lh:…1233`(충주 국민(매입)임대): 신청 방법이 "행정복지센터" — 임신진단서 발급처 문구를 집었고,
  실제 접수처는 더푸른 리버뷰 101동 215호 · 호암부강 101동 217호다.
* 충주 원 공고 `lh:…1229` 와 정정판 `lh:…1233` 이 제목의 '자격완화' 한 낱말 탓에 다른 묶음이 됐다.
* `lh:…1231`(경남 4차 신혼·신생아 매입임대Ⅰ): 보증금·월세가 첨부 `공급주택목록.xlsx` 에만 있어
  ooxml 로 버려졌다 → 행별 표로 읽어 최소~최대 금액을 뽑는다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import attachments, normalize  # noqa: E402
from home_data.sources import lh, sh  # noqa: E402

FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"

# ── sh:315160 전세금액 표 (실제 공고문 행 그대로) ─────────────────────────────
SH_315160_JEONSE = "\n".join(
    [
        "전세금액(천원) 세대 당 계약면적(㎡)",
        "난방 방식 입주 시작 (예정)계 계약금 (계약시) 10% 잔금 (입주시) 90%",
        "성동구 래미안길음센터피스 33 일반 5 255,060 25,506 229,554 33.46 13.62 21.13 68.21 개별난방",
        "힐스테이트 청량리 메트로블 41 일반 3 346,320 34,632 311,688 41.39 17.89 29.45 88.73 개별난방",
        "동작구 남성두산위브트레지움 59 일반 3 563,940 56,394 507,546 59.99 21.80 27.24 108.96 개별난방",
        "청량리역 롯데캐슬 SKY-L65 29 일반 1 255,840 25,584 230,256 29.79 13.39 17.61 60.79 개별난방",
        "36 일반 1 317,460 31,746 285,714 36.96 16.37 21.84 75.17 개별난방",
        "강남구 래미안퍼스티지 59 일반 26 1,045,200 104,520 940,680 59.89 27.57 38.98 126.44 지역난방 "
        "84 일반 6 1,388,400 138,840 1,249,560 84.93 28.21 55.28 168.42 지역난방",
    ]
)

# ── sh:315155 전세금액 표 — 첫 행 156,000천원·마지막 1,388,400천원 (실제 행 그대로) ──
SH_315155_JEONSE = "\n".join(
    [
        "전세금액(천원) 세대 당 계약면적(㎡)",
        "강북구 프레비스타 (수유동 486-682) 41 일반 4 156,000 15,600 140,400 41.66 12.08 6.38 60.12 개별난방",
        "중랑구 e편한세상화랑대 59 3 419,640 41,964 377,676 59.99 20.39 41.32 121.69 개별난방 "
        "청광플러스원* 84 1 373,620 37,362 336,258 84.96 22.31 45.07 152.34 개별난방",
        "강남구 래미안퍼스티지* 59 27 1,045,200 104,520 940,680 59.89 27.57 38.98 126.44 지역난방 "
        "84 2 1,388,400 138,840 1,249,560 84.93 28.21 55.28 168.42 지역난방",
    ]
)

# ── sh:315155 표지의 순위별 접수기간 (실제 PDF 글자 추출 그대로) ──────────────
SH_315155_COVER = "\n".join(
    [
        "1순위 접수기간",
        "’27.01.14.(목)",
        "~01.15.(금)",
        "2순위 접수기간",
        "’27.01.18.(월)",
        "3·4순위 접수기간",
        "’27.01.19.(화)",
        "’27.02.17.(수)",
    ]
)

# ── sh:315155 공고 본문(게시판)의 순위별 접수 안내 ────────────────────────────
SH_315155_BOARD = "\n".join(
    [
        "■ 청약신청 일정(인터넷 및 방문)",
        "○ [1순위] 2027. 1. 14.(목) 10:00 ~ 2027. 1. 15.(금) 17:00 (12:00 ~ 13:00 점심시간 제외)",
        "○ [2순위] 2027. 1. 18.(월) 10:00 ~ 17:00 (12:00 ~ 13:00 점심시간 제외)",
        "○ [3·4순위] 2027. 1. 19.(화) 10:00 ~ 17:00 (12:00 ~ 13:00 점심시간 제외)",
    ]
)

# ── sh:315155 — '수정 가능' 문장이 접수 마감으로 잡히던 실제 문장 ──────────────
SH_315155_FIX_CLAUSE = (
    "신청 이후 인적사항(이름, 주소, 연락처 등)에 변경이 있는 경우에는 반드시 우리 공사에 즉시 통보하거나, "
    "청약 접수기간이 끝난 이후부터 공사 홈페이지에서 주소, 연락처를 직접 수정하여 주시기 바랍니다"
    "(당첨자 발표 14일 전인 2027.07.02. 00:00까지 수정 가능)."
)

# ── sh:315160 신청자격 문단 (실제 문장 그대로) ────────────────────────────────
SH_315160_TARGET = "\n".join(
    [
        "제9차 장기전세주택2(아파트형 미리내집) 입주자 모집",
        "■ 입주 자격 기준 산정 시점은 입주자 모집 공고일로 판단하는 것을 원칙으로 합니다. 다만, 우리공사가 ",
        "입주대상자 확정을 목적으로 사회보장정보시스템을 통해 확인한 입주자격은 그 조회 결과를 기준으로 ",
        "입주자격을 판단합니다.",
        "신청 자격4",
        "가. 신청자격",
        " 입주자 모집 공고일(2026. 12. 21.) 현재 서울특별시에 거주하는 무주택세대구성원 ",
        "(예비신혼부부의 경우 혼인으로 구성될 세대원이 무주택자)으로서 아래의 요건을 모두 갖춘 자 ",
        "(신혼부부는 ①-㉮와 ②~③과 ⑤를, 예비신혼부부는 ①-㉯와 ②~⑤를 모두 갖추어야 함.)",
        "①-㉮ (신혼부부) 「가족관계의 등록 등에 관한 법률」에 따라 혼인 신고를 한 날로부터 7년 이내(2019. 12. 22. 이후, 당일포함) 인 자",
    ]
)

# ── sh:315155 신청자격 문단 + 우선공급 가점표의 수급자·차상위 (실제 문장 그대로) ──
SH_315155_TARGET = "\n".join(
    [
        " - 청약 신청 시점에는 신청자격(무주택세대구성원 해당 여부, 소득, 총자산·자동차 보유 기준)을 검증하지 않으며, ",
        "서류심사대상자로 선정된 신청자에 한해 자격을 검증합니다. ",
        "가 신청자격",
        "➜ 입주자 모집 공고일(2026.12.21.) 현재 서울특별시에 거주하는 성년자인 무주택세대구성원으로서 ",
        "유형별 소득・총자산, 자동차 보유 기준 및 기타 관련법에서 정한 요건을 충족하는 사람",
        " ※ 상계장암지구는 의정부시 거주자 포함",
        " ○ 민법상 미성년자(만19세 미만)·외국인은 신청할 수 없습니다.",
        "③ 부 또는 모가 외국인인 한부모가족*으로서 미성년자녀(내국인)가 세대주인 경우",
        "그 외 우선공급계층 배점합산",
        "③사회취약계층 전원에 해당",
        "- 생계급여 또는 의료급여 수급자 차상위계층이거나, 생계·의료급여 이외의 수급자",
    ]
)

# ── sh:315160·315155 신청방법 — 서류제출 우편 문구와 인터넷 청약 원칙 ──────────
SH_315160_APPLY = "\n".join(
    [
        "■ 청약은 인터넷 또는 모바일 청약신청(https://www.i-sh.co.kr/app)이 원칙입니다.",
        " - 단, 인터넷 신청이 어려운 중증 장애인 등에 한하여 방문접수를 진행합니다.",
        "서류심사 대상자 서류제출 (우편접수) 2.22.~2.24. 등기우편",
    ]
)

# ── lh:…1233 접수처 표 + 현장접수만 문구 (실제 문장 그대로) ────────────────────
LH_1233_APPLY = "\n".join(
    [
        "단지명 | 주택형 | 접수일시 | 접수처",
        "충주 더푸른 리버뷰 | 28㎡ / 38㎡ | 26.12.29(화) | 10:00~15:00 (12:00~13:00 제외) | 26.12.29(화) | 충주더푸른리버뷰 101동 215호",
        "충주 호암 부강 | 26,27㎡ | 26.12.30(수) | 10:00~15:00 (12:00~13:00 제외) | 26.12.30(수) | 충주호암부강 101동 217호",
        "※ 지정된 장소에서 현장접수만 가능하며, 인터넷·모바일 청약은 불가합니다.",
        "■ 모집일정 : 현장접수만 가능",
        "단지명 | 주택형 | 신청일시 | 신청장소",
        "충주 더푸른 리버뷰 | 28㎡ | 2026.12.29(화) 10:00~15:00 (12:00~13:00 제외) | 충주더푸른리버뷰 101동 215호 (충북 충주시 창현로 1336)",
        "충주 호암 부강 | 26,27㎡ | 2026.12.30.(수) 10:00~15:00 (12:00~13:00 제외) | 충주호암부강 101동 217호 (충북 충주시 호암중앙2로 31)",
        "임신진단서 : 의료기관에서 발급, 입양관계증명서 : 행정복지센터에서 발급",
    ]
)


class ShJeonseTableTest(unittest.TestCase):
    """`전세금액(천원)` 표를 월세표로 읽지 않고 전세금 범위를 20억 상한으로 읽는다."""

    def test_315160_jeonse_not_monthly_rent(self):
        self.assertEqual(normalize.money_table(SH_315160_JEONSE), ((None, None), (None, None)))
        self.assertEqual(normalize.jeonse_table(SH_315160_JEONSE), (255_060_000, 1_388_400_000))
        self.assertEqual(
            normalize.rent_money(SH_315160_JEONSE),
            ((255_060_000, 1_388_400_000), (None, None)),
        )

    def test_315155_jeonse_not_monthly_rent(self):
        self.assertEqual(normalize.money_table(SH_315155_JEONSE), ((None, None), (None, None)))
        self.assertEqual(normalize.jeonse_table(SH_315155_JEONSE), (156_000_000, 1_388_400_000))
        self.assertEqual(
            normalize.rent_money(SH_315155_JEONSE),
            ((156_000_000, 1_388_400_000), (None, None)),
        )

    def test_deposit_cap_is_20eok(self):
        self.assertEqual(normalize._deposit_value(1_388_400, 1_000), 1_388_400_000)
        self.assertEqual(normalize._deposit_value(1_388_400_000, 1), 1_388_400_000)
        self.assertIsNone(normalize._deposit_value(2_100_000_000, 1))

    def test_deposit_only_table_reads_over_9eok(self):
        text = "\n".join(
            [
                "임대보증금(천원)",
                "59형 | 1,388,400 | 138,840 | 1,249,560",
            ]
        )
        self.assertEqual(normalize.deposit_only_table(text), (1_388_400_000, 1_388_400_000))

    def test_rent_from_unit_table_reads_over_9eok(self):
        text = "보증금(원) 임대료(원)\n101 1,388,400,000 100,000"
        self.assertEqual(
            normalize.rent_from_unit_table(text),
            ((1_388_400_000, 1_388_400_000), (100_000, 100_000)),
        )


class AmendmentModifierTest(unittest.TestCase):
    """'자격완화' 수식어는 같은 공고(충주 원 공고 ↔ 정정판)를 갈라 놓지 않는다."""

    ORIGINAL = "충주시지역 국민(매입)임대주택 입주자 모집 공고('26.12.18)"
    AMENDED = "[정정공고]충주시지역 국민(매입)임대주택 자격완화 입주자 모집 공고('26.12.18)"

    def test_modifier_is_removed_from_base_name(self):
        self.assertEqual(normalize.amendment_base_name(self.AMENDED), normalize.amendment_base_name(self.ORIGINAL))

    def test_original_and_amendment_share_one_key(self):
        base = normalize.amendment_key(self.ORIGINAL, "충북", "", "", "lh")
        amended = normalize.amendment_key(self.AMENDED, "충북", "", "", "lh")
        self.assertEqual(base, amended)


class Sh315155ScheduleTest(unittest.TestCase):
    """순위별 접수 패턴에서 2027-01-14 ~ 2027-01-19 를 읽는다."""

    def test_cover_rank_period(self):
        self.assertEqual(sh._apply_period(SH_315155_COVER, reference="2026-12-21"), ("2027-01-14", "2027-01-19"))

    def test_board_rank_period(self):
        self.assertEqual(sh._apply_period(SH_315155_BOARD, reference="2026-12-21"), ("2027-01-14", "2027-01-19"))

    def test_315160_period_unchanged(self):
        self.assertEqual(
            sh._apply_period("○ 인터넷 청약 신청 기간 : 2027. 1. 4.(월) 10:00~2027. 1. 6.(수) 17:00", reference="2026-12-21"),
            ("2027-01-04", "2027-01-06"),
        )

    def test_fix_clause_is_not_a_deadline(self):
        self.assertIsNone(normalize.parse_deadline(SH_315155_FIX_CLAUSE))

    def test_real_deadline_is_still_read(self):
        self.assertEqual(normalize.parse_deadline("2026.12.09.(수) 까지"), "2026-12-09")


class ShApplyMethodTest(unittest.TestCase):
    """서류제출 우편 문구는 신청 방법이 아니다 — 온라인 청약이 원칙인 SH 공고."""

    def test_online_application_beats_document_postal(self):
        self.assertEqual(sh.apply_method(SH_315160_APPLY), sh.DEFAULT_APPLY_METHOD)

    def test_postal_only_still_wins(self):
        self.assertEqual(sh.apply_method("인터넷 청약 불가, 우편접수만 가능합니다"), "우편 접수")

    def test_registered_mail_for_documents_is_not_postal_application(self):
        text = "■ 청약신청 일정(인터넷 및 방문) ○ [인터넷청약] 2027. 1. 4. 10:00 ~ 1. 6. 17:00\n" \
               "■ 서류심사대상자 서류제출기간 : 2027. 2. 22. ~ 2. 24. (등기우편 접수만 인정)"
        self.assertEqual(sh.apply_method(text), sh.DEFAULT_APPLY_METHOD)

    def test_onsite_only_without_online_is_kept(self):
        self.assertEqual(sh.apply_method("현장 접수 : 1층 관리사무소"), "현장 접수")


class ShTargetTest(unittest.TestCase):
    """잘못 붙은 계층을 자격 문단 기준으로 고친다."""

    def test_315160_includes_newlywed_and_pre_newlywed(self):
        self.assertEqual(
            sh.target_from_attachment(SH_315160_TARGET, "제9차 장기전세주택2(미리내집) 입주자 모집 공고"),
            "무주택세대구성원, 신혼부부, 예비신혼부부",
        )

    def test_315155_does_not_tag_priority_points_as_target(self):
        self.assertEqual(
            sh.target_from_attachment(SH_315155_TARGET, "제52차 장기전세주택 입주자 모집 공고"),
            "무주택세대구성원",
        )

    def test_fallback_title_when_no_eligibility_scope(self):
        self.assertEqual(sh.target_from_attachment("아무 내용", "[청년형] 특화형 매입임대주택(서초구) 입주자 모집 공고"), "청년")
        self.assertEqual(sh.target_from_attachment("아무 내용", "○○ 사회주택 입주자 모집 공고문"), "")


class LhOnsitePlaceTest(unittest.TestCase):
    """충주 국민(매입)임대 현장 접수처(단지·동·호)를 행정복지센터보다 먼저 읽는다."""

    def test_onsite_place_is_dong_ho_not_community_center(self):
        self.assertEqual(
            lh.apply_method(LH_1233_APPLY),
            "현장 접수 — 충주더푸른리버뷰 101동 215호 · 충주호암부강 101동 217호",
        )

    def test_community_center_is_kept_when_no_site_table(self):
        text = "접수장소 : 주민등록거주지 관할 읍면동 행정복지센터\n- 당첨자발표일 : 2026.07.06(화)"
        self.assertEqual(lh.apply_method(text), "현장 접수 — 주민등록거주지 관할 읍면동 행정복지센터")


class XlsxExtractTest(unittest.TestCase):
    """lh:…1231 공급주택목록 xlsx — 행별 표로 읽어 보증금·월세 범위를 만든다."""

    def test_extract_and_money_range(self):
        data = (FIXTURES / "lh1231_units.xlsx").read_bytes()
        result = attachments.extract_text("(경남지역본부)26-4차신혼·신생아매입임대Ⅰ공급주택목록(정정).xlsx", data)
        self.assertTrue(result.ok, result.warnings)
        self.assertEqual(result.method, "xlsx")
        self.assertIn("임대보증금 | 월임대료", result.text)
        self.assertEqual(
            normalize.rent_money(result.text),
            ((4_625_000, 13_630_000), (67_910, 334_390)),
        )

    def test_non_xlsx_ooxml_still_warns(self):
        result = attachments.extract_text("안내.docx", b"PK\x03\x04not-a-zip")
        self.assertFalse(result.ok)
        self.assertTrue(result.warnings)


if __name__ == "__main__":
    unittest.main()
