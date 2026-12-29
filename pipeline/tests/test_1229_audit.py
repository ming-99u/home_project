"""2026-12-29 점검 — 공공임대모아 파이프라인 회귀.

* lh:2015122300021241 (강원인제 통합공공임대) —
  ① `lh.apply_method` 가 "장애인 및 65세 이상 고령자 등 온라인 접수가 어려우신 분에 한하여 현장접수"
     제한 문구와 `현장 신청접수 장소`를 보고 `현장 접수 — …` 로 덮어썼다. 인터넷(LH청약플러스)이 기본이고
     현장 접수는 제한 대상만이라는 한 줄로 바꾼다.
  ② 공고문의 축약 끝 날짜 `‘27.01.18.~22.`·`’27.02.10.(수) 10:00 ~ 12.(금)`·`‘27.06.15.~17.` 를
     `notice_dates` 가 못 읽어, `reconcile_schedule_with_notice` 가 정확한 상세 일정을 흐름표의
     `계약체결 ‘27.01.18.~22.` 쪽으로 바꿨다. 축약 끝 날짜를 읽고, `계약` 은 `계약기간` 라벨을 먼저 본다.
* lh:2015122300021242 (군포시 영구임대) — 단지가 둘(산본매화1·산본가야2)인데 `units.parse_units` 가
  (면적, 군)으로만 중복을 지워 뒤 단지 4행이 버려지고 세대수가 31㎡ 행에만 붙었다. 단지명 차원과
  공급계획 표의 단지명 칸을 읽어 8행·단지별 세대수를 만든다.
* 교정 SQL: pipeline/tools/fix_1229_home_lh_1241_1242.sql (실행하지 않고 파일만 둔다).

fixture 는 2026-12-29 아침 수집본의 실제 첨부 글자에서 옮겼다 — `lh1241_notice.txt` 는 흐름표·공급일정·
신청방법·계약기간 줄, `lh1242_units.txt` 는 `2. 주택형별 공급계획 및 임대조건` 표 부분.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize, units  # noqa: E402
from home_data.sources import lh  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"
FIX_SQL = ROOT / "tools" / "fix_1229_home_lh_1241_1242.sql"

LH_1241_APPLY = (
    "LH청약플러스 온라인 접수(또는 모바일 앱) — 현장 접수는 장애인·65세 이상 고령자 등만 "
    "27.01.18.(월) ~ 01.20.(수) 10시 ~ 16시 북면행정복지센터 2층"
)
LH_1241_SCHEDULE = {
    "접수": "2027.01.18 ~ 2027.01.22",
    "서류제출대상자발표": "2027.02.04",
    "서류제출": "2027.02.12",
    "당첨자발표": "2027.06.04",
    "계약": "2027.06.15 ~ 2027.06.17",
}


def _fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class Lh1241ApplyMethodTest(unittest.TestCase):
    """제한 현장 접수 문구가 인터넷 접수를 덮지 않는다."""

    def test_limited_onsite_keeps_online_primary(self):
        text = _fixture("lh1241_notice.txt")
        method = lh.apply_method(text, default="")
        self.assertEqual(method, LH_1241_APPLY)
        self.assertTrue(method.startswith("LH청약플러스 온라인 접수"))
        self.assertNotIn("현장 접수 —", method)
        # default 를 안 주는 상세 페이지 경로도 같다
        self.assertEqual(lh.apply_method(text), LH_1241_APPLY)

    def test_onsite_only_notice_is_unchanged(self):
        # 현장 접수만 받는 공고(현장접수만)는 그대로 현장 접수
        text = "입주 신청은 현장접수만 가능합니다. 현장 접수 장소 : 군포시 산본동 행정복지센터"
        self.assertEqual(lh.apply_method(text, default=""), "현장 접수 — 군포시 산본동 행정복지센터")

    def test_limited_without_details_returns_plain_online(self):
        # lh:…1185 — 제한 문구만 있고 일정·장소가 없으면 온라인 기본값 그대로
        text = "장애인 등 인터넷 접수가 어려우신 분에 한하여 현장에서 인터넷 접수를 도와드립니다. LH청약플러스"
        self.assertEqual(lh.apply_method(text, default=""), lh.DEFAULT_APPLY_METHOD)


class Lh1241ScheduleTest(unittest.TestCase):
    """축약 끝 날짜 + 계약기간 라벨 우선."""

    def test_notice_dates_reads_abbreviated_range_ends(self):
        known = normalize.notice_dates(_fixture("lh1241_notice.txt"))
        for day in ("2027-01-22", "2027-02-12", "2027-06-17", "2027-01-20"):
            self.assertIn(day, known)

    def test_correct_detail_schedule_is_untouched(self):
        text = _fixture("lh1241_notice.txt")
        schedule = dict(LH_1241_SCHEDULE)
        fixed = normalize.reconcile_schedule_with_notice(text, schedule)
        self.assertIs(fixed, schedule)
        self.assertEqual(schedule["계약"], "2027.06.15 ~ 2027.06.17")

    def test_contract_uses_contract_period_before_flow_table(self):
        text = _fixture("lh1241_notice.txt")
        # 맨 앞 흐름표의 `계약체결 ‘27.01.18.~22.` 가 아니라 계약기간 라벨(6.15.~6.17.)을 읽는다
        self.assertEqual(normalize.notice_schedule_period(text, "계약", anchor="2027-01-18"), "2027.06.15 ~ 2027.06.17")
        self.assertEqual(normalize.notice_schedule_period(text, "서류제출", anchor="2027-02-12"), "2027.02.10 ~ 2027.02.12")

    def test_abbreviated_end_helpers(self):
        self.assertEqual(normalize.notice_dates("‘27.06.15.~17.") , {"2027-06-15", "2027-06-17"})
        self.assertEqual(normalize.notice_dates("’27.02.10.(수) 10:00 ~ 12.(금) 17:00"), {"2027-02-10", "2027-02-12"})
        self.assertEqual(normalize.notice_dates("‘27.06.15.(화) ~ 06.17.(목)"), {"2027-06-15", "2027-06-17"})
        # 해를 넘기는 축약(`‘26.12.28.~01.04.`)
        self.assertIn("2027-01-04", normalize.notice_dates("‘26.12.28.~01.04."))

    def test_existing_range_forms_unchanged(self):
        self.assertEqual(normalize.notice_dates("‘27.01.11(월)~27.01.22(금) 09:00~17:00"), {"2027-01-11", "2027-01-22"})


class Lh1242UnitsTest(unittest.TestCase):
    """단지가 둘인 임대조건 표 — 8행 + 단지별 세대수."""

    def test_two_complexes_eight_rows(self):
        rows = units.parse_units(_fixture("lh1242_units.txt"))
        self.assertEqual(len(rows), 8)
        self.assertEqual(
            [(row["complex"], row["area"], row["group"], row["households"]) for row in rows],
            [
                ("산본매화1", "26㎡", "가군", 745),
                ("산본매화1", "26㎡", "나군", 745),
                ("산본매화1", "31㎡", "가군", 595),
                ("산본매화1", "31㎡", "나군", 595),
                ("산본가야2", "26㎡", "가군", 540),
                ("산본가야2", "26㎡", "나군", 540),
                ("산본가야2", "31㎡", "가군", 360),
                ("산본가야2", "31㎡", "나군", 360),
            ],
        )
        self.assertEqual((rows[0]["deposit"], rows[0]["monthly"]), ("2,801,000원", "55,750원"))
        self.assertEqual((rows[3]["deposit"], rows[3]["monthly"]), ("11,909,000원", "167,550원"))
        self.assertEqual((rows[6]["deposit"], rows[6]["monthly"]), ("3,356,000원", "66,780원"))
        self.assertEqual((rows[7]["deposit"], rows[7]["monthly"]), ("7,772,000원", "107,380원"))

    def test_single_complex_table_has_no_complex_field(self):
        text = "임대조건\n26.34 | 2,469,000 | 123,400 | 2,345,600 | 49,120 | 3,449,000 | 172,400 | 3,276,600 | 76,720"
        rows = units.parse_units(text)
        self.assertEqual(len(rows), 2)
        self.assertTrue(all("complex" not in row for row in rows))


class FixSqlTest(unittest.TestCase):
    """교정 SQL — 스키마 컬럼명과 멱등 조건."""

    def test_sql_targets_both_ids_and_columns(self):
        sql = FIX_SQL.read_text(encoding="utf-8")
        for needle in (
            "public.home_programs",
            "lh:2015122300021241",
            "lh:2015122300021242",
            "apply_method = 'LH청약플러스 온라인 접수(또는 모바일 앱) — 현장 접수는 장애인·65세 이상 고령자 등만",
            "like '현장 접수%'",
            "{schedule,접수}",
            "{schedule,서류제출}",
            "{schedule,계약}",
            "2027.02.10 ~ 2027.02.12",
            "2027.06.15 ~ 2027.06.17",
            "{units}",
            '"complex": "산본매화1"',
            '"complex": "산본가야2"',
            "begin;",
            "commit;",
        ):
            self.assertIn(needle, sql)


if __name__ == "__main__":
    unittest.main()
