"""1차 가공 — 공급 유형·지역·날짜·금액 규칙."""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize


class ClassifyTest(unittest.TestCase):
    def test_each_type(self):
        cases = {
            "서울가좌,휘경 행복주택 예비입주자 모집공고(2026.11.30)": "행복주택",
            "안양냉천 경기행복주택 입주자 모집 공고": "행복주택",
            "다산메트로3단지 국민임대주택 예비입주자 모집공고": "국민임대",
            "나주용산1 영구임대주택 예비입주자 모집": "영구임대",
            "2026년 제2차 보증금지원형 장기안심주택 입주자 모집공고": "장기전세·안심주택",
            "2026-2차 신내의료안심주택 잔여세대 입주자 모집공고": "장기전세·안심주택",
            "청년 매입임대주택 우선공급 입주자 모집공고": "매입·전세임대",
            "2026년 전세임대 입주자 모집 공고": "매입·전세임대",
            "신혼희망타운 입주자 모집 공고": "신혼희망타운",
        }
        for title, expected in cases.items():
            self.assertEqual(normalize.classify(title), expected, title)

    def test_공사_분류_이름을_6종으로_맞춘다(self):
        # 2026-12-04 라이브: 탭에 없는 분류로 들어가 유형 필터·통계에서 빠진 6건
        cases = {
            "매입임대": "매입·전세임대",
            "전세임대": "매입·전세임대",
            "공공임대": "국민임대",
            "통합공공임대": "국민임대",
        }
        for raw, expected in cases.items():
            self.assertEqual(normalize.canonical_category(raw), expected, raw)
        self.assertEqual(normalize.canonical_category("행복주택"), "행복주택")
        self.assertEqual(normalize.canonical_category("가정어린이집"), "")
        # 단서가 없으면 공사가 준 분류를 6종으로 맞춰 쓴다
        self.assertEqual(
            normalize.classify("충북혁신클러스터 통합공공임대(일자리연계형 지원주택)", default="통합공공임대"),
            "국민임대",
        )
        self.assertEqual(normalize.classify("○○단지 임대주택", default="매입임대"), "매입·전세임대")

    def test_title_wins_over_body(self):
        body = "국민임대주택 소득·자산 기준 안내"
        self.assertEqual(normalize.classify("행복주택 예비입주자 모집", body), "행복주택")

    def test_default(self):
        self.assertEqual(normalize.classify("안내"), "행복주택")
        self.assertEqual(normalize.classify("안내", default="국민임대"), "국민임대")


class RegionTest(unittest.TestCase):
    def test_sido_names(self):
        self.assertEqual(normalize.normalize_region("서울특별시"), ("서울", ""))
        self.assertEqual(normalize.normalize_region("경기도"), ("경기", ""))
        self.assertEqual(normalize.normalize_region("전남광주통합특별시"), ("광주", ""))

    def test_city_to_sido(self):
        self.assertEqual(normalize.normalize_region("안양시"), ("경기", "안양시"))
        self.assertEqual(normalize.normalize_region("남양주시"), ("경기", "남양주시"))
        self.assertEqual(normalize.normalize_region("중랑구"), ("서울", "중랑구"))

    def test_region_with_district(self):
        sido, district = normalize.normalize_region("서울특별시 중랑구")
        self.assertEqual(sido, "서울")
        self.assertEqual(district, "중랑구")

    def test_unknown(self):
        self.assertEqual(normalize.normalize_region(""), ("전국", ""))
        self.assertEqual(normalize.normalize_region("어딘가"), ("전국", "어딘가"))

    def test_tonghap_city_uses_district(self):
        """`전남광주통합특별시 영암군` 이 광주로 나가던 문제 (2026-12-10 영암남풍)."""
        self.assertEqual(normalize.normalize_region("전남광주통합특별시 영암군"), ("전남", "영암군"))
        self.assertEqual(normalize.normalize_region("전남광주통합특별시 담양군"), ("전남", "담양군"))
        self.assertEqual(normalize.normalize_region("전남광주통합특별시 목포시"), ("전남", "목포시"))
        # 진짜 광주 주소는 그대로 광주
        self.assertEqual(normalize.normalize_region("전남광주통합특별시 광산구"), ("광주", "광산구"))
        self.assertEqual(normalize.normalize_region("전남광주통합특별시 북구"), ("광주", "북구"))
        self.assertEqual(normalize.normalize_region("광주광역시 광산구"), ("광주", "광산구"))


