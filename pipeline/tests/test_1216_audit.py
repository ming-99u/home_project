"""2026-12-16 이용자 점검 — 임대보증금 오추출·SH 모집일정 누락·신청 방법·지역 오분류.

원문은 실제 공고문(첨부 PDF 글자 추출)에서 그대로 옮겼다.

* `sh:314905`(백암복지재단 장학관 특화형 매입임대): 임대조건 표는 전 호실 3,000,000원인데,
  붙임 소개자료의 "…원룸 평균 시세는 보증금 1,000만원 기준, 월세 약 625,000원" 이 임대보증금으로
  채택돼 화면·API 에 1,000만원이 나갔다(같은 화면의 요약은 300만원이라 서로 모순).
* `lh:2015122300021213`(김포 여기家): 표는 7,930,000원인데 "…임대보증금의 일부인 50만원을 유보금으로
  우선공제" 문장의 50만원이 채택됐다. 지역도 경기도 김포시인데 '전국', 신청 방법도 우편 접수만인데
  "LH청약플러스 온라인 접수"로 나갔다.
* SH 는 모집일정을 `모집공고/서류접수 2026.12.15.~2027.01.03.` 처럼 '서류접수'로 적는다. 라벨을
  '서류' 6자만 보던 규칙이 이것을 서류제출기간으로 오인해 모집기간을 통째로 비웠다(카드 '기간 확인',
  마감이 지나도 자동 종료 안 됨).
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize, pipeline  # noqa: E402
from home_data.sources import lh, sh  # noqa: E402
from home_data.sources.base import Detail, ListEntry  # noqa: E402

# ── sh:314905 — Ⅱ. 공급주택 표 (호실 번호로 시작하는 행, 호·형 표기 없음) ────────────
SH_314905_TABLE = "\n".join(
    [
        "구분 호실 전용면적(㎡) 보증금 임대료(월) 구분 호실 전용면적(㎡) 보증금 임대료(월)",
        "12호",
        "201 26.59 3,000,000 308,000",
        "15호",
        "201 29.84 3,000,000 471,000",
        "202 33.89 3,000,000 381,000 203 35.00 3,000,000 543,000",
        "203 33.78 3,000,000 383,000 204 29.24 3,000,000 459,000",
        "204 26.56 3,000,000 313,000 301 29.84 3,000,000 562,000",
        "* 서류‧면접심사를 통해 백암복지재단 장학생으로 선정 시 보증금, 임대료 무상 지원 (공과금 본인 부담)",
    ]
)
# 붙임2 소개자료 — 시세를 말하는 문장 (PDF 가 띄어쓰기를 지운 상태 그대로)
SH_314905_MARKET = "\n".join(
    [
        "그러나2026년1학기서울주요대학가원룸평균시세는보증금1,000만원기준,월세약625,000원,",
        "관리비월84,000원(출처:부동산정보플랫폼다방)으로주거에부담을느낄수밖에없는금액입니다.",
    ]
)
# Ⅰ. 모집일정 — 칸 이름과 날짜가 줄마다 따로 풀린 표
SH_314905_SCHEDULE = "\n".join(
    [
        " Ⅰ. 모집일정",
        "※ 입주자(백암복지재단 장학생) 모집일정",
        "입주자(백암장학생) ",
        "모집공고",
        "⇨",
        "서류접수",
        "⇨",
        "서류심사",
        "⇨",
        "면접심사",
        "⇨",
        "합격자발표",
        "2026.12.15.(화)~",
        "2027.01.03.(일)",
        "2026.12.15.(화)~",
        "2027.01.03.(일)23:59",
        "2027.01.04.(월)~",
        "2027.01.22.(금)",
        "2027.01.25.(월)~",
        "2027.02.05.(금)",
        "2027.02.12.(금)",
        "* 상기 일정은 사업진행 일정에 따라 변경될 수 있습니다.",
        " Ⅱ. 공급주택",
    ]
)
SH_314905_APPLY = "□ 신청방법\n - 이메일 제출 : baekamfd@naver.com"

# ── lh:2015122300021213 — 호실별 임대조건 표 ─────────────────────────────────────
LH_1213_TABLE = "\n".join(
    [
        "동 호 모집유형",
        "면적(㎥)",
        "층수 방수",
        "임대조건(원)",
        "전용면적 공용면적 합계 보증금 임대료(월)",
        "1동",
        "303 아동양육 60.0000 12.7940 72.7940 3층 2 7,930,000 562,710 ",
        "404 장애인 59.9560 12.7850 72.7410 4층 2 7,930,000 562,220 ",
        "1동 장애인세대",
    ]
)
LH_1213_DEPOSIT_HOLD = "\n".join(
    [
        "• 퇴거 시 원상복구 완료 여부 등에 대하여 권한있는 제3자에 의한 검증이 필요할 경우에는 ",
        "임대보증금의 일부인 50만원을 유보금으로 우선공제 하며, 원상복구비용(임차인 과실분), ",
        "퇴실 후 세대청소 및 사용료 등 정산 후에 반환됩니다. 자세한 사항은 임대차계약서를 ",
    ]
)
LH_1213_APPLY = "\n".join(
    [
        " • 입주 신청은 우편접수만 가능합니다. (온라인 및 방문접수 불가)",
        " - 주소 : 서울시 양천구 목동로1길 24 사회복지법인 프리웰",
        "■ 공급일정",
    ]
)


class DepositExampleTest(unittest.TestCase):
    """시세·유보금·공제 금액은 임대조건이 아니다 — 표의 값을 쓴다 (2026-12-16)."""

    def test_sh_market_price_is_not_the_deposit(self):
        text = "\n".join([SH_314905_TABLE, SH_314905_MARKET])
        deposit, rent = normalize.rent_money(text)
        self.assertEqual(deposit, (3_000_000, 3_000_000), "붙임 소개자료의 '시세 보증금 1,000만원'을 쓰지 않는다")
        self.assertEqual(rent, (308_000, 562_000))

    def test_lh_holdback_is_not_the_deposit(self):
        text = "\n".join([LH_1213_TABLE, LH_1213_DEPOSIT_HOLD])
        deposit, rent = normalize.rent_money(text)
        self.assertEqual(deposit, (7_930_000, 7_930_000), "'유보금 50만원'을 임대보증금으로 쓰지 않는다")
        self.assertEqual(rent, (562_220, 562_710))

    def test_holdback_sentence_alone_is_dropped(self):
        self.assertTrue(
            normalize.is_example_amount("", "을 유보금으로 우선공제")
        )
        self.assertTrue(normalize.is_example_amount("", " 기준, 월세 약 625,000원"))
        self.assertTrue(normalize.is_example_amount("전세금 지원한도 ", ""))

    def test_real_table_values_are_kept(self):
        """'시중 시세의 40% (임대보증금 100만원)' 같은 실제 임대조건은 그대로 읽는다."""
        text = "임대조건 | 시중 시세의 40% (임대보증금 100만원) | 시중 시세의 50% (임대보증금 200만원)"
        deposit, _ = normalize.rent_money(text)
        self.assertEqual(deposit, (1_000_000, 2_000_000))


class ShScheduleTest(unittest.TestCase):
    """SH 의 '서류접수'는 신청 접수다 — 모집기간을 비우지 않는다 (2026-12-16)."""

    def test_label_with_slash_is_apply_period(self):
        self.assertEqual(
            normalize.parse_period("모집공고/서류접수 2026.12.15.~2027.01.03.(일) 23:59"),
            ("2026-12-15", "2027-01-03"),
        )

    def test_vertical_schedule_table(self):
        self.assertEqual(
            normalize.schedule_block_period(SH_314905_SCHEDULE, reference="2026-12-15"),
            ("2026-12-15", "2027-01-03"),
        )
        self.assertEqual(
            sh._apply_period(SH_314905_SCHEDULE, reference="2026-12-15"),
            ("2026-12-15", "2027-01-03"),
        )

    def test_document_period_is_still_not_apply(self):
        """LH 의 '서류접수기간'(서류 제출 기간)은 신청 기간이 아니다 — 그대로 건너뛴다."""
        text = "공급일정 접수기간 : 서류제출대상자 발표일 : 2026.12.04 서류접수기간 : 2026.12.04 ~ 2026.12.09"
        self.assertEqual(normalize.parse_period(text), (None, None))
        self.assertEqual(normalize.parse_period("서류접수기간 : 2026. 12. 21. ~ 2026. 12. 23."), (None, None))


class ApplyMethodTest(unittest.TestCase):
    """접수처를 가리지 않고 읽는다 — 우편·이메일만 받는 공고 (2026-12-16)."""

    def test_lh_postal_only(self):
        self.assertEqual(
            lh.apply_method(LH_1213_APPLY),
            "우편 접수 — 서울시 양천구 목동로1길 24 사회복지법인 프리웰",
        )

    def test_sh_email_only(self):
        self.assertEqual(sh.apply_method(SH_314905_APPLY), "이메일 접수 — baekamfd@naver.com")

    def test_sh_default_when_no_evidence(self):
        self.assertEqual(sh.apply_method("신청은 SH 인터넷청약시스템에서"), sh.DEFAULT_APPLY_METHOD)
        self.assertEqual(sh.apply_method(SH_314905_APPLY, default=""), "이메일 접수 — baekamfd@naver.com")
        self.assertEqual(sh.apply_method("아무 내용", default=""), "")

    def test_sh_on_site_only(self):
        self.assertEqual(sh.apply_method("현장 접수 : 1층 관리사무소"), "현장 접수")

    def test_lh_online_default_is_kept(self):
        self.assertEqual(lh.apply_method("접수는 인터넷(https://apply.lh.or.kr)또는 모바일(App명"), lh.DEFAULT_APPLY_METHOD)

    def test_document_postal_submission_is_not_an_apply_method(self):
        """'우편 제출'(서류 제출)는 접수 방법이 아니다 — 온라인 접수 기본값을 그대로 둔다."""
        self.assertEqual(lh.apply_method("제출서류는 등기우편으로 제출", default=""), "")
        self.assertEqual(lh.apply_method("우편으로 신청", default=""), "우편 접수")


class RegionTest(unittest.TestCase):
    """지역 칸이 '전국'이어도 제목·소재지에 시군구가 있으면 그 지역으로 (2026-12-16)."""

    def _region(self, title: str, region_raw: str = "전국", supply: dict[str, str] | None = None):
        entry = ListEntry(source_id="1", title=title, region_raw=region_raw)
        return lh._region(entry, Detail(supply=supply or {}))

    def test_title_place_is_read(self):
        self.assertEqual(
            self._region("장애인 자립특화형 주택 여기가 입주자 모집공고(경기도 김포시)"),
            ("경기", "김포시"),
        )

    def test_supply_address_is_read(self):
        self.assertEqual(
            self._region("자립특화형 주택 여기가 입주자 모집공고", supply={"소재지": "경기도 김포시 고촌읍 신곡로 24"}),
            ("경기", "김포시"),
        )

    def test_national_stays_national_without_place(self):
        self.assertEqual(self._region("전국 청년 매입임대주택 예비입주자 모집"), ("전국", ""))
        self.assertEqual(self._region("서울 거주자 우선 공급"), ("전국", ""))

    def test_bracket_prefix_still_wins(self):
        self.assertEqual(self._region("[경기남부지역본부] 행복주택 입주자 모집"), ("경기", ""))


class EndToEndTest(unittest.TestCase):
    """수집 경로 전체(첨부 반영)에서도 같은 값이 나온다 — 화면·API 가 보는 값."""

    def test_sh_314905(self):
        entry = ListEntry(
            source_id="314905",
            title="[청년형] 특화형 매입임대주택 입주자 모집 공고(운영기관 : 백암복지재단)",
            region_raw="서울특별시",
            url="https://www.i-sh.co.kr/",
        )
        program = sh.ShSource().to_program(entry, Detail(title=entry.title, posted_at="2026-12-15"))
        program.attachment_text = "\n".join([SH_314905_SCHEDULE, SH_314905_TABLE, SH_314905_MARKET, SH_314905_APPLY])
        pipeline._refresh_money(program)
        pipeline._refresh_period(program)
        self.assertEqual((program.deposit_min, program.deposit_max), (3_000_000, 3_000_000))
        self.assertEqual((program.rent_min, program.rent_max), (308_000, 562_000))
        self.assertIn("보증금 300만원", program.amount)
        self.assertEqual((program.apply_start, program.apply_end), ("2026-12-15", "2027-01-03"))
        self.assertEqual(program.apply_method, "이메일 접수 — baekamfd@naver.com")

    def test_lh_1213(self):
        entry = ListEntry(
            source_id="2015122300021213",
            title="장애인 자립특화형 주택 여기가 입주자 모집공고(경기도 김포시)",
            region_raw="전국",
            url="https://apply.lh.or.kr/",
        )
        program = lh.LhSource().to_program(entry, Detail(title=entry.title, posted_at="2026-12-15"))
        program.attachment_text = "\n".join([LH_1213_TABLE, LH_1213_DEPOSIT_HOLD, LH_1213_APPLY])
        pipeline._refresh_money(program)
        pipeline._refresh_period(program)
        self.assertEqual((program.deposit_min, program.deposit_max), (7_930_000, 7_930_000))
        self.assertIn("보증금 793만원", program.amount)
        self.assertEqual((program.region, program.district), ("경기", "김포시"))
        self.assertTrue(program.apply_method.startswith("우편 접수"))


if __name__ == "__main__":
    unittest.main()
