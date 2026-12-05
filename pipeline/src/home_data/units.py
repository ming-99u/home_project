"""공고문에서 **주택형별 표**와 **단지 위치**를 뽑는다.

왜 (2026-12-04, 이용자 체험 보고서)
  공공임대 공고의 핵심은 "내가 신청할 수 있는 주택형이 몇 ㎡이고, 보증금·월세가 얼마인가"다.
  지금은 범위(`보증금 2,400만원 ~ 3,400만원`)만 보여 줘서, 정확한 금액을 보려면 첨부 공고문(PDF·HWP)을
  열어야 했다. 공고문 표를 글자로 풀면 `26.34 | 2,469,000 | 123,400 | ...` 처럼 파이프로 구분된
  줄이 남으므로, 여기서 읽어 표로 다시 세운다.

읽는 것
  · `guide.location` — "1. 건설위치 : 경상북도 구미시 검성로 115" 같은 줄의 주소
  · `guide.units`    — 주택형(전용면적)·세대수·임대보증금·월임대료 (가군/나군이 있으면 함께)

원칙
  · 공고문에 적힌 값만 옮긴다. 숫자를 만들거나 추정하지 않는다.
  · 표 모양이 조금 달라도(칸 순서·줄바꿈) 읽히면 읽고, 아니면 비운다(화면은 그 칸을 숨긴다).
  · 같은 ㎡가 여러 번 나오면(가군/나군) 묶음 이름을 붙여 따로 남긴다.
"""

from __future__ import annotations

import re
from typing import Any

# 금액 — 2,469,000 / 123400 / 3억 4,000만원
_AMOUNT = re.compile(r"\d{1,3}(?:,\d{3})+|\d{5,}")
_AREA = re.compile(r"^(\d{1,3}(?:\.\d{1,2})?)\s*(?:㎡|m2|M2)?$")
_UNIT_LABEL = re.compile(r"(가군|나군|다군|[가-힣]군)")
_LOCATION = re.compile(
    r"(?:건설위치|사업위치|공급위치|단지\s*위치|소재지)\s*[:：]?\s*([^\n|]{6,90})"
)
# 주소가 아닌 안내 문구·조각 — 위치 칸에 이런 말만 있으면 버린다
_LOCATION_NOISE = re.compile(
    r"(축산업|허가증|주택군|모집단위|확인하시|참조|붙임|별첨|동일한\s*주소|산지관리법|농업인|공부상|건설호수|총건설"
    # 2026-12-06 라이브: '단지 위치' 칸에 서류 표 조각이 올라갔다
    #   "2. 업태 3. 종목 4. 개업일자-발급 … 7. 공동사업자-발급 8. 사업자상태"
    #   '폐업구분'(구) + '공동사업자'(동) 로 주소 조건을 통과했다 — 서류·표 말이면 버린다
    r"|업태|종목|사업자상태|발급|동의서|증명서|신청서|제출서류|합니다|입니다|경우에는)"
)
# 목록 번호가 두 번 이상 붙은 줄은 주소가 아니다 ("2. 업태 3. 종목 …")
_LOCATION_LIST_NO = re.compile(r"(?:^|\s)\d{1,2}\.\s")
# 주소 뒤에 붙는 표 머리·안내 조각 — 주소만 남긴다
_LOCATION_TAIL = re.compile(r"\s*(?:■|◽|□|•|※|\||건설호수|총건설|공급대상|입주자모집|모집공고)\s*.*$")


def _cells(line: str) -> list[str]:
    return [cell.strip() for cell in line.split("|")]


def _money(cell: str) -> int | None:
    """칸 하나 → 원 단위 정수. 금액이 아니면 None."""
    text = cell.replace(" ", "")
    if not text:
        return None
    match = _AMOUNT.search(text)
    if not match:
        return None
    won = int(match.group(0).replace(",", ""))
    if "억" in text:  # '3억 4,000만원' 은 앞 숫자를 억으로
        return won
    return won


def _won_text(value: int) -> str:
    if value >= 10_000:
        return f"{value:,}원"
    return f"{value:,}원"


def _area(cell: str) -> float | None:
    match = _AREA.match(cell.replace(" ", ""))
    if not match:
        return None
    value = float(match.group(1))
    # 공공임대 주택형은 10~100㎡ 대 — 그 밖의 숫자는 면적으로 보지 않는다
    return value if 5 <= value <= 200 else None