class DateTest(unittest.TestCase):
    def test_ymd(self):
        self.assertEqual(normalize.ymd("2026.11.30"), "2026-11-30")
        self.assertEqual(normalize.ymd("2026-1-5"), "2026-01-05")
        self.assertEqual(normalize.ymd("2026년 3월 5일"), "2026-03-05")
        self.assertIsNone(normalize.ymd("없음"))

    def test_period(self):
        start, end = normalize.parse_period("접수기간 : 2026.12.07 10:00 ~ 2026.12.09 17:00")
        self.assertEqual((start, end), ("2026-12-07", "2026-12-09"))

    def test_period_same_year(self):
        start, end = normalize.parse_period("인터넷 접수: 2026. 12. 15.(화) 10:00 ~ 12. 17.(목) 17:00")
        self.assertEqual((start, end), ("2026-12-15", "2026-12-17"))

    def test_서류접수기간은_신청기간이_아니다(self):
        # 매입임대 공고: 접수기간이 비고 서류접수기간만 적혀 있다 (2026-12-04 lh-2015122300021072)
        text = "공급일정 접수기간 : 서류제출대상자 발표일 : 2026.12.04 서류접수기간 : 2026.12.04 ~ 2026.12.09"
        self.assertEqual(normalize.parse_period(text), (None, None))

    def test_deadline(self):
        self.assertEqual(normalize.parse_deadline("2026.12.09.(수) 까지"), "2026-12-09")

    def test_status(self):
        import datetime as dt

        today = dt.date(2026, 11, 30)
        self.assertEqual(normalize.recruit_status("2026-12-07", "2026-12-09", today), "soon")
        self.assertEqual(normalize.recruit_status("2026-11-01", "2027-01-30", today), "open")
        self.assertEqual(normalize.recruit_status("2026-11-01", "2026-11-20", today), "closed")


class MoneyTest(unittest.TestCase):
    def test_won(self):
        self.assertEqual(normalize.won("39,900,000원"), 39_900_000)
        self.assertEqual(normalize.won("3억 9,900만원"), 399_000_000)
        self.assertEqual(normalize.won("15만원"), 150_000)
        self.assertIsNone(normalize.won("없음"))

    def test_money_values_and_range(self):
        text = (
            "임대보증금 39,900,000원 / 월임대료 150,000원\n"
            "임대보증금 45,000,000원 / 월임대료 120,000원"
        )
        deposits = normalize.money_values(text, labels=("임대보증금",), lo=100_000, hi=900_000_000)
        self.assertEqual(normalize.money_range(deposits), (39_900_000, 45_000_000))
        rents = normalize.money_values(text, labels=("월임대료",), lo=10_000, hi=3_000_000)
        self.assertEqual(normalize.money_range(rents), (120_000, 150_000))

    def test_ignores_out_of_range(self):
        values = normalize.money_values("보증금 1,200,000,000원", labels=("보증금",), lo=100_000, hi=900_000_000)
        self.assertEqual(values, [])


class ScriptNoiseTest(unittest.TestCase):
    """원문 JS/HTML 조각이 본문·요약으로 새지 않는지 (2026-12-01 실사례)."""

    def test_script_block_is_not_text(self):
        # LH 상세: <li>입주예정월 : </li> 바로 뒤에 지도보기 스크립트가 붙는다
        html = (
            "<li>입주예정월 : </li>"
            '<script>function goGis0(){ var pop_title = "지도보기"; }</script>'
            "<p>이천갈산3 국민임대주택 추가 모집</p>"
        )
        text = normalize.html_to_text(html)
        self.assertNotIn("function", text)
        self.assertNotIn("goGis0", text)
        self.assertNotIn("pop_title", text)
        self.assertIn("이천갈산3", text)

    def test_style_comment_noscript_removed(self):
        html = (
            "<style>.map{color:red}</style>"
            "<!-- function hidden(){} -->"
            "<noscript>function noJs(){}</noscript>"
            "<p>본문입니다</p>"
        )
        text = normalize.html_to_text(html)
        self.assertEqual(text, "본문입니다")

    def test_looks_like_script(self):
        for value in (
            "입주예정 : function goGis0(){",
            'var pop_title = "지도보기";',
            "document.getElementById('map')",
            "javascript:goGis0()",
        ):
            self.assertTrue(normalize.looks_like_script(value), value)
        for value in (
            "입주자 모집 공고",
            "보증금 3,900만원 · 월 15만원",
            "월임대료의 임대보증금으로 전환시 이율 7%",
            "",
        ):
            self.assertFalse(normalize.looks_like_script(value), value)


