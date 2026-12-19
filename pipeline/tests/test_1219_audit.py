"""2026-12-19 이용자 점검 — 임대조건 월세 오추출, 국민(매입)임대 분류, 단지별 접수일, 지원대상.

원문은 라이브 공고의 상세 페이지·첨부 공고문(글자 추출)에서 그대로 잘라 왔다.

* `lh:…1216`(경남 기숙사형 청년주택): LH 상세의 `임대조건 시중 시세 40%수준의 임대료 및
  임대보증금(60만원)` 에서 일반 라벨 `임대료` 가 ` 및 임대보증금(60만원` 을 함께 잡아, 보증금 60만원이
  월세로 복사됐다 — 카드·상세·JSON-LD·API 가 모두 "보증금 60만원 · 월 60만원" 인데, 같은 카드 요약문은
  "월 임대료는 주택별로 따로" 라고 적어 한 화면에서 두 말이 충돌했다.
* `lh:…1229`(충주 국민(매입)임대): 제목의 `국민(매입)임대` 가 분류 사전에 없어 본문의
  `장기임대주택(국민임대, 영구임대, 행복주택)` 과 동점이 되고 행복주택으로 나갔다. 접수일은
  더푸른리버뷰 12.29 · 호암부강 12.30 두 날인데 상세 표의 `2026.12.30 ~ 2026.12.30` 하나만 쓰였다.
* `sh:315082`(옥류서원): 대상은 "서울시 거주 무주택 세대구성원" 인데 자격 칸이 '심사 과정' 문장에 걸려
  서식 머리글 `거주청년` 이 대상으로 올라갔다(청년 전용으로 오해).
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import normalize, pipeline  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402
from home_data.sources import sh  # noqa: E402

# ── lh:…1216 — 월세를 주택별로 정한다고 적은 공고문 (글자 추출 그대로) ───────────────
LH_1216_RENT_CONDITION = "\n".join(
    [
        "| 임대기간 | • 2년, 재계약 4회 가능(자격 충족 시 최장 10년 거주)",
        "| 임대조건 | • 시중 시세 40%수준의 임대료 및 임대보증금(60만원)",
        '|  | • 공급대상 주택별 임대조건은 첨부 "주택내역" 참조',
        "| 임대보증금- | 월임대료 | 전환 |",
        "|  | • 임대보증금을 10만원 단위로 증액하여 월임대료를 낮출 수 있음",
        "|  | - (전환한도) 기본 월임대료의 최대 60%를 보증금으로 전환 가능",
        "|  | (단, 월임대료는 주택별 월임대료 하한기준액 이하로 낮아질 수 없음)",
        "|  | - (증액 전환이율) 연 6%",
    ]
)

# ── lh:…1229 — 단지별 접수일 표 (HWPX 글자 추출 그대로) ────────────────────────
LH_1229_UNIT_TABLE = "\n".join(
    [
        "▪ 선착순 예비입주자 접수(동호지정 불가)",
        "단지명 | 주택형 | 접수일시 | 접수처",
        "충주 더푸른 리버뷰 | 28㎡ / 38㎡ | 26.12.29(화) | 10:00~15:00 (12:00~13:00 제외) | "
        "26.12.29(화) | 충주더푸른리버뷰 101동 215호",
        "충주 호암부강 | 26,27㎡ | 26.12.30(수) | 10:00~15:00 (12:00~13:00 제외) | "
        "26.12.30(수) | 충주호암부강 101동 217호",
        "※ 모집호수 신청현황은 26.12.30(수) 18시 이후 LH청약플러스-공지사항에 게시될 예정입니다.",
        "○ 샘플하우스 열람 기간 : 2026.12.23(수) 10시 ~ 2026.12.28. 16시",
    ]
)

# ── sh:315082 — 자격은 무주택 세대구성원, 서식 머리글에 '거주청년' (PDF 글자 추출) ──────────
SH_315082_TARGET = "\n".join(
    [
        "임대 조건",
        "• 서울시에서 학업 및 취업 등의 목적으로 거주하고 있는 무주택 세대 구성원 (서울시에 주소지를 둔 서울시민)",
        "• 입주모집공고일(2026.06.24) 당시 도시근로자 월평균 소득 70% 이하 기준을 충족하는 자",
        "3차 - 인터뷰 인터뷰",
        "※ 대면 인터뷰로 진행됩니다.",
        "1차 - 서류심사 필수 입주자격요건 충족 여부",
        "■ 브릭소셜 「옥류서원」 첫 입주자 모집 공고 ■",
        "BRICK SOCIAL 11 | 서울시 | 거주청년 | 확인서류",
    ]
)


class RentDepositLabelTest(unittest.TestCase):
    """`임대료 및 임대보증금(60만원)` 을 월세로 읽지 않는다 (2026-12-19 lh:…1216)."""

    SENTENCE = "임대조건 | 시중 시세 40%수준의 임대료 및 임대보증금(60만원)(자세한 내용은 모집공고문 참조)"

    def test_deposit_is_not_copied_to_rent(self):
        deposit, rent = normalize.rent_money(self.SENTENCE)
        self.assertEqual(deposit, (600_000, 600_000))
        self.assertEqual(rent, (None, None), "보증금 60만원을 월세로 옮겨 적지 않는다")

    def test_real_monthly_rent_is_kept(self):
        self.assertEqual(
            normalize.rent_money("임대보증금 3,900만원 / 월임대료 150,000원"),
            ((39_000_000, 39_000_000), (150_000, 150_000)),
        )
        # 일반 라벨(`임대료`)만 쓰는 공고는 그대로 읽는다
        self.assertEqual(
            normalize.rent_money("보증금 1,000만원, 임대료 8만원"),
            ((10_000_000, 10_000_000), (80_000, 80_000)),
        )

    def test_attachment_of_1216(self):
        deposit, rent = normalize.rent_money(LH_1216_RENT_CONDITION)
        self.assertEqual(deposit, (600_000, 600_000))
        self.assertEqual(rent, (None, None), "공고문에 월세 숫자가 없으면 만들지 않는다")

    def test_rent_equals_deposit_with_per_unit_note_is_dropped(self):
        text = "보증금 60만원 · 월임대료 60만원. 공급대상 주택별 임대조건은 첨부 주택내역 참조"
        self.assertEqual(normalize.rent_money(text), ((600_000, 600_000), (None, None)))

    def test_equal_deposit_and_rent_without_note_is_kept(self):
        """우연히 보증금과 월세가 같은 실제 임대조건은 건드리지 않는다."""
        self.assertEqual(
            normalize.rent_money("임대보증금 60만원 · 월임대료 60만원"),
            ((600_000, 600_000), (600_000, 600_000)),
        )


class CategoryNationalPurchaseTest(unittest.TestCase):
    """제목의 `국민(매입)임대` 를 국민임대로 읽는다 (2026-12-19 lh:…1229)."""

    TITLE = "충주시지역 국민(매입)임대주택 입주자 모집 공고('26.12.18)"
    BODY = "장기임대주택(국민임대, 영구임대, 행복주택) 입주 시 모든 대기자 명부에서 제외 처리됩니다"

    def test_parenthesised_title_wins(self):
        self.assertEqual(normalize.classify(self.TITLE, self.BODY), "국민임대")

    def test_bracket_and_spaced_forms(self):
        for title in (
            "충주시지역 국민[매입]임대주택 입주자 모집 공고",
            "충주시지역 국민 ( 매입 ) 임대주택 입주자 모집 공고",
        ):
            self.assertEqual(normalize.classify(title, self.BODY), "국민임대", title)

    def test_title_keyword_breaks_body_tie(self):
        """본문에 세 유형이 같은 점수로 나와도 제목이 말한 유형을 고른다."""
        body = "장기임대주택(국민임대, 영구임대, 행복주택)에 관한 안내"
        self.assertEqual(normalize.classify("전주시 영구임대주택 예비입주자 모집", body), "영구임대")
        self.assertEqual(normalize.classify("전주시 행복주택 예비입주자 모집", body), "행복주택")

    def test_unchanged_for_plain_titles(self):
        self.assertEqual(normalize.classify("○○ 행복주택 입주자 모집", "행복주택"), "행복주택")
        self.assertEqual(normalize.classify("○○ 매입임대주택 모집", "매입임대"), "매입·전세임대")


class UnitApplyDateTest(unittest.TestCase):
    """단지별 접수일 표 — 가장 이른 날이 접수 시작일 (2026-12-19 lh:…1229)."""

    def test_dates_from_unit_table(self):
        self.assertEqual(
            normalize.unit_apply_dates(LH_1229_UNIT_TABLE, reference="2026-12-30"),
            ["2026-12-29", "2026-12-30"],
        )

    def test_sample_house_visit_day_is_not_an_apply_day(self):
        """샘플하우스 열람일(12.23)은 주택형 칸이 없어 접수일이 아니다."""
        self.assertNotIn("2026-12-23", normalize.unit_apply_dates(LH_1229_UNIT_TABLE, reference="2026-12-30"))

    def test_no_unit_table_means_nothing(self):
        self.assertEqual(normalize.unit_apply_dates("접수기간 : 2026.12.28 ~ 2026.12.30", reference="2026-12-30"), [])

    def test_document_submission_table_is_not_an_apply_table(self):
        """`서류접수일시` 표를 신청 접수로 읽으면 마감일이 서류 제출일까지 늘어난다."""
        text = "\n".join(
            [
                "서류접수일시 | 접수처",
                "○○단지 | 28㎡ | 2026.12.30(수) | 10:00~15:00",
                "△△단지 | 26㎡ | 2027.01.05(화) | 10:00~15:00",
            ]
        )
        self.assertEqual(normalize.unit_apply_dates(text, reference="2026-12-30"), [])

    def program(self, **overrides) -> NormalizedProgram:
        base = dict(
            source="lh",
            source_id="2015122300021229",
            name="충주시지역 국민(매입)임대주택 입주자 모집 공고('26.12.18)",
            url="",
            category="국민임대",
            region="충북",
            district="",
            provider="LH",
            agency="LH",
            apply_start="2026-12-30",
            apply_end="2026-12-30",
            deadline="2026-12-30",
            posted_at="2026-12-18",
        )
        base.update(overrides)
        return NormalizedProgram(**base)

    def test_period_is_widened_to_earliest_day(self):
        program = self.program(extra={"schedule": {"접수": "2026.12.30 ~ 2026.12.30"}})
        program.attachment_text = LH_1229_UNIT_TABLE
        pipeline._refresh_period(program)
        self.assertEqual(program.apply_start, "2026-12-29")
        self.assertEqual(program.apply_end, "2026-12-30")
        self.assertEqual(program.extra["schedule"]["접수"], "2026.12.29 ~ 2026.12.30")
        self.assertIn("2026.12.29", program.extra["apply_note"])
        self.assertIn("2026.12.30", program.extra["apply_note"])

    def test_single_day_notice_is_left_alone(self):
        program = self.program()
        program.attachment_text = "접수일시 | 접수처\n○○단지 | 28㎡ | 2026.12.30(수) | 10:00~15:00"
        pipeline._refresh_period(program)
        self.assertEqual(program.apply_start, "2026-12-30")
        self.assertNotIn("apply_note", program.extra)


class ShTargetTest(unittest.TestCase):
    """sh:315082 — 대상은 서울시 거주 무주택 세대구성원 (청년 전용이 아니다)."""

    def test_target_is_household_member_not_youth(self):
        target = sh.target_from_attachment(SH_315082_TARGET, "[토지임대부 사회주택] 옥류서원 입주자 모집 공고문")
        self.assertEqual(target, "무주택세대구성원")

    def test_residence_youth_header_is_not_a_target(self):
        """서식 머리글 `거주청년` 은 자격이 아니다 — 다른 자격이 없으면 청년이 붙지 않는다."""
        text = "BRICK SOCIAL 11 | 서울시 | 거주청년 | 확인서류"
        self.assertEqual(sh.target_from_attachment(text, "○○ 사회주택 입주자 모집 공고문"), "")


if __name__ == "__main__":
    unittest.main()
