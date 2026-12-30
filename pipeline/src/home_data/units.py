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
# 전용면적("26.99㎡"·"26.99") — 표에 따라 형 이름만 적는다(아래 _TYPE)
_AREA = re.compile(r"^(\d{1,3}(?:\.\d{1,2})?)\s*(?:㎡|m2|M2)?$")
# 형 이름만 적는 표 — "26형 | 「가」군 | 2,509,000 | 121,000 …" (2026-12-10 영암남풍 고령자복지주택)
#   전용면적 칸이 아니라 "26형"만 있어 _AREA 가 표 전체를 건너뛰던 문제
_TYPE = re.compile(r"^(\d{1,3})\s*형$")
# 영문이 붙은 형 이름 — `21A` · `29B (주거 약자용)` (2026-12-20 lh:…1228)
_TYPE_LETTER = re.compile(r"^(\d{1,3}[A-Z])(?:\s*\(.*\))?$")
# 계층 이름 칸 — `대학생` · `청년` · `주거급여 수급자` · `신혼부부· 한부모가족` (2026-12-20 lh:…1228)
_CLASS_CELL = re.compile(r"^[가-힣][가-힣\s·]{1,20}$")
_CLASS_HEAD = ("공급", "전환", "최대", "주택", "구분", "비고", "합계", "신청", "임대")
# 임대조건 묶음 — "가군"·"「가」군"·"(나)군". 문장 속 "…군"(예비군)은 묶음이 아니다
_UNIT_LABEL = re.compile(r"(?:[「『(\[]\s*([가-힣])|[가나다라])\s*[」』)\]]?\s*군")
_LOCATION = re.compile(
    r"(?:건설위치|사업위치|공급위치|단지\s*위치|주택\s*위치|소재지)\s*[:：]?\s*([^\n|]{6,90})"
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


def _type_label(cell: str) -> str | None:
    """'26형' → '26형' · '21A' → '21A' — 전용면적 대신 형 이름만 적은 표의 주택형 칸.

    2026-12-20 lh:…1228 (양산사송 A-8BL 행복주택): 표의 주택형이 `21A`·`29A`·`29B (주거 약자용)`·
    `44A` 로 적혀 있어 `NN형` 규칙만으로는 행을 모두 건넜다. 영문이 붙은 형 이름도 읽는다.
    """
    match = _TYPE.match(cell.replace(" ", ""))
    if match:
        number = int(match.group(1))
        return f"{number}형" if 1 <= number <= 300 else None
    letter = _TYPE_LETTER.match(cell.strip())
    return letter.group(1) if letter else None


def _group_name(match: re.Match[str]) -> str:
    char = match.group(1) or match.group(0)[0]
    return f"{char}군"


def _group_cell(cell: str) -> str:
    """칸 전체가 '「가」군'·'(나)군'·'가군' 일 때만 묶음 이름."""
    match = _UNIT_LABEL.fullmatch(cell.strip())
    return _group_name(match) if match else ""


def _class_cell(cell: str) -> str:
    """계층 이름만 적힌 칸(대학생·청년·주거급여 수급자…). 표 머리·안내문은 빈 문자열."""
    text = re.sub(r"\s+", " ", cell.strip())
    if not _CLASS_CELL.match(text) or text.startswith(_CLASS_HEAD):
        return ""
    return text


def _letter_type(spot: float | str | None) -> bool:
    return isinstance(spot, str) and bool(spot) and spot[-1].isalpha()


def _is_dual_income_header(line: str) -> bool:
    """`기본 | 주거급여수급자` 두 임대조건을 나란히 적은 표 머리글 — 기본(첫 묶음)만 대표로 쓴다."""
    return "|" in line and "기본" in line and "주거급여" in line


# 한 행에 임대조건을 **여러 열로 나란히** 적은 표 — gh:949(창업특화주택)
#   `보증금 최대 증액 | 보증금 1600만원 기준 | 기본 임대조건` 아래 보증금·월임대료 두 줄.
#   보증금·월세를 열 기준으로 묶지 않으면 최대증액 보증금(3,260만원)과 1,600만원 기준 월세(43만 4,900원)가
#   한 행으로 섞인다(2026-12-30 라이브).
_CONDITION_HEADER = re.compile(r"최대\s*증액")
_CONDITION_LABELS = re.compile(r"보증금\s*최대\s*증액|보증금\s*1,?600\s*만?원?\s*기준|기본\s*임대조건")


def _condition_columns(lines: list[str], start: int, end: int) -> tuple[int, int] | None:
    """임대조건을 여러 열로 적은 표인가 — (조건 개수, 대표(기본 임대조건) 열 순번).

    머리글에 `최대증액`·`1,600만원 기준`·`기본` 이 함께 있고 `기본 임대조건` 이 확인될 때만 본다.
    기본 임대조건이 없는 표는 이 규칙을 쓰지 않는다(가군/나군 표와 섞이지 않게).
    """
    block = "\n".join(lines[max(0, start) : end])
    if not (_CONDITION_HEADER.search(block) and "기본" in block):
        return None
    labels = list(dict.fromkeys(_CONDITION_LABELS.findall(block)))
    if len(labels) < 2:
        return None
    basic = next((index for index, label in enumerate(labels) if label.startswith("기본")), None)
    if basic is None:
        return None
    return len(labels), basic


def _spot_key(spot: float | str) -> str:
    """주택형 키 — 26.34 는 '26.34', 형 이름은 '26형' 그대로."""
    return spot if isinstance(spot, str) else f"{spot:g}"


# 단지명 칸 — 표가 단지별로 나뉠 때 첫 칸에 `산본 매화1`·`산본 가야2` 처럼 적힌다 (2026-12-29 lh:…1242).
#   머리줄은 `단지명 | 공급 형별 (㎡) | …` — 주소 표(`단지명 | 주 소 | 건설호수`)와 구분하려고 형별·가군 말이 함께 있을 때만 본다.
_COMPLEX_HEADER = re.compile(r"^\s*단지\s*명\s*\|[^\n]*(?:형별|면적|세대수|가군|나군)")


def _complex_cell(cell: str) -> str:
    """`산본 매화1` → `산본매화1` — 단지명 칸이면 빈칸을 지우고, 형·금액·머리글이면 빈 문자열."""
    text = re.sub(r"\s+", "", cell.strip())
    if not (2 <= len(text) <= 20) or not re.search(r"[가-힣]", text):
        return ""
    if _area(cell) is not None or _type_label(cell) or _group_cell(cell):
        return ""
    if text.startswith(("단지명", "합계", "소계")):
        return ""
    return text


def _has_complex_column(lines: list[str], start: int, end: int) -> bool:
    return any(_COMPLEX_HEADER.match(line) for line in lines[max(0, start) : end])


# 모집지역이 여러 자치구에 걸친 표 — "모집지역 및 모집세대수" / "대상주택 소재지"
#   1 모집지역 및 모집세대수 : 총 110세대
#   구분 | 1인 가구(1형) | 대상주택 소재지
#   강동구 | 10 | 서울시 강동구 소재
#   금천구 | 10 | 서울시 금천구 소재
#   은평구 | 90 | 서울시 은평구 소재
# PDF 글자는 칸 구분자(`|`) 없이 "강동구 10 서울시 강동구 소재" 한 줄로 풀린다(2026-12-21 lh:…1105).
_REGION_AREA = ("모집지역", "대상주택 소재지", "공급지역")
_REGION_LINE_PIPE = re.compile(
    r"^\s*([가-힣]{2,6}?(?:구|시|군))\s*\|\s*[\d,]+\s*\|\s*([^|\n]*)\s*$"
)
_REGION_LINE_TEXT = re.compile(
    r"^\s*([가-힣]{2,6}?(?:구|시|군))\s+[\d,]+\s+(?:[가-힣]+\s+)*([가-힣]{2,6}?(?:구|시|군))\s*소재\s*$"
)


def _multi_region_location(text: str) -> str:
    """여러 자치구에 걸친 모집지역 표 → "강동구·금천구·은평구".

    2026-12-21 lh:…1105: 고령자 매입임대가 강동 10·금천 10·은평 90세대로 세 자치구에 걸쳤는데
    `parse_location` 이 PDF 글자의 "강동구 10 서울시 강동구 소재" 한 줄을 첫 주소로 집어, 단지 위치가
    강동구만 보였다. 모집지역·대상주택 소재지 표가 확인되면 구 이름만 모아 돌려준다.
    """
    body = text or ""
    anchor = -1
    for word in _REGION_AREA:
        anchor = body.find(word)
        if anchor >= 0:
            break
    if anchor < 0:
        return ""
    block = body[anchor : anchor + 800]
    regions: list[str] = []
    for line in block.splitlines():
        pipe = _REGION_LINE_PIPE.match(line)
        if pipe and "소재" in pipe.group(2):
            regions.append(pipe.group(1))
            continue
        plain = _REGION_LINE_TEXT.match(line)
        if plain and plain.group(1) == plain.group(2):
            regions.append(plain.group(1))
    regions = list(dict.fromkeys(regions))
    return "·".join(regions) if regions else ""


def parse_location(text: str) -> str:
    """공고문 첫머리의 건설위치·소재지 → 주소 한 줄."""
    regions = _multi_region_location(text or "")
    if regions:
        return regions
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
    """임대조건 표의 한 줄들 → [{complex, spot, group, deposit, monthly}]

    spot 은 26.34(전용면적) 또는 '26형'(형 이름) — 표에 적힌 그대로 둔다.
    `단지명` 칸이 있는 표(2026-12-29 lh:…1242)는 complex 를 붙이고, 첫 칸이 빈 줄은 위 단지명을 잇는다.
    """
    rows: list[dict[str, Any]] = []
    group = ""
    last_spot: float | str | None = None
    dual_income = False
    has_complex = _has_complex_column(lines, anchor, anchor + 10)
    conditional = _condition_columns(lines, anchor, anchor + 12)
    complex_name = ""
    for line in lines[anchor : anchor + 80]:
        if "|" not in line:
            label = _UNIT_LABEL.search(line)
            if label and len(line) < 40:
                group = _group_name(label)
            continue
        if _is_dual_income_header(line):
            # 2026-12-20 lh:…1166 — `기본 | 주거급여수급자` 두 묶음 표. 주거급여 월세(200,000·225,000)를
            #   대표 금액으로 읽으면 카드·표·계산기가 모두 다른 조건을 보여 준다. 기본 묶음만 쓴다.
            dual_income = True
            continue
        header = _UNIT_LABEL.search(line)
        cells = _cells(line)
        if len(cells) < 3:
            continue
        # 주택형 칸은 보통 첫 칸 — 주소 칸이 앞에 붙은 표는 앞 다섯 칸까지 본다.
        # `2형` 같은 작은 형 번호보다 전용면적(22.17)이 뒤에 있으면 면적을 고른다(1166 첫 행).
        spot: float | str | None = None
        offset = 0
        fallback_label: tuple[str, int] | None = None
        for index in range(min(5, len(cells))):
            label = _type_label(cells[index])
            if label is not None:
                number = int(label[:-1]) if label.endswith("형") and label[:-1].isdigit() else 0
                if number >= 10:
                    spot, offset = label, index
                    break
                if fallback_label is None:
                    fallback_label = (label, index)
            area = _area(cells[index])
            if area is not None:
                spot, offset = area, index
                break
        if spot is None and fallback_label is not None:
            spot, offset = fallback_label
        if spot is None:
            # 주택형 칸이 없는 줄 — "「나」군 | 9,808,000 | 476,000 …" 는 바로 위 형의 다른 묶음이다
            #   `21A` 표의 계층 줄(`청년 | 19,800,000 …`)도 바로 위 형의 다른 계층이다(2026-12-20 1228)
            carried = _group_cell(cells[0])
            class_cell = _class_cell(cells[0]) if _letter_type(last_spot) else ""
            if carried and last_spot is not None:
                spot, explicit, rest = last_spot, carried, cells[1:]
            elif class_cell and last_spot is not None:
                spot, explicit, rest = last_spot, class_cell, cells[1:]
            elif header and len(line) < 60:
                # 표 머리줄 — "공급형별 (㎡) | 가군 | 나군"
                group = _group_name(header)
                continue
            else:
                continue
        else:
            explicit = _group_cell(cells[offset + 1]) if len(cells) > offset + 1 else ""
            rest = cells[offset + 2 :] if explicit else cells[offset + 1 :]
            # `21A | 대학생 | 18,700,000 …` — 형 옆 칸이 계층 이름이면 구분으로 둔다
            if not explicit and _letter_type(spot) and rest:
                class_cell = _class_cell(rest[0])
                if class_cell:
                    explicit, rest = class_cell, rest[1:]
        row_complex = complex_name
        if has_complex:
            # `산본 매화1 | 26 | …` — 주택형 앞 칸이 단지명이다. 다음 줄(`31 | …`)은 위 단지명을 잇는다.
            if offset >= 1:
                found_complex = _complex_cell(cells[0])
                if found_complex:
                    complex_name = found_complex
                    row_complex = complex_name
        amounts = [v for v in (_money(c) for c in rest) if v is not None]
        if len(amounts) < 2:
            continue
        # 한 묶음은 (보증금, 계약금, 잔금, 월세) 4칸 — 8칸이면 가군·나군 두 묶음
        picks: list[tuple[str, int, int]] = []
        if conditional and len(amounts) >= conditional[0] * 2:
            # 조건별 (보증금, 월임대료) 쌍 — 같은 열 것끼리 묶고 기본 임대조건을 대표로 쓴다(2026-12-30 gh:949)
            pairs = [(amounts[index], amounts[index + 1]) for index in range(0, conditional[0] * 2, 2)]
            deposit, monthly = pairs[conditional[1]]
            picks.append((group or "", deposit, monthly))
        elif dual_income and len(amounts) >= 4:
            # [기본 보증금, 기본 월세, 주거급여 보증금, 주거급여 월세] — 기본(앞 두 칸)만
            picks.append((group or "", amounts[0], amounts[1]))
        elif explicit:
            # 적용 구분(「가」군…)이 있는 표는 `주택형 | 구분 | 임대보증금 | 월임대료 …` 순서다.
            # 보증금 | 계약금 | 잔금 | 월세 순서로 적은 표는 계약금+잔금=보증금인지로 알아본다
            if len(amounts) >= 4 and amounts[1] + amounts[2] == amounts[0]:
                picks.append((explicit, amounts[0], amounts[3]))
            else:
                picks.append((explicit, amounts[0], amounts[1]))
        elif len(amounts) >= 8:
            picks.append((group or "가군", amounts[0], amounts[3]))
            picks.append(("나군", amounts[4], amounts[7]))
        elif len(amounts) >= 4:
            picks.append((group or "", amounts[0], amounts[3]))
        else:
            picks.append((group or "", amounts[0], amounts[1]))
        last_spot = spot
        for name, deposit, monthly in picks:
            # 임대보증금이 100만원 미만이면 임대보증금 칸이 아니다(전환보증금·관리비 등)
            if deposit < 1_000_000 or deposit > 10**10:
                continue
            if monthly <= 0 or monthly > 10_000_000:
                continue
            # 임대보증금과 월세의 비율이 상식 밖이면 다른 표(전환보증금·할증 등)를 잘못 읽은 것이다 — 버린다
            # 2026-12-20 lh:…1166: 집주인 임대주택 기본 조건은 보증금 238만원·월 34만원(14.3%) 처럼
            #   저보증금·고월세라 12% 상한에 걸리고 있었다. 20% 로 넓힌다.
            if not (deposit * 0.002 <= monthly <= deposit * 0.2):
                continue
            item: dict[str, Any] = {
                "spot": spot,
                "group": name[:20],
                "deposit": _won_text(deposit),
                "monthly": _won_text(monthly),
            }
            if row_complex:
                item["complex"] = row_complex
            rows.append(item)
    return rows


def _households(lines: list[str], anchor: int) -> dict[tuple[str, str], int]:
    """공급계획 표의 ((단지명, 주택형) → 세대수). '26.34 | 600 | ...'·'26형 | 60 | ...' 처럼 형 옆 정수.

    2026-12-29 lh:…1242: 표 첫 칸이 `산본 매화1 | 26 | 745` 처럼 단지명이면 그 이름을 키에 넣는다 —
    단지가 둘인데 이름을 빼면 뒤 단지 세대수가 앞 단지에 덧씌워지거나 버려진다.
    """
    out: dict[tuple[str, str], int] = {}
    window = lines[max(0, anchor - 40) : anchor + 20]
    has_complex = _has_complex_column(window, 0, len(window))
    current_complex = ""
    for line in window:
        if "|" not in line:
            continue
        cells = _cells(line)
        if len(cells) < 2:
            continue
        index = 0
        complex_name = current_complex
        if has_complex and re.match(r"^\s*단지\s*명\s*$", cells[0]):
            continue
        if has_complex and _complex_cell(cells[0]):
            complex_name = _complex_cell(cells[0])
            current_complex = complex_name
            index = 1
        if len(cells) <= index + 1:
            continue
        # 면적과 세대수가 **같은 줄에 나란히** 있어야 한다 — 표가 어긋나 다른 줄 숫자를 붙이지 않게
        spot = _type_label(cells[index]) or _area(cells[index])
        if spot is None:
            continue
        count = cells[index + 1].replace(" ", "")
        if count.isdigit() and 0 < int(count) <= 5000:
            out.setdefault((complex_name if has_complex else "", _spot_key(spot)), int(count))
    return out


def _household_count(households: dict[tuple[str, str], int], complex_name: str, spot_key: str) -> int | None:
    """(단지, 주택형) 세대수 — 정확한 형이 없으면 같은 면적의 A·B 형을 합산한다.

    1242: 공급계획은 `31A 298`·`31B 297` 인데 임대조건 표는 `31` 행이다 → 매화1 31㎡ = 595호.
    가야2 26㎡ 는 `26A 360`·`26B 180` → 540호. 임대조건 표의 `26`·`31` 처럼 숫자만 있을 때만 합산한다.
    """
    exact = households.get((complex_name, spot_key))
    if exact:
        return exact
    if not re.fullmatch(r"\d{1,3}", spot_key):
        return None
    pattern = re.compile(re.escape(spot_key) + r"[A-Z]")
    total = sum(count for (cx, key), count in households.items() if cx == complex_name and pattern.fullmatch(key))
    return total or None


def parse_units(text: str, limit: int = 12) -> list[dict[str, Any]]:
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
    seen: set[tuple[str, str, str]] = set()
    for row in rows:
        complex_name = row.get("complex", "")
        key = (complex_name, _spot_key(row["spot"]), row["group"])
        if key in seen:
            continue
        seen.add(key)
        # 화면의 '주택형' 칸 — 전용면적은 '26.34㎡', 형 이름만 있으면 '26형' 그대로
        item: dict[str, Any] = {
            "area": row["spot"] if isinstance(row["spot"], str) else f"{row['spot']:g}㎡",
            "group": row["group"],
            "deposit": row["deposit"],
            "monthly": row["monthly"],
        }
        if complex_name:
            item["complex"] = complex_name
        count = _household_count(households, complex_name, _spot_key(row["spot"]))
        if count:
            item["households"] = count
        merged.append(item)
        if len(merged) >= limit:
            break
    return merged