class NonResidentialTest(unittest.TestCase):
    """상가·개찰·채용 공고는 거르고, 정상 주거 공고는 하나도 거르지 않는다."""

    # 실제 home_programs 에 섞여 들어온 두 건
    def test_known_bad_rows(self):
        self.assertTrue(normalize.is_non_residential("마곡엠밸리 17단지 내 상가(1차수) 분양 개찰결과 및 계약체결 안내"))
        self.assertTrue(normalize.is_non_residential("2027년 관악동작주거안심종합센터 희망돌보미 면접심사 공고"))

    def test_other_non_housing(self):
        for title in (
            "○○단지 내 상가 임대 입찰 공고",
            "2026년 점포 분양 낙찰 결과 안내",
            "LH 기간제 근로자 채용 공고",
            "단지 관리사무소 직원모집 공고",
            "공공임대주택 청소 용역 입찰 공고",
            # 단지 안 복리시설 운영자를 뽑는 공고 — 입주자 모집이 아니다 (2026-12-04 발견)
            "충북혁신도시 센텀클래스(B3-1BL) 10년공공임대리츠 가정어린이집 운영예정자 모집 공고",
            "○○ 행복주택 주민공동시설 운영예정자 모집 공고",
        ):
            self.assertTrue(normalize.is_non_residential(title), title)

    def test_housing_notices_kept(self):
        # 실제 수집분·게시판에서 확인한 제목들 — 오탐이 나면 안 된다
        for title in (
            "서울가좌,휘경 행복주택 예비입주자 모집공고(2026.11.30)",
            "수원시지역 호매실21단지, 고등2단지 행복주택 입주자격완화[선계약 후검증] 입주자 모집(2026.11.23)",
            "[정정공고][경기북부] 2026년 3차 신혼·신생아 매입임대Ⅰ예비입주자 모집 공고",
            "2026-2차 신내의료안심주택 잔여세대 입주자 모집공고(26. 11. 30.)",
            "안양냉천 경기행복주택 입주자 모집 공고",
            "[토지임대부 사회주택] 옥류서원 입주자 모집 공고문",
            "충북지역본부[음성군] 든든전세주택 입주자 모집공고(분양전환형)",
            "학익 SK VIEW(학익 1구역 주택재개발정비사업) 국민임대주택 입주자 모집 공고(당해 사업지구 철거민)",
            "○○ 상가주택 매입임대주택 예비입주자 모집",
            "상가주택 10호 다가구 매입임대 입주자 모집",
            "2025년 재개발임대주택 예비7차 당첨자 발표(2025.10.24.공고)",
            # "모집"이 없는 정상 공고 — 목록 필터가 이 제목을 거르면 안 된다
            "충북혁신클러스터 통합공공임대(일자리연계형 지원주택)",
        ):
            self.assertFalse(normalize.is_non_residential(title), title)

    def test_body_only_signal(self):
        # 제목이 "공고" 뿐이어도 본문에 개찰·채용이 있으면 비주거
        self.assertTrue(normalize.is_non_residential("2026년 하반기 공고", "상가 분양 개찰결과를 안내합니다"))
        self.assertFalse(normalize.is_non_residential("2026년 하반기 공고", "입주자 모집 일정을 안내합니다"))


