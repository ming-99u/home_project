"""2026-12-15 이용자 점검 — SH 접수기간·월임대료 공백, 무마감 공고, 지원대상 과다 태깅.

* `sh:314674`(서초구 특화형 매입임대): 공고문에 `서류접수 26.12.14~26.12.15`·`월임대료 511,000원`이
  있는데도 DB 에 `apply_start`/`apply_end`/`rent_min` 이 비어 카드가 '기간 확인'으로 남고,
  마감일이 없어 마감돼도 내려가지 않았다. 원인은 (1) 표를 두 자리 연도(`26.12.14`)로 적어
  `_PERIOD`·`_SHORT_RANGE` 가 읽지 못한 것, (2) 모집일정 머리글과 날짜가 다른 줄에 풀려
  칸을 맞출 수 없던 것, (3) '보증금 … 임대료' 머리글 아래 행에서 월임대료를 읽지 못한 것이다.
* 접수 종료일·마감일이 **둘 다** 비면 `home_close_expired` 가 건드리지 못해 무기한 공개된다.
* 고령자/일반 매입임대(`lh:…1105`·`1086`)에 "청년, 한부모가족, 고령자, 일반, 무주택세대구성원"이
  한꺼번에 태깅됐다 — 상세 페이지의 유형 안내(청년·신혼·고령자·일반 매입임대)를 대상으로 주워 담았다.
"""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize, pipeline  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402
from home_data.sources import lh, sh  # noqa: E402

# sh:314674 공고문(PDF 글자 추출) — 실제 문장 그대로
SH_314674_PERIOD = "\n".join(
    [
        "Ⅰ. 모집일정",
        "모집공고",
        "⇨",
        "서류접수",
        "⇨",
        "자격심사",
        "⇨",
        "주택개방",
        "⇨",
        "대상자발표",
        "⇨",
        "계약체결",
        "26.12.14 26.12.14~26.12.15 26.12.16 ~ 개별안내 개별안내 개별안내",
        "* 상기 일정은 사업진행 일정에 따라 변경될 수 있습니다.",
    ]
)

SH_314674_RENT = "\n".join(
    [
        "Ⅱ. 공급주택 : 서울특별시 서초구 강남대로2길 79, 대명파크힐 501호",
        "공급대상 방개수 면적(㎡) 임대조건(원) 모집호수계 전용 공용 보증금 임대료",
        "501호 0 34.29 25.83 8.46 55,000,000 511,000 1호",
        "※ 입주가능일 : 2027년 02월 10일",
    ]
)


def program(**kwargs) -> NormalizedProgram:
    base = dict(
        source="sh",
        source_id="314674",
        name="[청년형] 특화형 매입임대주택(서초구) 입주자 모집 공고",
        url="https://www.i-sh.co.kr/",
        category="매입·전세임대",
    )
    base.update(kwargs)
    return NormalizedProgram(**base)


class ShortYearPeriodTest(unittest.TestCase):
    """두 자리 연도(`26.12.14`)·모집일정 블록에서 접수 기간을 읽는다 (sh:314674)."""

    def test_short_year_range(self):
        self.assertEqual(
            normalize._period_in_cell("26.12.14~26.12.15", None),
            ("2026-12-14", "2026-12-15"),
        )

    def test_month_day_is_not_a_year(self):
        """`12.14`(월.일)를 2012년으로 읽지 않는다 — 두 자리 연도는 점으로 나눈 숫자가 셋일 때만."""
        reference = dt.date(2026, 12, 1)
        self.assertEqual(normalize._period_in_cell("12.14", reference), ("2026-12-14", "2026-12-14"))

    def test_schedule_block_single_range(self):
        self.assertEqual(
            normalize.schedule_block_period(SH_314674_PERIOD, reference="2026-12-14"),
            ("2026-12-14", "2026-12-15"),
        )

    def test_sh_apply_period(self):
        self.assertEqual(
            sh._apply_period(SH_314674_PERIOD, reference="2026-12-14"),
            ("2026-12-14", "2026-12-15"),
        )