def parse_location(text: str) -> str:
    """공고문 첫머리의 건설위치·소재지 → 주소 한 줄."""
    for match in _LOCATION.finditer(text or ""):
        value = re.sub(r"^[\s\-–—•·■◽□]+", "", match.group(1)).strip()
        value = _LOCATION_TAIL.sub("", value).strip()
        value = re.sub(r"\s{2,}", " ", value)
        if len(value) < 6 or _LOCATION_NOISE.search(value):
            continue
        if len(_LOCATION_LIST_NO.findall(value)) >= 2:
            continue
        if not re.search(r"[가-힣]", value):
            continue
        # 주소에 시·군·구 와 도로명·번지가 함께 있어야 한다 — 표 머리글자가 섞인 줄을 거른다
        if not (re.search(r"[시군구]", value) and re.search(r"(로|길|번지|동|리|읍|면)", value)):
            continue
        # PDF 글자 순서가 어긋나 "… 호 1. : 1073 100" 처럼 섞인 줄 — 주소가 아니다
        if re.search(r"\d\s*\.\s*:", value) or re.search(r"\b호\s*\d", value):
            continue
        return value[:90]
    return ""


def _rent_rows(lines: list[str], anchor: int) -> list[dict[str, Any]]:
    """임대조건 표의 한 줄들 → [{area, group, deposit, monthly, contract, balance}]"""
    rows: list[dict[str, Any]] = []
    group = ""
    for line in lines[anchor : anchor + 80]:
        if "|" not in line:
            label = _UNIT_LABEL.search(line)
            if label and len(line) < 40:
                group = label.group(1)
            continue
        header = _UNIT_LABEL.search(line)
        if header and len(line) < 60:
            group = header.group(1)
            continue
        cells = _cells(line)
        if len(cells) < 3:
            continue
        area = next((a for a in (_area(c) for c in cells[:3]) if a is not None), None)
        if area is None:
            continue
        amounts = [v for v in (_money(c) for c in cells[1:]) if v is not None]
        if len(amounts) < 2:
            continue
        # 한 묶음은 (보증금, 계약금, 잔금, 월세) 4칸 — 8칸이면 가군·나군 두 묶음
        picks: list[tuple[str, int, int]] = []
        if len(amounts) >= 8:
            picks.append((group or "가군", amounts[0], amounts[3]))
            picks.append(("나군", amounts[4], amounts[7]))
        elif len(amounts) >= 4:
            picks.append((group or "", amounts[0], amounts[3]))
        else:
            picks.append((group or "", amounts[0], amounts[1]))
        for name, deposit, monthly in picks:
            # 임대보증금이 100만원 미만이면 임대보증금 칸이 아니다(전환보증금·관리비 등)
            if deposit < 1_000_000 or deposit > 10**10:
                continue
            if monthly <= 0 or monthly > 10_000_000:
                continue
            # 임대보증금과 월세의 비율이 상식 밖이면 다른 표(전환보증금·할증 등)를 잘못 읽은 것이다 — 버린다
            if not (deposit * 0.002 <= monthly <= deposit * 0.12):
                continue
            rows.append(
                {
                    "area": area,
                    "group": name[:4],
                    "deposit": _won_text(deposit),
                    "monthly": _won_text(monthly),
                }
            )
    return rows


def _households(lines: list[str], anchor: int) -> dict[float, int]:
    """공급계획 표의 (㎡ → 세대수). '26.34 | 600 | ...' 처럼 면적 옆 정수."""
    out: dict[float, int] = {}
    for line in lines[max(0, anchor - 40) : anchor + 20]:
        if "|" not in line:
            continue
        cells = _cells(line)
        if len(cells) < 2:
            continue
        # 면적과 세대수가 **같은 줄에 나란히** 있어야 한다 — 표가 어긋나 다른 줄 숫자를 붙이지 않게
        area = _area(cells[0])
        if area is None:
            continue
        count = cells[1].replace(" ", "")
        if count.isdigit() and 0 < int(count) <= 5000:
            out.setdefault(area, int(count))
    return out


def parse_units(text: str, limit: int = 8) -> list[dict[str, Any]]:
    """공고문 → 주택형별 임대조건 행 목록 (면적·세대수·보증금·월세)."""
    if not text:
        return []
    lines = [line.strip() for line in text.splitlines()]
    anchor = next((i for i, line in enumerate(lines) if "임대조건" in line and "표" not in line), -1)
    if anchor < 0:
        anchor = next((i for i, line in enumerate(lines) if "임대보증금" in line), -1)
    if anchor < 0:
        return []
    rows = _rent_rows(lines, anchor)
    if not rows:
        return []
    households = _households(lines, anchor)
    merged: list[dict[str, Any]] = []
    seen: set[tuple[float, str]] = set()
    for row in rows:
        key = (row["area"], row["group"])
        if key in seen:
            continue
        seen.add(key)
        item = dict(row)
        item["area"] = f"{row['area']:g}㎡"
        count = households.get(row["area"])
        if count:
            item["households"] = count
        merged.append(item)
        if len(merged) >= limit:
            break
    return merged