class MoneyTableUnitTests(unittest.TestCase):
    """임대조건 표의 단위 — 영구임대처럼 보증금이 몇백만원인 표도 읽는다 (2026-12-05)."""

    # 속초청초1 영구임대 공고문(2026-12-05 확인)의 표 모양 그대로
    WON_TABLE = (
        "■ 임대조건\n"
        "공급형별(㎡) | 가군 (생계·의료급여수급자 등) |  |  |  | 나군 (일반 등)\n"
        " | 임대보증금(원) |  |  | 월 임대료(원) | 임대보증금(원) |  |  | 월 임대료(원)\n"
        " | 계 | 계약금(계약 시) | 잔금(입주 시) |  | 계 | 계약금(계약 시) | 잔금(입주 시)\n"
        "39.16 | 2,520,000 | 126,000 | 2,394,000 | 50,160 | 3,522,000 | 176,100 | 3,345,900 | 78,340\n"
        "44.49 | 2,993,000 | 149,650 | 2,843,350 | 59,860 | 4,183,000 | 209,150 | 3,973,850 | 93,050\n"
    )

    # 매입임대 공고문은 보증금을 천원 단위로 적는다: 85,680천원 = 85,680,000원
    CHEON_TABLE = (
        "임대보증금(천원) | 계 | 계약금 | 잔금 | 월임대료(원)\n"
        "85,680 | 8,568 | 77,112 | 246,000\n"
    )

    def test_won_header_reads_small_deposit(self):
        deposit, rent = normalize.money_table(self.WON_TABLE)
        self.assertEqual(deposit, (2_520_000, 4_183_000))
        self.assertEqual(rent, (50_160, 93_050))

    def test_cheon_header_unchanged(self):
        deposit, rent = normalize.money_table(self.CHEON_TABLE)
        self.assertEqual(deposit, (85_680_000, 85_680_000))
        self.assertEqual(rent, (246_000, 246_000))

    def test_won_marker_does_not_break_thousand_table(self):
        """머리글이 (원)인데 표는 천원으로 적힌 공고 — 예전 크기 규칙으로 되돌아가 읽는다."""
        text = "임대보증금(원)\n85,680 | 8,568 | 77,112 | 246,000\n"
        deposit, rent = normalize.money_table(text)
        self.assertEqual(deposit, (85_680_000, 85_680_000))

    def test_no_marker_uses_magnitude(self):
        text = "39.16 | 2,520,000 | 126,000 | 2,394,000 | 50,160\n"
        # 단위 표기가 없으면 크기 규칙(5백만원 이상 = 원)을 따른다 — 작은 값은 천원으로 읽히지 않는다
        self.assertEqual(normalize.money_table(text), ((None, None), (None, None)))


class AmendmentTests(unittest.TestCase):
    """정정·재공고 표시 — 제목 정리와 같은 공고 묶기 (2026-12-05)."""

    def test_double_mark_collapses_to_one(self):
        # 라이브에 실제로 나간 제목: (정정공고)(정정공고)대전광역시 유성구 국민임대 …
        self.assertEqual(
            normalize.normalized_title("(정정공고)(정정공고)대전광역시 유성구 국민임대 예비입주자모집공고(2026.11.16)"),
            "(정정공고)대전광역시 유성구 국민임대 예비입주자모집공고(2026.11.16)",
        )
        self.assertEqual(
            normalize.normalized_title("[정정공고][정정공고] 수원시지역 호매실21단지"),
            "[정정공고]수원시지역 호매실21단지",
        )

    def test_single_mark_and_plain_title_unchanged(self):
        self.assertEqual(normalize.normalized_title("[정정공고]대전 유성타워"), "[정정공고]대전 유성타워")
        self.assertEqual(normalize.normalized_title("안양냉천 경기행복주택 입주자 모집 공고"), "안양냉천 경기행복주택 입주자 모집 공고")

    def test_group_key_ignores_mark_in_name_and_complex(self):
        base = normalize.amendment_key("대전 유성타워 국민임대", "대전", "", "대전 유성타워 국민임대")
        amend = normalize.amendment_key("[정정공고]대전 유성타워 국민임대", "대전", "", "[정정공고]대전 유성타워 국민임대")
        self.assertEqual(base, amend)
        other = normalize.amendment_key("대전 유성구 국민임대", "대전", "", "대전 유성구 국민임대")
        self.assertNotEqual(base, other, "이름이 다른 공고는 다른 묶음이어야 한다")

    def test_is_amendment(self):
        self.assertTrue(normalize.is_amendment("[정정공고]수원 호매실21"))
        self.assertTrue(normalize.is_amendment("(정정공고)대전 유성구"))
        self.assertTrue(normalize.is_amendment("2026년 3차 매입임대 재공고"))
        self.assertFalse(normalize.is_amendment("안양냉천 경기행복주택 입주자 모집 공고"))