class UnitTableRentTest(unittest.TestCase):
    """'보증금 … 임대료' 머리글 아래 행에서 월임대료를 읽는다 (sh:314674 51만1,000원)."""

    def test_row_rent_is_read(self):
        deposit, rent = normalize.rent_money(SH_314674_RENT)
        self.assertEqual(deposit, (55_000_000, 55_000_000))
        self.assertEqual(rent, (511_000, 511_000))

    def test_conversion_header_is_not_a_rent_table(self):
        """상호전환 설명 줄의 예시 금액은 임대조건이 아니다 (2026-12-14 1105·1156·1157)."""
        text = "\n".join(
            [
                "임대보증금 월임대료 상호전환 * 계약시점에 전환이율 변동될 수 있음",
                "101호 300만원 1만원",
                "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소",
            ]
        )
        self.assertEqual(normalize.rent_from_unit_table(text), ((None, None), (None, None)))

    def test_area_decimals_are_not_money(self):
        self.assertEqual(normalize.rent_from_unit_table("보증금(원) 임대료(원)\n34.29 25.83"), ((None, None), (None, None)))


class StaleWithoutEndTest(unittest.TestCase):
    """접수 종료일·마감일이 둘 다 없는 글은 게시일 90일이 지나면 내린다 (2026-12-15)."""

    TODAY = dt.date(2026, 12, 15)

    def test_old_notice_without_any_end(self):
        self.assertTrue(normalize.stale_without_end(None, "", "2026-06-01", today=self.TODAY))

    def test_recent_notice_is_kept(self):
        self.assertFalse(normalize.stale_without_end(None, "", "2026-12-14", today=self.TODAY))

    def test_open_ended_notice_is_kept(self):
        """'상시'·'예산 소진 시'는 계속 모집 중이다 — 내리지 않는다."""
        self.assertFalse(normalize.stale_without_end("상시", "", "2026-01-05", today=self.TODAY))
        self.assertFalse(normalize.stale_without_end(None, "예산 소진 시까지", "2026-01-05", today=self.TODAY))

    def test_dated_notice_is_left_to_close_expired(self):
        self.assertFalse(normalize.stale_without_end("2026-12-15", None, "2026-06-01", today=self.TODAY))

    def test_row_status_becomes_expired(self):
        row = pipeline.program_to_row(program(apply_end=None, deadline="", posted_at="2026-06-01"))
        self.assertEqual(row["status"], "expired")

    def test_recent_row_stays_published(self):
        yesterday = (self.TODAY - dt.timedelta(days=1)).isoformat()
        row = pipeline.program_to_row(program(apply_start=None, apply_end=None, deadline="", posted_at=yesterday))
        self.assertNotEqual(row["status"], "expired")


class TargetLabelsTest(unittest.TestCase):
    """지원 대상 — 제목의 유형 + 자격 칸 근처에서 확인된 계층만 (lh:…1105·1086, sh:314674)."""

    # 상세 페이지 앞부분의 '유형 안내'가 대상으로 새던 모양
    LH_BODY = "\n".join(
        [
            "주택형 안내 : 청년 매입임대주택, 신혼·신생아 매입임대주택, 고령자 매입임대주택, 일반 매입임대주택",
            "입주자격 : 「주택공급에 관한 규칙」 제2조에 따른 무주택세대구성원",
        ]
    )

    def test_elderly_purchase_lease_is_not_tagged_youth(self):
        target = lh.target_from_attachment(self.LH_BODY, "[서울지역본부] 고령자 매입임대주택 예비입주자 모집공고")
        self.assertEqual(target, "고령자, 무주택세대구성원")

    def test_general_purchase_lease_is_not_tagged_elderly(self):
        target = lh.target_from_attachment(self.LH_BODY, "[서울지역본부] 일반 매입임대주택 예비입주자 모집공고")
        self.assertEqual(target, "일반, 무주택세대구성원")

    def test_site_menu_is_not_a_target(self):
        """SH 상세 페이지의 사이트 메뉴(장애인 생산품 구매실적)는 대상이 아니다."""
        text = "\n".join(
            [
                "친환경제품, 중소기업제품, 장애인 생산품 구매실적",
                "Ⅲ. 입주대상자 자격요건",
                "□ 해당 주택은 입주자모집공고일 현재 미혼의 청년을 대상으로 입주자를 모집합니다.",
            ]
        )
        self.assertEqual(sh.target_from_attachment(text, "[청년형] 특화형 매입임대주택(서초구) 입주자 모집 공고"), "청년")

    def test_title_only_when_no_qualification_section(self):
        self.assertEqual(lh.target_from_attachment("아무 내용", "청년 매입임대주택 모집공고"), "청년")

    def test_nothing_confirmed_means_no_tags(self):
        self.assertEqual(lh.target_from_attachment("아무 내용", "[서울지역본부] 매입임대주택 모집공고"), "")


if __name__ == "__main__":
    unittest.main()
