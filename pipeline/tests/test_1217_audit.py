"""2026-12-17 이용자 점검 — `gh:930`·`lh:…1210` 일정·금액, 지원대상 태그 누락.

원문은 실제 공고문·공사 화면(첨부 HWP 글자 추출·상세 표)에서 그대로 옮겼다.

* `gh:930`(힐스테이트 구리역 59형 장기전세): 공고문 임대조건 표는 `308,935,000` 인데 화면·요약은
  `보증금 3억 893만 5,000원` 으로 적는다. `won()` 이 억·만 뒤의 `5,000원` 을 버려 308,930,000 을
  만들었고, 그 값이 계약금+잔금 검산(±2%)을 통과하지 못해 임대보증금 칸이 통째로 비었다.
* 같은 글의 공급일정 표는 **서류제출기간 시작일을 발표일(12.28)** 로 적었다(공고문·FAQ·안내사항은
  12.29~1.6). `lh:…1210` 도 서류접수 시작일이 발표일(1.12)이라 공고문(1.13~1.15)과 어긋났다.
* `gh:930` 의 입주예정월은 이미 지난 `2026.04`(당첨자 발표는 2027.04.23) — 화면에 지난 달이 나갔다.
* 지원대상: `lh:…1199` 고령자 누락 · `lh:…1219` 빈 문자열 · `lh:…1210` 고령자만 · `lh:…1202` 신혼부부만.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize, pipeline  # noqa: E402
from home_data.sources import gh, lh  # noqa: E402

# ── gh:930 — 공고문(HWP) 3. 임대조건 표 (월임대료 칸이 없는 장기전세 표) ─────────────────
GH_930_TABLE = "\n".join(
    [
        "3. 임대조건",
        "단지명 | 주택형 | 임대보증금(원) |  |  | 비고",
        " |  | 계 | 계약금(계약 시) | 잔금(입주 시)",
        "힐스테이트 구리역 | 59(B)형 | 308,935,000 | 30,893,000 | 278,042,000 | -",
        "• 본 단지의 임대조건은 임대보증금으로만 구성되며, 임대보증금의 임대료 전환은 불가합니다.",
    ]
)

# ── gh:930 — 공사 상세 화면의 공급일정(표 라벨과 값이 줄로 나뉜 모양) ─────────────────────
GH_930_SCHEDULE = "\n".join(
    [
        "공급일정",
        "온라인접수기간 : 2026.12.21 10:00 ~ 2026.12.24 16:00",
        "현장접수기간 : 2026.12.21 10:00 ~ 2026.12.24 16:00",
        "서류제출대상자 발표일 : 2026.12.28 17:00",
        "서류제출기간 : 2026.12.28 10:00 ~ 2027.01.06 17:00",
        "당첨자발표일 : 2027.04.23 17:00",
        "기타사항",
        "당첨자 서류제출 기간 * 우편접수 : '26. 12. 29.(화) ~ '27. 1. 6.(수)",
    ]
)

GH_930_SUPPLY = "\n".join(
    [
        "지구명",
        "힐스테이트 구리역",
        "소재지",
        "경기도 구리시 수택동 890 힐스테이트구리역",
        "전용면적(m²)",
        "59.81 ~ 59.81",
        "모집호수",
        "14",
        "난방방식",
        "입주예정월",
        "2026.04",
    ]
)

# ── lh:…1210 — 공사 상세 화면의 공급일정 ────────────────────────────────────────────
LH_1210_SCHEDULE = "\n".join(
    [
        "공급일정",
        "접수기간 : 2026.12.29 ~ 2026.12.30",
        "서류제출대상자 발표일 : 2027.01.12",
        "서류접수기간 : 2027.01.12 ~ 2027.01.15",
        "당첨자발표일 : 2027.04.22",
        "계약기간 : ~",
    ]
)

# ── 지원대상 — 공고문 자격 칸(실제 문장 그대로 잘라 옴) ────────────────────────────────
LH_1199_TARGET = "\n".join(
    [
        "광주하남·우산·영광단주 행복주택 입주자격완화 예비입주자 모집 (입주자모집공고일 : 2026.12.15.)",
        "• 이 주택의 입주자 모집공고일은 2026.12.15.(화)이며, 이는 일반적인 입주자격 판단기준일이 됩니다.",
        "• 금회 공고하는 행복주택은 예비입주자 모집공고일(2026.12.15.) 현재 다음 중 하나에 해당하는 사람에게 공급됩니다.",
        "공급계층 | 신청자격",
        "① 신혼부부· 한부모가족 계층 | - 신혼부부 : 공고일 현재 혼인 중인 사람으로서 혼인기간이 7년 이내인 사람",
        "- 한부모가족 : 6세(자격완화 9세) 이하 자녀를 둔 한부모인 사람",
        "② 고령자 | 65세 이상의 사람(1961.12.15.이전 출생자)",
        "③ 주거급여수급자 | 「주거급여법」제2조제2호 및 제3호에 따른 수급권자 또는 수급자",
    ]
)

LH_1219_TARGET = "\n".join(
    [
        "양산시 행복주택 입주자격완화 예비입주자 모집 (소득·총자산 배제, 무주택요건 완화) (모집공고일 : 2026.12.15.)",
        "■ 입주자격 완화 모집공고 주요사항(요약) 구분 | 완 화 내 용",
        "• 예비입주자 모집공고일(2026.12.15.) 현재 다음 중 하나에 해당하는 사람에게 공급됩니다.",
        "- 신혼부부 : 공고일 현재 혼인 중인 사람으로서 혼인기간이 10년 이내인 사람 또는 9세 이하 자녀를 둔 사람",
        "- 예비신혼부부 : 입주 전까지 혼인사실을 증명할 수 있는 사람",
        "- 한부모가족 : 9세이하(출생일 2016.12.16. 이후) 자녀를 둔 한부모인 사람",
        "② 고령자 : 65세 이상의 사람(1961.12.15. 이전(포함) 출생자)",
        "③ 주거급여수급자 : 「주거급여법」제2조제2호 및 제3호에 따른 수급권자 또는 수급자",
    ]
)

LH_1202_TARGET = "\n".join(
    [
        "충북지역본부 신혼·신생아 매입임대주택Ⅰ 예비입주자 모집공고",
        "• (기준일) 모집공고일은 2026.12.15.(화)이며, 이는 입주자격 판단 기준일이 됩니다.",
        "2 | 입주자격 및 입주자 선정기준",
        "■ 입주자격",
        "• 공고일 현재 무주택세대구성원으로서 신혼·신생아 매입임대주택Ⅰ 소득 및 자산기준을 충족하는,",
        "① 신혼부부 : 공고일 현재 혼인 7년 이내(혼인신고일이 2019.12.15.)인 사람",
        "② 예비신혼부부 : 공고일 현재 혼인 예정인 사람으로서 입주일 전일까지 혼인신고를 하는 사람",
        "한부모가족 : 6세 이하 자녀를 둔 모자가족 또는 부자가족('19.12.16.이후 출생한 자녀 및 태아)",
        "유자녀 혼인가구 : 6세 이하 자녀가 있는 혼인가구('19.12.16.이후 출생한 자녀 및 태아)",
        "⑤ 신생아 가구 : 2년 이내 출산한 자녀가 있는 가구('24.12.15.이후 출생‧입양한 자녀 및 태아)",
    ]
)

LH_1210_TARGET = "\n".join(
    [
        "광주첨단 H-1BL 행복주택 예비입주자 모집 (입주자모집공고일 : 2026.12.15.)",
        "• 이 주택의 입주자 모집공고일은 2026.12.15.(화)이며, 이는 일반적인 입주자격 판단기준일이 됩니다.",
        "• 예비입주자 모집공고일(2026.12.15.) 현재 다음 중 하나에 해당하는 사람에게 공급됩니다.",
        "(예비)창업인 : 만 19세 이상 만 39세 이하인 자 중 전남광주통합특별시 전략산업분야 (예비)창업자",
        "② 고령자 : 만 65세 이상의 사람(1961.12.15. 이전 출생자)",
        "「주거급여법」제2조제2호 및 제3호에 따른 수급권자 또는 수급자",
    ]
)


class MoneyTextTest(unittest.TestCase):
    """`3억 893만 5,000원` 처럼 억·만 뒤에 원 단위가 또 붙는 금액 (gh:930)."""

    def test_won_reads_trailing_won(self):
        self.assertEqual(normalize.won("3억 893만 5,000원"), 308_935_000)
        self.assertEqual(normalize.won("2억 2,413만 3,000원"), 224_133_000)
        # 기존 표기는 그대로
        self.assertEqual(normalize.won("5,500만원"), 55_000_000)
        self.assertEqual(normalize.won("308,935,000원"), 308_935_000)

    def test_summary_money_reads_gh_930_sentence(self):
        deposit, rent = normalize.summary_money(
            "구리시 힐스테이트 구리역 59형 장기전세 14호를 모집합니다. "
            "보증금 3억 893만 5,000원에 월세가 없고, 순위별로 접수일이 12월 21일부터 24일까지 나뉩니다."
        )
        self.assertEqual(deposit, (308_935_000, 308_935_000))
        self.assertEqual(rent, (None, None))

    def test_deposit_only_table_reads_type_with_parenthesis(self):
        """`59(B)형` 같은 주택형 표기를 형 이름으로 읽는다 — 표를 통째로 놓치던 원인."""
        self.assertTrue(normalize._TYPE_CELL.match("59(B)형"))
        self.assertTrue(normalize._TYPE_CELL.match("21형(창업(주거약자용))"))
        self.assertFalse(normalize._TYPE_CELL.match("59A"))
        deposit, rent = normalize.rent_money(GH_930_TABLE)
        self.assertEqual(deposit, (308_935_000, 308_935_000))
        self.assertEqual(rent, (None, None))


class ScheduleAfterAnnouncementTest(unittest.TestCase):
    """서류 제출 기간 시작일이 '서류제출 대상자 발표일'과 같은 날이면 다음 날로 옮긴다."""

    def test_gh_930_document_period_starts_after_announcement(self):
        schedule = gh._schedule(GH_930_SCHEDULE)
        self.assertEqual(schedule["서류제출대상자발표"], "2026.12.28 17:00")
        self.assertTrue(
            schedule["서류제출"].startswith("2026.12.29"),
            f"발표(12.28)보다 먼저 서류를 받을 수는 없다 — {schedule['서류제출']}",
        )
        self.assertIn("2027.01.06", schedule["서류제출"])

    def test_lh_1210_document_period_starts_after_announcement(self):
        schedule = lh._schedule(LH_1210_SCHEDULE)
        self.assertEqual(schedule["서류제출대상자발표"], "2027.01.12")
        self.assertEqual(schedule["서류제출"], "2027.01.13 ~ 2027.01.15")

    def test_other_days_are_left_alone(self):
        self.assertEqual(normalize.after_announcement("2027.01.13 ~ 2027.01.15", "2027.01.12"), "2027.01.13 ~ 2027.01.15")
        self.assertEqual(normalize.after_announcement("2026.12.21 10:00 ~ 2026.12.24 16:00", "2026.12.28 17:00"), "2026.12.21 10:00 ~ 2026.12.24 16:00")
        # 발표일을 모르면 판단하지 않는다
        self.assertEqual(normalize.after_announcement("2026.12.28 10:00 ~ 2027.01.06 17:00", ""), "2026.12.28 10:00 ~ 2027.01.06 17:00")


class MoveInTest(unittest.TestCase):
    """이미 지난 입주예정월은 싣지 않는다 (gh:930 `2026.04`)."""

    def test_past_month_is_not_plausible(self):
        import datetime as dt

        today = dt.date(2026, 12, 17)
        self.assertFalse(normalize.plausible_move_in("2026.04", today=today))
        self.assertTrue(normalize.plausible_move_in("2027.04", today=today))
        self.assertTrue(normalize.plausible_move_in("미정", today=today))

    def test_gh_supply_drops_past_month_and_label_only_value(self):
        supply = gh._supply(GH_930_SUPPLY)
        self.assertNotIn("입주예정", supply)
        # 값이 비어 있던 난방 칸에 다음 라벨(`입주예정월`)이 들어오지 않는다
        self.assertNotIn("난방", supply)
        self.assertEqual(supply["모집호수"], "14")


class TargetLabelsTest(unittest.TestCase):
    """지원대상 — 자격을 실제로 열거하는 자리까지 본다 (lh:…1199·1219·1202·1210)."""

    def test_1199_keeps_elderly(self):
        target = lh.target_from_attachment(LH_1199_TARGET, "광주하남·우산·영광단주 행복주택 입주자격완화 예비입주자 모집")
        self.assertIn("고령자", target)
        self.assertIn("신혼부부", target)
        self.assertIn("주거급여수급자", target)

    def test_1219_is_not_empty(self):
        target = lh.target_from_attachment(LH_1219_TARGET, "양산시 행복주택 입주자격완화 예비입주자 모집공고(2026.12.15.공고)")
        self.assertEqual(target, "신혼부부, 한부모가족, 주거급여수급자, 고령자")

    def test_1202_newborn_and_child_family(self):
        target = lh.target_from_attachment(LH_1202_TARGET, "[충북지역본부]신혼·신생아 매입임대주택Ⅰ 예비입주자 모집공고(261215)")
        self.assertIn("신혼부부", target)
        self.assertIn("신생아", target)
        self.assertIn("유자녀", target)
        self.assertIn("한부모가족", target)

    def test_1210_startup_youth_and_eligibility_benefit(self):
        target = lh.target_from_attachment(LH_1210_TARGET, "광주첨단 H-1BL 행복주택 예비입주자 모집(2026.12.15.공고)")
        self.assertIn("청년창업인", target)
        self.assertIn("고령자", target)
        self.assertIn("주거급여수급자", target)

    def test_nothing_confirmed_still_means_no_tags(self):
        self.assertEqual(lh.target_from_attachment("아무 내용", "[서울지역본부] 매입임대주택 모집공고"), "")


class ReconcileInsertedTest(unittest.TestCase):
    """새로 넣은 행도 요약의 금액을 구조화 칸에 옮긴다 — `_reconcile_money` 가 갱신에만 돌던 문제."""

    def test_inserted_row_gets_money_from_summary(self):
        row = {
            "id": "gh:930",
            "category": "장기전세·안심주택",
            "content_hash": "hash-930",
            "summary": "보증금 3억 893만 5,000원에 월세가 없고, 12월 24일까지 접수합니다.",
            "attachment_text": "",
            "amount": "",
            "deposit_min": None,
            "deposit_max": None,
            "rent_min": None,
            "rent_max": None,
        }

        class FakeDb:
            def __init__(self):
                self.patches = []

            def program_states(self, ids=None):
                return []

            def upsert_program(self, payload, max_new=30):
                return "inserted"

            def apply_refined(self, payload):
                return "applied"

            def close_expired(self):
                return 0

            def patch_program(self, program_id, fields, *, content_hash):
                self.patches.append((program_id, dict(fields), content_hash))
                return True

        db = FakeDb()
        pipeline.apply_rows([row], db, close_expired=False)
        self.assertEqual(len(db.patches), 1)
        program_id, fields, content_hash = db.patches[0]
        self.assertEqual(program_id, "gh:930")
        self.assertEqual(fields["deposit_min"], 308_935_000)
        self.assertEqual(fields["deposit_max"], 308_935_000)
        self.assertTrue(fields["amount"].startswith("보증금 3억 893만 5,000원") or "3억 893만" in fields["amount"])
        self.assertEqual(content_hash, "hash-930")


if __name__ == "__main__":
    unittest.main()