class DepositOnlyTableTest(unittest.TestCase):
    """월임대료 칸이 없는 임대조건 표 — GH 장기전세 `gh:864` 모양 (2026-12-06)."""

    TEXT = "\n".join(
        [
            "3. 임대조건",
            "단지명 | 주택형 | 임대보증금( 원) |  |  | 비고",
            " |  | 계 | 계약금 | 잔금",
            "남광신우부영7 | 59형 | 187,611,000 | 18,761,000 | 168,850,000 | -",
            "• 본 단지의 임대조건은 임대보증금으로만 구성되며, 임대보증금의 임대료 전환은 불가합니다.",
        ]
    )

    def test_reads_deposit_without_monthly(self):
        deposit, rent = normalize.rent_money(self.TEXT)
        self.assertEqual(deposit, (187_611_000, 187_611_000))
        self.assertEqual(rent, (None, None), "공고문에 월임대료가 없으면 만들지 않는다")

    def test_rejects_when_contract_plus_balance_mismatch(self):
        broken = self.TEXT.replace("168,850,000", "100,000,000")
        deposit, _ = normalize.rent_money(broken)
        self.assertEqual(deposit, (None, None), "계약금+잔금=계 가 안 맞는 줄은 다른 표다")


class ScheduleValueTests(unittest.TestCase):
    """일정 값 정리 (2026-12-08) — 라벨 접두와 자리표시 날짜(9999)를 화면에 내보내지 않는다."""

    def test_strips_label_prefix(self):
        self.assertEqual(
            normalize.schedule_value("당첨자발표일 : 2026.12.05"), "2026.12.05"
        )
        self.assertEqual(
            normalize.schedule_value("계약기간 : 2026.12.08 ~ 2026.12.12"),
            "2026.12.08 ~ 2026.12.12",
        )

    def test_drops_placeholder_dates(self):
        # sh:314511 — "당첨자발표일 : 9999.01.01"이 그대로 화면에 나갔다
        self.assertEqual(normalize.schedule_value("당첨자발표일 : 9999.01.01"), "")
        self.assertEqual(normalize.schedule_value("9999.12.31"), "")
        self.assertEqual(
            normalize.schedule_value("2026.12.01 ~ 9999.12.31"), "2026.12.01"
        )

    def test_drops_value_without_date(self):
        self.assertEqual(normalize.schedule_value("당첨자 발표"), "")
        self.assertEqual(normalize.schedule_value(""), "")

    def test_keeps_yearless_date(self):
        self.assertEqual(normalize.schedule_value("12.05 ~ 12.09"), "12.05 ~ 12.09")

    def test_plausible_year_range(self):
        self.assertTrue(normalize.plausible_year(2026))
        self.assertFalse(normalize.plausible_year(1999))
        self.assertFalse(normalize.plausible_year(9999))


class ScheduleCellTests(unittest.TestCase):
    """공급일정 표 한 칸 (2026-12-12 — lh:…1156 의 접수 기간이 서류제출대상자 발표일로 나갔다)."""

    def test_empty_cell_does_not_take_next_label(self):
        text = "공급일정\n접수기간 :\n서류제출대상자 발표일 : 2026.12.18\n서류접수기간 : 2026.12.21 ~ 2026.12.23"
        self.assertEqual(normalize.schedule_cell(text, "접수기간", blocked_before=("서류",)), "")
        self.assertEqual(normalize.schedule_cell(text, "서류제출대상자 발표일"), "2026.12.18")

    def test_blocked_prefix_is_skipped(self):
        text = "서류접수기간 : 2026.12.04 ~ 2026.12.09"
        self.assertEqual(normalize.schedule_cell(text, "접수기간", blocked_before=("서류",)), "")
        self.assertEqual(normalize.schedule_cell(text, "서류접수기간"), "2026.12.04 ~ 2026.12.09")

    def test_same_line_value(self):
        self.assertEqual(
            normalize.schedule_cell("공급일정\n접수기간 : 2026.12.14 ~ 2026.12.16\n당첨자발표일 : 2027.04.14", "접수기간"),
            "2026.12.14 ~ 2026.12.16",
        )

    def test_date_on_next_line(self):
        self.assertEqual(
            normalize.schedule_cell("공급일정\n접수기간 :\n2026.12.14 ~ 2026.12.16\n당첨자발표일 : 2027.04.14", "접수기간"),
            "2026.12.14 ~ 2026.12.16",
        )


