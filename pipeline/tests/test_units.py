"""공고문 주택형별 표·단지 위치 추출 — 실제 LH 공고문 글자로 확인한다."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from home_data import units  # noqa: E402

# 구미황상3 영구임대 예비입주자 모집공고(2026.12.03) — 실제 첨부 본문 발췌
GUML = "\n".join(
    [
        "1. 건설위치 : 구미황상3 - 경상북도 구미시 검성로 115 영구임대주택 600호",
        "2. 주택형별 공급계획 및 임대조건",
        "■ 형별 공급계획",
        "공급 형별 (㎡) | 건설 세대수 (호) | 세대별 계약면적(㎡) | 현재 공가 호수",
        "26.34 | 600 | 26.34 | 13.75 | - | - | 40.09 | 224 | 300 | 301~ 310동",
        "■ 임대조건",
        "공급형별 (㎡) | 가군 | 나군",
        "임대보증금(원) | 월 임대료 (원) | 임대보증금(원) | 월 임대료 (원)",
        "계 | 계약금 (계약 시) | 잔금 (입주 시) | 계 | 계약금 (계약 시) | 잔금 (입주 시)",
        "26.34 | 2,469,000 | 123,400 | 2,345,600 | 49,120 | 3,449,000 | 172,400 | 3,276,600 | 76,720",
        "• 공고된 임대조건은 모집공고일 현재 기준이며",
    ]
)


class UnitsTest(unittest.TestCase):
    def test_location(self) -> None:
        self.assertEqual(units.parse_location(GUML), "구미황상3 - 경상북도 구미시 검성로 115 영구임대주택 600호")

    def test_unit_rows_with_two_groups(self) -> None:
        rows = units.parse_units(GUML)
        self.assertEqual(len(rows), 2)
        first = rows[0]
        self.assertEqual(first["area"], "26.34㎡")
        self.assertEqual(first["group"], "가군")
        self.assertEqual(first["deposit"], "2,469,000원")
        self.assertEqual(first["monthly"], "49,120원")
        self.assertEqual(first["households"], 600)
        self.assertEqual(rows[1]["group"], "나군")
        self.assertEqual(rows[1]["deposit"], "3,449,000원")

    def test_location_noise_is_rejected(self) -> None:
        # 표 머리글자가 섞이거나 주소가 아닌 줄은 버린다
        self.assertEqual(units.parse_location("건설위치 : 와 동일한 주소인 경우 - 「산지관리법」 제4조"), "")
        self.assertEqual(units.parse_location("소재지 : 경기도 연천군 연천읍 통현리 번지 행복주택 호 1. : 1073 100"), "")

    def test_location_refuses_document_table(self) -> None:
        # 2026-12-06 라이브: '단지 위치'에 사업자등록 서류 표 조각이 올라갔다
        text = (
            "단지 위치 : 2. 업태 3. 종목 4. 개업일자-발급 5. 폐업일자-발급 "
            "6. 폐업구분 7. 공동사업자-발급 - 성명, 주민등록번호-발급 8. 사업자상태"
        )
        self.assertEqual(units.parse_location(text), "")
        # 주소 뒤에 붙은 설명문도 위치로 쓰지 않는다
        self.assertEqual(
            units.parse_location("소재지 : 퇴거 후 재계약을 하는 경우에는 재계약 횟수를 차감하지 않습니다."),
            "",
        )

    def test_low_deposit_rows_are_refused(self) -> None:
        # 임대보증금이 100만원 미만이면 다른 표(전환보증금·관리비)를 잘못 읽은 것 — 버린다
        text = "\n".join(
            [
                "임대조건",
                "72 | 269,680 | 26,968 | 288,550 | 28,855",
            ]
        )
        self.assertEqual(units.parse_units(text), [])

    def test_no_table_returns_empty(self) -> None:
        self.assertEqual(units.parse_units("이 공고는 표가 없는 안내문입니다."), [])

    # 영암남풍 고령자복지주택(영구임대) 예비입주자 모집공고(2026.12.09) — 실제 첨부 본문 발췌.
    #   주택형 칸이 `26형`(전용면적 아님)이고, 적용 구분이 `「가」군·「나」군 으로 나뉜 표.
    YEONGAM_TABLE = "\n".join(
        [
            "1. 주택위치 : 전라남도 영암군 영암읍 잠곡동길 81 영구임대주택 100호",
            "2. 모집대상 주택 및 임대조건",
            "공급 형별 | 건설 호수 | 기존 예비자 | 금회 모집 예비자 | 세대별 계약면적(㎡) | 해당동",
            "26형 | 60 | 0 | 30 | 26.99 | 16.8478 | 19.6628 | | 63.5006 | 101",
            "■ 임대조건",
            "주택형 | 적용 구분 | 기본임대조건(원) | 전환가능보증금 한도액(원) | 최대전환 시 임대조건(원)",
            "임대보증금 | 월임대료",
            "계 | 계약금 | 잔금",
            "26형 | 「가」군 | 2,509,000 | 121,000 | 2,315,000 | 49,930 | (+) | 3,000,000 | 5,509,000 | 34,930",
            "(-) | 1,000,000 | 1,509,000 | 52,840",
            "「나」군 | 9,808,000 | 476,000 | 9,047,000 | 99,700 | (+) | 9,000,000 | 18,808,000 | 44,700",
            "(-) | 6,000,000 | 3,808,000 | 117,200",
            "• 임대보증금 100만원 단위로 전환 가능합니다.",
        ]
    )

    def test_type_label_table(self) -> None:
        """'26형 | 「가」군 | 2,509,000 | 121,000 …' 표를 읽는다 (2026-12-10 영암남풍)."""
        rows = units.parse_units(self.YEONGAM_TABLE)
        self.assertEqual(len(rows), 2)
        self.assertEqual(
            rows[0],
            {
                "area": "26형",
                "group": "가군",
                "deposit": "2,509,000원",
                "monthly": "121,000원",
                "households": 60,
            },
        )
        self.assertEqual(rows[1]["group"], "나군")
        self.assertEqual(rows[1]["deposit"], "9,808,000원")
        self.assertEqual(rows[1]["monthly"], "476,000원")

    def test_type_label_location(self) -> None:
        # '주택위치 :' 도 단지 주소로 읽는다
        self.assertEqual(
            units.parse_location(self.YEONGAM_TABLE),
            "전라남도 영암군 영암읍 잠곡동길 81 영구임대주택 100호",
        )

    def test_group_column_with_contract_balance_order(self) -> None:
        """적용 구분이 있어도 `보증금 | 계약금 | 잔금 | 월세` 순서의 표는 월세를 마지막 칸에서 읽는다."""
        text = "\n".join(
            [
                "임대조건",
                "59형 | 가군 | 39,000,000 | 1,950,000 | 37,050,000 | 150,000",
            ]
        )
        rows = units.parse_units(text)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["deposit"], "39,000,000원")
        self.assertEqual(rows[0]["monthly"], "150,000원")


if __name__ == "__main__":
    unittest.main()
