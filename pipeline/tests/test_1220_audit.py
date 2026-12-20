"""2026-12-20 이용자 점검 — 매입임대 월세 전환 예시(100·200만원/15,000원), 일정 원문 대조(1170),
1166 기본/주거급여 표·계약기간 오인, 1228 21A 주택형 표·지원대상 '일반', 지역 '대전 외'.

원문은 라이브 공고의 상세 페이지·첨부 공고문(글자 추출)에서 그대로 잘라 왔다.

* `lh:…1154`·`1186`(청년 매입임대): 공고문은 "임대보증금 100만원(1순위)·200만원(2·3순위), 월임대료는
  시중 시세 40~50% 수준(주택별 별도)" 인데, 전환 예시 문장의 "월임대료 15,000원" 이 월세로 굳어
  카드·상세·JSON-LD·계산기 딥링크(`monthly=15000`)까지 "월 1만원"을 보여 줬다.
* `lh:…1170`(정읍수성1 영구임대): LH 상세 공급일정은 `당첨자발표일 : 2027.04.23` 인데 공고문·해설은
  `2027.4.30.(금)` 이었다 — 상세 표 날짜가 공고문에 없으면 공고문의 같은 라벨 날짜로 맞춘다.
* `lh:…1166`(경기남부 집주인 임대): 표가 `기본 | 주거급여수급자` 두 묶음인데 주거급여 월세(200,000·225,000)를
  기본으로 읽었고, 상세의 `계약기간 2027.01.26~2030.12.31` 은 임대차 계약기간인데 일정으로 들어갔다.
* `lh:…1228`(양산사송 A-8BL 행복주택): 주택형 칸이 `21A`·`29B (주거 약자용)` 이라 표를 통째로 건넜고,
  지원대상에 '일반' 이 붙었다(창 끝에서 `일반조건` 이 잘린 탓).
* `lh:…1186`: LH 목록 지역 칸 `대전광역시 외` → 시군구 '외' 가 상세 '지역: 대전 외' 로 노출됐다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize, units  # noqa: E402
from home_data.sources import base, lh  # noqa: E402

# ── lh:…1154·1186 — 매입임대 전환 예시 (공고문 글자 발췌) ──────────────────────────
LH_1154_RENT = "\n".join(
    [
        "임대조건 | 시중 시세의 40% (임대보증금 100만원) | 시중 시세의 50% (임대보증금 200만원)",
        "임대보증금-월임대료 전환 | • 임대보증금을 10만원 단위로 증액하여 월임대료를 낮출 수 있음",
        "(증액 전환이율) 연 6% - (계산방법) 임대보증금 증액분 × 6% ÷ 12개월 = 월임대료 감소분 "
        "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소",
        "ㅇ 임대조건은 시중 전세시세의 40% 수준(2,3순위는 50% 수준)으로, 보증금은 100만원(1순위)/200만원(2,3순위)입니다. "
        "월임대료는 주택에 따라 별도 산정됩니다.",
    ]
)


class TransitionExample1154Test(unittest.TestCase):
    def test_rent_money_drops_15000_example(self):
        deposit, rent = normalize.rent_money(LH_1154_RENT)
        self.assertEqual(deposit, (1_000_000, 2_000_000))
        self.assertEqual(rent, (None, None), "전환 예시의 15,000원을 월임대료로 쓰지 않는다")

    def test_pair_itself_is_example(self):
        self.assertTrue(normalize.is_transition_example_rent((1_000_000, 2_000_000), (15_000, 15_000)))
        self.assertTrue(normalize.is_transition_example_rent((2_000_000, 2_000_000), (15_000, 15_000)))
        # 100만~200만원 / 월 1만원 은 실제 임대조건으로 본다(기존 test_1215 와 같은 기준)
        self.assertFalse(normalize.is_transition_example_rent((1_000_000, 2_000_000), (10_000, 10_000)))
        # 다른 월세면 예시가 아니다
        self.assertFalse(normalize.is_transition_example_rent((1_000_000, 2_000_000), (150_000, 150_000)))

    def test_label_path_also_drops_example(self):
        text = "임대보증금 100만원\n임대보증금 200만원\n월임대료 15,000원"
        self.assertEqual(normalize.rent_money(text), ((None, None), (None, None)))

    def test_amount_text(self):
        self.assertTrue(normalize.is_transition_example_amount("보증금 100만원~200만원 · 월 1만 5,000원"))
        self.assertFalse(normalize.is_transition_example_amount("보증금 100만원~200만원 · 월 1만원"))
        self.assertFalse(normalize.is_transition_example_amount("보증금 100만원~200만원 · 월 15만원"))


# ── lh:…1170 — 상세 당첨자발표 04.23 vs 공고문 04.30 ─────────────────────────────
LH_1170_NOTICE = "\n".join(
    [
        "신청기간 | 신청장소 | 예비입주자 발표 | 계약안내",
        "‘27.01.11(월)~27.01.22(금) 09:00~17:00 | 정읍시 내 거주지 관할 읍·면·동 행정복지센터 | "
        "‘27.04.30(금) 14:00 이후 * 자격검증 일정에 따라 발표일 변동 가능 | 개별안내",
        "7. 예비입주자 발표 및 계약안내",
        "■ 예비입주자 발표",
        "• 발표일 : 2027.04.30.(금) 14:00 이후",
    ]
)


class Schedule1170Test(unittest.TestCase):
    def test_detail_date_not_in_notice_is_replaced(self):
        schedule = {"접수": "2027.01.11 ~ 2027.01.22", "당첨자발표": "2027.04.23"}
        fixed = normalize.reconcile_schedule_with_notice(LH_1170_NOTICE, schedule)
        self.assertEqual(fixed["당첨자발표"], "2027.04.30")
        self.assertEqual(fixed["접수"], "2027.01.11 ~ 2027.01.22")

    def test_notice_date_already_present_is_kept(self):
        schedule = {"당첨자발표": "2027.04.30"}
        fixed = normalize.reconcile_schedule_with_notice(LH_1170_NOTICE, schedule)
        self.assertIs(fixed, schedule)


# ── lh:…1166 — 빈 접수기간·임대차 계약기간 오인 ───────────────────────────────────
LH_1166_DETAIL = "\n".join(
    [
        "공급일정",
        "접수기간 :",
        "서류제출대상자 발표일 : 2026.12.24",
        "당첨자발표일 : 2027.01.26",
        "계약기간 : 2027.01.26 ~ 2030.12.31",
        "임대기간",
        "2년 (무주택 등 자격 유지 시 재계약 가능. 단, '집주인-LH'간 계약기간 종료시점까지)",
    ]
)
LH_NORMAL_DETAIL = "\n".join(
    [
        "공급일정",
        "접수기간 : 2026.12.28 ~ 2026.12.30",
        "당첨자발표일 : 2027.01.21",
        "계약기간 : 2027.02.10 ~ 2027.02.12",
    ]
)


class Schedule1166Test(unittest.TestCase):
    def test_empty_apply_period_does_not_take_next_label(self):
        out = lh._schedule(LH_1166_DETAIL)
        self.assertNotIn("접수", out)
        self.assertEqual(out.get("서류제출대상자발표"), "2026.12.24")
        self.assertEqual(out.get("당첨자발표"), "2027.01.26")

    def test_lease_term_contract_is_not_schedule(self):
        out = lh._schedule(LH_1166_DETAIL)
        self.assertNotIn("계약", out, "임대차 계약기간(2030년까지)을 모집 일정 계약으로 쓰지 않는다")

    def test_short_contract_period_is_kept(self):
        out = lh._schedule(LH_NORMAL_DETAIL)
        self.assertEqual(out.get("계약"), "2027.02.10 ~ 2027.02.12")


# ── lh:…1166 — 기본 | 주거급여수급자 두 묶음 표 ───────────────────────────────────
LH_1166_TABLE = "\n".join(
    [
        "3. 임대주택 및 임대조건",
        "지자체 | 주소 | 대상주택 | 임대조건",
        "주택 유형 | 호수 | 전용면적 (㎡) | 방 | 기본 | 주거급여수급자",
        "임대보증금 | 월임대료 | 임대보증금 | 월임대료",
        "경기 수원시 | 장안구 조원로 122-1 | 2형 | 202 | 22.17 | 1 | 4,250,000 | 340,000 | 2,500,000 | 200,000",
        "203 | 23.88 | 1 | 4,250,000 | 340,000 | 2,500,000 | 200,000",
        "302 | 36.11 | 2 | 17,000,000 | 382,500 | 10,000,000 | 225,000",
        "203 | 18.09 | 1 | 2,380,000 | 340,000 | 1,400,000 | 200,000",
        "• 위 임대조건은 입주자모집공고일 현재 기준입니다.",
    ]
)


class DualIncomeTable1166Test(unittest.TestCase):
    def test_units_use_basic_column_not_housing_benefit(self):
        rows = units.parse_units(LH_1166_TABLE)
        by_area = {row["area"]: row for row in rows}
        self.assertEqual(by_area["23.88㎡"]["deposit"], "4,250,000원")
        self.assertEqual(by_area["23.88㎡"]["monthly"], "340,000원")
        self.assertEqual(by_area["36.11㎡"]["monthly"], "382,500원")
        self.assertEqual(by_area["18.09㎡"]["monthly"], "340,000원")

    def test_rent_money_uses_basic_column(self):
        deposit, rent = normalize.rent_money(LH_1166_TABLE)
        self.assertEqual(deposit, (2_380_000, 17_000_000))
        self.assertEqual(rent, (340_000, 382_500))


# ── lh:…1228 — 21A·29B 형 주택형 표 ─────────────────────────────────────────────
LH_1228_TABLE = "\n".join(
    [
        "| 2-2. 임대조건",
        "공급 형별 | 공급 대상 | 임대조건 | 전환가능 보증금 한도액(원) | 최대전환시 임대조건",
        "임대보증금(원) | 월 임대료 (원)",
        "계 | 계약금 (5%) | 잔금 (95%) | 임대 보증금 (원) | 월 임대료 (원)",
        "21A | 대학생 | 18,700,000 | 935,000 | 17,765,000 | 77,910 | (+) | 3,000,000 | 21,700,000 | 62,910",
        "(-) | 15,000,000 | 3,700,000 | 121,660",
        "청년 | 19,800,000 | 990,000 | 18,810,000 | 82,500 | (+) | 4,000,000 | 23,800,000 | 62,500",
        "(-) | 16,000,000 | 3,800,000 | 129,160",
        "주거급여 수급자 | 16,500,000 | 825,000 | 15,675,000 | 68,750 | (+) | 1,000,000 | 17,500,000 | 63,750",
        "29A | 대학생 | 25,500,000 | 1,275,000 | 24,225,000 | 106,250 | (+) | 9,000,000 | 34,500,000 | 61,250",
        "청년 | 27,000,000 | 1,350,000 | 25,650,000 | 112,500 | (+) | 10,000,000 | 37,000,000 | 62,500",
        "신혼부부· 한부모가족 | 30,000,000 | 1,500,000 | 28,500,000 | 125,000 | (+) | 13,000,000 | 43,000,000 | 60,000",
        "29B (주거 약자용) | 고령자 | 28,500,000 | 1,425,000 | 27,075,000 | 118,750 | (+) | 11,000,000 | 39,500,000 | 63,750",
        "주거급여 수급자 | 22,500,000 | 1,125,000 | 21,375,000 | 93,750 | (+) | 6,000,000 | 28,500,000 | 63,750",
        "44A | 신혼부부· 한부모가족 | 42,400,000 | 2,120,000 | 40,280,000 | 176,660 | (+) | 21,000,000 | 63,400,000 | 71,660",
        "• 위 임대조건의 임대보증금 및 월임대료는 입주자모집공고일 현재 기준이며",
    ]
)


class LetterTypeTable1228Test(unittest.TestCase):
    def test_units_read_letter_type_and_class_rows(self):
        rows = units.parse_units(LH_1228_TABLE)
        self.assertEqual(len(rows), 9)
        first = rows[0]
        self.assertEqual(first["area"], "21A")
        self.assertEqual(first["group"], "대학생")
        self.assertEqual(first["deposit"], "18,700,000원")
        self.assertEqual(first["monthly"], "77,910원")
        self.assertEqual(rows[1]["group"], "청년")
        self.assertEqual(rows[1]["monthly"], "82,500원")
        self.assertEqual(rows[2]["group"], "주거급여 수급자")
        self.assertEqual(rows[2]["monthly"], "68,750원")
        self.assertEqual(rows[3]["area"], "29A")
        self.assertEqual(rows[5]["group"], "신혼부부· 한부모가족")
        self.assertEqual(rows[6]["area"], "29B")
        self.assertEqual(rows[6]["group"], "고령자")
        self.assertEqual(rows[-1]["area"], "44A")
        self.assertEqual(rows[-1]["monthly"], "176,660원")
        monthly = [int(row["monthly"].replace(",", "").replace("원", "")) for row in rows]
        self.assertEqual(min(monthly), 68_750)
        self.assertEqual(max(monthly), 176_660)


class TargetWindowBoundaryTest(unittest.TestCase):
    def test_general_condition_cut_at_window_is_not_a_class(self):
        # '일반조건' 이 창 끝(900자)에서 '일반' 으로만 잘리던 lh:…1228
        body = "입주대상자" + "가" * 893 + "일반조건 5년 이내 대학생"
        out = base.target_labels(body, labels=("대학생", "일반", "무주택세대구성원"))
        self.assertIn("대학생", out)
        self.assertNotIn("일반", [part.strip() for part in out.split(",")])


class RegionVagueDistrictTest(unittest.TestCase):
    def test_daejeon_outer_is_not_district(self):
        self.assertEqual(normalize.normalize_region("대전광역시 외"), ("대전", ""))
        self.assertEqual(normalize.normalize_region("경기도 안양시"), ("경기", "안양시"))


if __name__ == "__main__":
    unittest.main()