class RecruitPeriodTableTests(unittest.TestCase):
    """공고문 모집일정 표에서 접수 구간 (2026-12-12 — 연도 없는 표라 parse_period 가 못 읽었다)."""

    # lh:…1156 공고문(HWPX) 1. 공급개요 표 그대로
    STRIP = (
        "입주자 모집 공고 | ⇨ | 신청접수 (PC,모바일) | ⇨ | 서류심사 대상자 발표 | ⇨ | 서류제출 (온라인) | ⇨ | 자격검증 "
        "| ⇨ | 예비입주자 순번 발표 | ⇨ | 계약체결 (순번 | ⇨ | 입주\n"
        "12.3.(목) | 12.14(월) ~ 12.16(수) | 12.18(금) | 12.21(월) ~ 12.23(수) | 12.24(목) ~ 4.13(화) | 4.14(수) "
        "| 별도 안내 | 계약일부터 60일 이내"
    )

    def test_two_row_strip(self):
        self.assertEqual(
            normalize.recruit_period_from_table(self.STRIP, reference="2026-12-16"),
            ("2026-12-14", "2026-12-16"),
        )

    def test_single_row(self):
        text = "공급단계 | 일정 | 내용\n청약신청 | 12.14(월) 10:00 ~ 12.16(수) 16:00 | • 인터넷 접수"
        self.assertEqual(
            normalize.recruit_period_from_table(text, reference="2026-12-16"),
            ("2026-12-14", "2026-12-16"),
        )

    def test_year_in_cell(self):
        text = "단지명 | 신청접수 | 비고\n하남풍산3 | 2026.12.15.(화) 10:00 ~16:00 | 1순위"
        self.assertEqual(
            normalize.recruit_period_from_table(text, reference="2026-12-16"),
            ("2026-12-15", "2026-12-15"),
        )

    def test_year_rolls_over(self):
        text = "공급단계 | 일정\n청약신청 | 1.5(월) ~ 1.9(금)"
        self.assertEqual(
            normalize.recruit_period_from_table(text, reference="2026-12-30"),
            ("2027-01-05", "2027-01-09"),
        )

    def test_document_period_is_not_apply(self):
        text = "구분 | 일정\n서류제출 | 12.21(월) ~ 12.23(수)"
        self.assertEqual(normalize.recruit_period_from_table(text, reference="2026-12-16"), (None, None))

    def test_no_table(self):
        self.assertEqual(normalize.recruit_period_from_table("접수기간 : 2026.12.14 ~ 12.16", reference="2026-12-16"), (None, None))

    def test_aligned_period(self):
        # 표에서 다른 일정을 집어 온 접수 기간은 접수 시작·마감으로 고친다 (lh:…1156)
        self.assertEqual(normalize.aligned_period("2026.12.18", "2026-12-14", "2026-12-16"), "2026.12.14 ~ 2026.12.16")
        self.assertEqual(
            normalize.aligned_period("2026. 12. 14.(월) 10:00 ~ 12. 16.(수) 16:00", "2026-12-14", "2026-12-16"),
            "2026. 12. 14.(월) 10:00 ~ 12. 16.(수) 16:00",
            "같은 날이면 공고문 표기를 그대로 둔다",
        )
        self.assertEqual(normalize.aligned_period("2026.12.18", None, "2026-12-16"), "2026.12.18", "한쪽이 없으면 그대로")


class SanitizeTests(unittest.TestCase):
    """\x00·제어문자 제거 (2026-12-08) — DB insert 실패(errors 1)의 원인을 수집 단계에서 없앤다."""

    def test_clean_drops_nul_and_controls(self):
        self.assertEqual(normalize.clean("계약\x00기간\x01 안내"), "계약기간 안내")
        self.assertEqual(normalize.sanitize_text("\ufeff당첨자"), "당첨자")

    def test_strip_tags_drops_nul(self):
        text = normalize.strip_tags("<p>보증금\x00 3,900만원</p><p>다음 줄</p>")
        self.assertNotIn("\x00", text)
        self.assertIn("보증금 3,900만원", text)
        self.assertIn("다음 줄", text, "줄바꿈은 살린다")

    def test_clean_keeps_newlines_out(self):
        # clean 은 한 줄로 눌러 쓰는 자리 — 줄바꿈은 공백이 된다
        self.assertEqual(normalize.clean("가\n나"), "가 나")


class MoneyUnitTests(unittest.TestCase):
    """금액 칸 — 천원짜리 표와 전환·예시 문장 (2026-12-11)."""

    def test_deposit_only_table_with_cheon_unit(self):
        # 하남 장기전세: 머리글이 '임대보증금(천원)' 이라 328,776 은 3억2,877만6,000원이다
        text = "\n".join(
            [
                "단지 | 주택형 | 임대보증금(천원) | 계약금 | 잔금",
                "B1BL | 74형 | 328,776 | 65,755 | 263,021",
                "B1BL | 84형 | 372,448 | 74,489 | 297,959",
            ]
        )
        deposit, rent = normalize.rent_money(text)
        self.assertEqual(deposit, (328_776_000, 372_448_000))
        self.assertIsNone(rent[0])

    def test_conversion_examples_are_not_rent(self):
        # 청년 매입임대: 보증금은 100·200만원, '300만원 추가 납부'와 '15,000원 감소'는 전환 예시다
        text = (
            "임대조건 | 시중 시세의 40% (임대보증금 100만원) | 시중 시세의 50% (임대보증금 200만원)\n"
            "임대보증금-월임대료 전환 | 임대보증금을 10만원 단위로 증액하여 월임대료를 낮출 수 있음\n"
            "(예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소\n"
            "보증금은 100만원(1순위)/200만원(2,3순위)입니다. 월임대료는 주택에 따라 별도 산정됩니다."
        )
        deposit, rent = normalize.rent_money(text)
        self.assertEqual(deposit, (1_000_000, 2_000_000))
        self.assertIsNone(rent[0], "전환 예시의 금액을 월임대료로 쓰지 않는다")


class RoundSuffixKeyTest(unittest.TestCase):
    """제목 끝에 붙은 게시일 병기(`(12.10 공고)`)는 같은 공고를 가르지 않는다 (2026-12-11).

    라이브: `/post/lh-2015122300021172`(12.07 공고)와 `lh-2015122300021191`(12.10 정정공고)가
    `/open`·계산기·사이트맵에 나란히 실렸다. `_label_rounds` 가 붙인 접미사가 묶음 키에 들어가
    정정 승계(supersede_amendments)가 돌지 않았다.
    """

    ORIGINAL = "20261207_부천시 행복주택 예비입주자 모집공고 (12.07 공고)"
    AMENDED = "[정정공고]20261207_부천시 행복주택 예비입주자 모집공고 (12.10 공고)"

    def test_round_suffix_is_not_in_base_name(self):
        self.assertEqual(normalize.amendment_base_name(self.ORIGINAL), "20261207_부천시 행복주택 예비입주자 모집공고")
        self.assertEqual(normalize.amendment_base_name(self.AMENDED), "20261207_부천시 행복주택 예비입주자 모집공고")

    def test_original_and_amendment_share_one_key(self):
        base = normalize.amendment_key(self.ORIGINAL, "경기", "부천시", "부천 행복주택", "lh")
        amend = normalize.amendment_key(self.AMENDED, "경기", "부천시", "부천 행복주택", "lh")
        self.assertEqual(base, amend)

    def test_other_parentheses_are_kept(self):
        # 공고 이름 자체의 괄호(공고일·차수)는 건드리지 않는다 — 접미사는 '공고'로 끝나는 MM.DD 모양뿐
        self.assertEqual(
            normalize.amendment_base_name("대전광역시 유성구 국민임대 예비입주자모집공고(2026.11.16)"),
            "대전광역시 유성구 국민임대 예비입주자모집공고(2026.11.16)",
        )
        self.assertEqual(normalize.amendment_base_name("2026년 3차 매입임대 (12.05 공고)"), "2026년 3차 매입임대")
        # 이름 중간의 괄호는 접미사가 아니다
        self.assertEqual(normalize.amendment_base_name("(12.05 공고) 수원 호매실21"), "(12.05 공고) 수원 호매실21")


class SocialHousingCategoryTest(unittest.TestCase):
    """토지임대부·사회주택은 본문의 '국민임대'에 밀리지 않는다 (2026-12-11 옥류서원)."""

    def test_social_housing_is_not_national_rental(self):
        category = normalize.classify(
            "[토지임대부 사회주택] 옥류서원 입주자 모집 공고문",
            "SH 서울주택도시공사 국민임대 공급 안내 국민임대 신청 자격 국민임대 임대조건",
        )
        self.assertEqual(category, "장기전세·안심주택")

    def test_national_rental_title_still_wins(self):
        self.assertEqual(normalize.classify("대전 유성구 국민임대 예비입주자 모집", ""), "국민임대")


if __name__ == "__main__":
    unittest.main()
