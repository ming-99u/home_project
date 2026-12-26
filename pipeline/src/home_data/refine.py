"""2차 가공 — 공고문·첨부 본문에서 임차인이 먼저 찾는 값을 뽑아 해설(guide)로 만든다.

공공임대 공고문은 30~60쪽 PDF/HWP 이고, 같은 말이 표·각주로 반복된다. 여기서 뽑는 것:

  quick         누가 · 보증금·월세 · 언제 · 어디서 (상단 4칸)
  rent          임대보증금·월임대료 범위와 전환 조건
  units         주택형별 표 — 전용면적·세대수·임대보증금·월임대료 (공고문 표를 글자로 풀어 읽는다)
  location      단지 주소 (건설위치·소재지)
  qualification 소득·자산·자동차 기준 (원문 문장 그대로, 추측하지 않는다)
  schedule      접수·서류제출·당첨자발표·계약·입주
  checklist     자격 확인 질문 (원문 조건을 질문으로)
  documents     준비서류
  mistakes      놓치기 쉬운 점 (무효·취소·불이익 문장)
  pitfalls      함정 TOP 3 {title, detail} — 상세 페이지 상단 카드
  forms         첨부 서식 다운로드 링크 (guide.forms)

규칙 기반이라 키 없이 CI 에서 돈다. 못 뽑은 칸은 비워 두고 화면에서 숨긴다 — 추측값을 만들지 않는다.
"""

from __future__ import annotations

import re
from typing import Any

from . import normalize, quality
from . import units as unit_tables
from .models import NormalizedProgram

GUIDE_VERSION = 1

_SPACES = re.compile(r"[ \t\u00a0]+")
_BULLET = re.compile(r"^(?:[○◦❍•·∙▶▷❏☞◇◆□■◈※*\-–—✔✓‣ㅁ]|[①-⑳]|[가-하][.)]|\d{1,2}[.)])\s*")
_PAGE_NO = re.compile(r"^(?:-\s*\d+\s*-|\d+\s*/\s*\d+|page\s*\d+|\d{1,3})$", re.IGNORECASE)
# 점선 목차·쪽번호 줄 — `3. 임대기간 및 임대조건 ........ 12` (2026-12-25 sh:315491 rent.note)
_TOC_LINE = re.compile(r"(?:\.{3,}|·{3,}|…{2,})\s*\d*\s*$")
# 절 머리글 끝에 쪽번호가 붙은 줄 — `임대기간 및 임대조건03`
_HEADING_PAGE = re.compile(r"^[가-힣A-Za-z][가-힣A-Za-z\s·]{2,30}\s?\d{1,2}$")
_PLACEHOLDER = {"첨부파일", "첨부파일없음", "첨부없음", "해당없음", "없음", "서식", "붙임", "별첨"}
_FORM_EXT = (".hwp", ".hwpx", ".hml", ".pdf", ".docx", ".xlsx", ".pptx", ".zip", ".alz")

_WON = r"([\d,]+\s*(?:억\s*)?[\d,]*\s*만?\s*원?)"


def _clean(value: object) -> str:
    # 해설 경로의 모든 문자열이 여기를 지난다 — \x00·제어문자를 여기서 지워야
    # guide·checklist_docs 에 섞여 Postgres 가 행 전체를 거부하는 일이 없다(2026-12-09).
    return _SPACES.sub(" ", normalize.sanitize_text(value)).strip()


def _lines(text: str) -> list[str]:
    out: list[str] = []
    for raw in (text or "").splitlines():
        line = _clean(raw)
        if not line or _PAGE_NO.match(line) or _TOC_LINE.search(line) or _HEADING_PAGE.match(line):
            continue
        # 원문 JS 조각(지도보기 함수 등)이 한 줄로 섞여 들어온 경우 — 해설 재료로 쓰지 않는다
        if normalize.looks_like_script(line):
            continue
        out.append(line)
    return out


def _safe(value: object, *, limit: int = 0) -> str:
    """해설 값으로 쓸 수 있는 문자열만 — 코드 조각이면 빈 문자열."""
    text = _clean(value)
    if normalize.looks_like_script(text):
        return ""
    return text[:limit] if limit else text


def _strip_bullet(line: str) -> str:
    return _BULLET.sub("", line).strip()


# 공고문을 글자로 풀면 표가 `셀 | 셀 | 셀` 한 줄로 붙어 나온다. 문장을 고를 때 표 칸 경계를 넘으면
# 소득 문장 뒤에 서류 표(`| 북한이탈주민등록확인서 | X | 시·군·구청 …`)가 붙는다(2026-12-05 하남풍산3단지).
_TABLE_CELL = re.compile(r"\s*\|\s*")
# 표 칸 안에서도 문장이 끝난다 — 이 끝 뒤에 다른 칸이 붙으면 그 앞까지만 쓴다
_SENTENCE_END = re.compile(r"(?:다\.|요\.|음\.|함\.|입니다\.|합니다\.|이하|이상|미만|초과)(?=\s|$)")


def _cell_text(line: str) -> str:
    """한 줄이 표 행이면 문장이 들어 있는 첫 칸만 — 표 조각이 문장에 섞이지 않게.

    `소득 70% 이하이고 | 북한이탈주민등록확인서 | X | 시·군·구청` → `소득 70% 이하이고`
    """
    if "|" not in line:
        return line
    for cell in _TABLE_CELL.split(line):
        plain = cell.strip()
        if len(plain) >= 8:
            return plain
    return _TABLE_CELL.split(line)[0].strip()


def _plain_sentence(line: str) -> str:
    """해설 값으로 쓸 문장 한 줄 — 목록 표시를 떼고 표 칸 경계에서 끊는다.

    표가 아닌 줄은 건드리지 않는다(문장 중간의 '이하 이고' 같은 말을 자르면 뜻이 없어진다).
    """
    plain = _strip_bullet(line)
    if "|" not in line:
        return plain
    plain = _cell_text(plain)
    # 같은 칸 뒤에 서류명·머리글이 이어 붙어 있으면 문장이 끝난 곳에서 끊는다
    match = _SENTENCE_END.search(plain)
    if match and 8 <= match.end() < len(plain) - 2:
        plain = plain[: match.end()].strip()
    return plain


def _sentence_with(text: str, *keywords: str, limit: int = 220) -> str:
    """키워드가 들어간 첫 문장을 원문 그대로 잘라 온다."""
    for line in _lines(text):
        plain = _plain_sentence(line)
        if all(k in plain for k in keywords) and 8 <= len(plain):
            return plain[:limit]
    return ""


def _first_match(text: str, pattern: str, *, limit: int = 160) -> str:
    match = re.search(pattern, text)
    if not match:
        return ""
    value = " ".join(match.groups()) if match.groups() else match.group(0)
    return _safe(value, limit=limit)


# ── 원문에서 값 뽑기 ──────────────────────────────────────

# 방향별 전환요율이 따로 적힌 공고 — SH 는 "전환요율"(요율)로 쓰고, 방향마다 이율이 다르다.
#   월임대료를 보증금으로 전환 → 연 6.7% / 보증금을 월임대료로 전환 → 연 2.5% (sh:315491)
# 계산기 기본 모드(toMonthly · 보증금 올리고 월세 낮추기)는 보증금→월세 이율을 쓴다 — 그 방향을 앞에 적는다.
_RATE_VALUE = re.compile(
    r"전환\s*(?:이율|요율)\s*(?:은|는|이|가)?\s*[:：]?\s*연?\s*(\d{1,2}(?:\.\d+)?)\s*%"
)
_DEPOSIT_TO_MONTHLY_HEAD = re.compile(r"보증금을\s*월\s*임대료로\s*전환")
_MONTHLY_TO_DEPOSIT_HEAD = re.compile(r"월\s*임대료를\s*보증금으로\s*전환")


def _directional_conversion(text: str) -> str:
    """방향별 이율이 따로 적힌 전환 안내 — 보증금→월세(기본 모드)를 앞에 두고 두 이율을 함께."""
    deposit_to_monthly = _DEPOSIT_TO_MONTHLY_HEAD.search(text)
    monthly_to_deposit = _MONTHLY_TO_DEPOSIT_HEAD.search(text)
    if not (deposit_to_monthly and monthly_to_deposit):
        return ""
    down = _RATE_VALUE.search(text, deposit_to_monthly.end(), deposit_to_monthly.end() + 600)
    up = _RATE_VALUE.search(text, monthly_to_deposit.end(), monthly_to_deposit.end() + 600)
    if not (down and up):
        return ""
    return (
        f"보증금을 월임대료로 전환 시 전환요율 연 {down.group(1)}% · "
        f"월임대료를 보증금으로 전환 시 전환요율 연 {up.group(1)}%"
    )


def _conversion_with_rate(text: str) -> str:
    """전환이율(%)이 적힌 문구 — 표 머리글과 안내가 한 줄에 붙어 있어도 이율 문장만 고른다.

    HWPX 는 표 한 행을 `임대보증금 월임대료 상호전환 * … | ① … - (증액 전환이율) 연 6% …` 처럼
    한 줄로 풀어 놓아, 줄이나 칸을 통째로 고르면 '월임대료의 최대 60%' 같은 다른 비율이 섞인다.
    그래서 '전환이율 … %' 구절만 잘라 낸다(2026-12-14 lh:…1105).
    """
    # 2026-12-25 sh:315491 — 방향별 `전환요율`(연 6.7% / 2.5%)이 따로 있으면 두 값을 방향과 함께 적는다.
    directional = _directional_conversion(text)
    if directional:
        return directional
    # 2026-12-26 lh:…1206 — LH Ⅰ형 안내는 증액·감액 두 전환이율을 나란히 적는다
    #   (`(증액 전환이율) 연 6%` · `(감액 전환이율) 연 3.5%`). 예전에는 첫 일치(증액)만 돌려 감액이 빠졌다.
    #   둘 다 있으면 함께 적고 증액을 앞에 -- 계산기 기본 모드(toMonthly · 월세 낮추기)가 증액 방향이다.
    directed = _directed_rates(text)
    if directed:
        return directed
    # 2026-12-23 lh:…1186 — "전환이율은 연 6%" 처럼 전환이율 뒤에 조사(은·는·이·가)가 붙고 '전환 이율' 로
    #   띄어 쓴 문장도 읽는다. 예전 패턴은 `전환이율\s*연?\s*\d` 만 허용해 조사가 끼면 이율 문장을 못 골랐다.
    # 2026-12-25 — SH 공고문 표기 `전환요율 : 연 6.7%`(요율)도 같은 자리로 읽는다.
    phrase = re.compile(
        r"\(?[^()|\-]{0,10}전환\s*(?:이율|요율)\)?\s*(?:은|는|이|가)?\s*[:：]?\s*연?\s*\d{1,2}(?:\.\d+)?\s*%"
    )
    for line in _lines(text):
        if "전환" not in line or "%" not in line:
            continue
        match = phrase.search(line)
        if match:
            return _clean(_strip_bullet(match.group(0)))[:80]
    return ""


# LH Ⅰ형 안내의 증액·감액 전환이율 — `(증액 전환이율) 연 6%` · `(감액 전환이율) 연 3.5%` (2026-12-26 lh:…1206)
_DIRECTED_RATE = re.compile(
    r"(증액|감액)\s*전환\s*(?:이율|요율)\s*\)?\s*(?:은|는|이|가)?\s*[:：]?\s*연?\s*(\d{1,2}(?:\.\d+)?)\s*%"
)


def _directed_rates(text: str) -> str:
    """증액·감액 두 전환이율이 한 공고문에 함께 있으면 둘 다 적는다 — 증액을 앞에."""
    rates: dict[str, str] = {}
    for match in _DIRECTED_RATE.finditer(text):
        rates.setdefault(match.group(1), match.group(2))
    if "증액" in rates and "감액" in rates:
        return f"증액 전환이율 연 {rates['증액']}% · 감액 전환이율 연 {rates['감액']}%"
    return ""


def _single_deposit(text: str) -> str:
    """공고문 한 줄에 적힌 '임대보증금 …원' — 예시·전환 설명의 금액은 버린다.

    표를 못 읽은 공고(장기전세 등)를 위해 한 줄짜리 표기를 살리되, "☞ (예시) 임대보증금을
    300만원 낮출 경우 …" 같은 **전환 예시**는 임대조건이 아니다(2026-12-14 매입임대 3건).
    """
    pattern = re.compile(
        r"임대\s*보증금\s*[:：]?\s*(\d[\d,]*\s*(?:억\s*)?[\d,]*\s*만?\s*원)"
    )
    for match in pattern.finditer(text):
        head = text[max(0, match.start() - 40) : match.start()]
        tail = text[match.end() : match.end() + 16]
        if normalize.is_example_amount(head, tail):
            continue
        return _safe(match.group(1), limit=40)
    return ""


def _rent_note(text: str) -> str:
    """임대조건 안내 한 줄 — 목차(`… 임대조건 ........ 12`)·표 머리글 조각은 남기지 않는다."""
    for line in _lines(text):
        plain = _strip_bullet(_plain_sentence(line))
        if not plain.startswith("임대조건") or len(plain) < 12:
            continue
        if re.search(r"[%\d]\s*$", plain):  # `임대조건 시중 시세 60% 시중 시세 70%` 같은 표 머리글
            continue
        return plain[:220]
    return ""


def rent_facts(text: str, program: NormalizedProgram) -> dict[str, str]:
    """임대보증금·월임대료 범위와 전환 조건."""
    out: dict[str, str] = {}
    # 화면 값이 비었을 때만 — 공고문에 한 줄로 적힌 '임대보증금 …원'을 보탠다 (범위·표 값은 건드리지 않는다)
    if not (program.deposit_min and program.deposit_max):
        # 뒤에 '단위'·'전환'·'낮출 경우'가 붙거나 앞에 '(예시)'·'☞'가 붙은 금액은 임대조건이 아니라
        # 전환 설명이다 — "임대보증금 100만원 단위로 전환 가능"(2026-12-10 영암남풍),
        # "☞ (예시) 임대보증금을 300만원 낮출 경우 월임대료 8,750원 증가"(2026-12-14 매입임대 1105·1156·1157)
        single = _single_deposit(text)
        if single:
            out["deposit"] = _clean(single)
    if program.deposit_min and program.deposit_max:
        from .sources.base import krw_text

        lo, hi = krw_text(program.deposit_min), krw_text(program.deposit_max)
        out["deposit"] = lo if lo == hi else f"{lo} ~ {hi}"
    if program.rent_min and program.rent_max:
        from .sources.base import krw_text

        lo, hi = krw_text(program.rent_min), krw_text(program.rent_max)
        out["monthly"] = (lo if lo == hi else f"{lo} ~ {hi}") + " (월)"
    # 전환 문장 — 가능하면 이율(%)이 적힌 줄을 고른다. `상호전환 * 계약시점에 전환이율 변동될 수 있음`
    # 같은 표 머리글만 보여 주면 상세의 계산기 링크에 넘길 이율을 읽을 수 없다(2026-12-14).
    sentence = _conversion_with_rate(text)
    if not sentence:
        sentence = _sentence_with(text, "전환", "이율", "%")
    if not sentence:
        sentence = _sentence_with(text, "전환", "요율", "%")
    if not sentence:
        sentence = _sentence_with(text, "전환", "이율")
    if not sentence:
        sentence = _sentence_with(text, "전환보증금")
    if sentence:
        out["conversion"] = sentence
    # 공고문 표·문장에 "임대보증금" 표기가 없어도, 2차 가공 요약에 "보증금 5,500만원 · 월 62만원" 처럼
    # 적혀 있으면 그 값을 임대조건으로 쓴다 — 같은 화면에서 요약은 금액을 말하는데 '임대조건'만
    # '공고문 확인'으로 비던 문제(2026-12-12 sh-314746). 요약에 없으면 아무것도 만들지 않는다.
    if not out.get("deposit") or not out.get("monthly"):
        from .sources.base import krw_text

        deposit, rent = normalize.summary_money(program.summary or program.target or "")
        if not out.get("deposit") and deposit[0]:
            lo, hi = deposit
            out["deposit"] = krw_text(lo) if lo == hi else f"{krw_text(lo)} ~ {krw_text(hi)}"
        if not out.get("monthly") and rent[0]:
            lo, hi = rent
            out["monthly"] = (krw_text(lo) if lo == hi else f"{krw_text(lo)} ~ {krw_text(hi)}") + " (월)"
    note = _rent_note(text)
    if note:
        out["note"] = note
    return out


# 금액과 단위 사이에 낀 공백 — "24,500 만원" → "24,500만원"
_UNIT_SPACE = re.compile(r"\s+(?=[억만천원])")


def _money_text(value: object) -> str:
    """금액 표기를 다듬는다 — 같은 값이 띄어쓰기만 달라 두 값처럼 보이던 문제(2026-12-04)."""
    return _UNIT_SPACE.sub("", _clean(value))


def _amount_list(raw_values: list[str], limit: int) -> list[str]:
    """금액 후보를 값 기준으로 합치고 작은 값부터 정렬한다.

    공고문에는 같은 한도가 "24,500만원"·"24,500 만원"처럼 두 번 적히기도 한다. 글자만 보고
    비교하면 둘을 다른 값으로 보고 "24,500만원 ~ 24,500 만원 이하"처럼 같은 값 범위를 만든다.
    """
    seen: dict[str, tuple[int, str]] = {}
    for raw in raw_values:
        text = _money_text(raw)
        if not text:
            continue
        won = normalize.won(text)
        # 같은 금액이면 표기 하나만 — 숫자를 못 읽는 값은 글자로 구분하고 정렬에서는 뒤로 보낸다
        key = str(won) if won is not None else text
        seen.setdefault(key, (won if won is not None else 10**18, text))
    ordered = [text for _, text in sorted(seen.values(), key=lambda item: item[0])]
    return ordered[:limit]


def qualification(text: str) -> dict[str, str]:
    """소득·자산·자동차 기준 — 원문 문장. 숫자는 표에서 확인한 값만."""
    out: dict[str, str] = {}

    income = _income_sentence(text)
    if income:
        out["income"] = income

    # 총자산 한도는 계층마다 다르다(대학생 1억 800만 ~ 신혼부부 3억 4,500만) — 여러 개면 범위로 적는다.
    # 같은 값이 두 번 나오면 범위가 아니라 단일 기준으로 적는다.
    assets = re.findall(r"총\s*자산\s*(?:가액|기준)?[^\d]{0,20}" + _WON + r"\s*이하", text)
    asset_values = _amount_list(assets, 4)
    if len(asset_values) == 1:
        out["asset"] = f"총자산 {asset_values[0]} 이하"
    elif len(asset_values) > 1:
        out["asset"] = f"총자산 계층별 {asset_values[0]} ~ {asset_values[-1]} 이하"

    vehicles = re.findall(r"자동차\s*(?:가액)?[^\d]{0,20}" + _WON + r"\s*이하", text)
    vehicle_values = _amount_list(vehicles, 3)
    if vehicle_values:
        out["vehicle"] = (
            f"자동차 {vehicle_values[0]} 이하"
            if len(vehicle_values) == 1
            else f"자동차 {vehicle_values[0]} ~ {vehicle_values[-1]} 이하"
        )
    note = _sentence_with(text, "무주택세대")
    if note:
        out["note"] = note[:200]
    return out


def _income_sentence(text: str) -> str:
    """'전년도 도시근로자 … 70% 이하' 문장 — 계층 설명문(대학생·청년 …)이 먼저 걸리지 않게."""
    for line in _lines(text):
        plain = _plain_sentence(line)
        if "도시근로자" not in plain or ("%" not in plain and "이하" not in plain):
            continue
        if len(plain) > 160 or any(mark in plain for mark in ("㉮", "㉯", "①-", "대학생", "청년 계층")):
            continue
        return plain[:200]
    return ""


_YEAR = re.compile(r"(?:19|20)\d{2}")


def _reference_year(program: NormalizedProgram) -> int | None:
    """공고 연도 — 접수 시작일 → 마감일 → 확인일 순으로 첫 4자리 연도."""
    for value in (program.apply_start, program.apply_end, program.deadline, program.posted_at, program.updated_at):
        match = _YEAR.search(str(value or ""))
        if match:
            return int(match.group(0))
    return None


def plausible_move_in(value: str, program: NormalizedProgram) -> bool:
    """입주예정 값이 이 공고의 일정으로 볼 수 있는지 — 원문의 옛 예시·사업준공일을 걷어낸다.

    2026년 모집 공고에 "입주예정 2022.02"·"2018.04"·"2011.04"가 실린 사례(2026-12-04 이용자 체험 보고서).
    공고문 서식의 예시 문장이나 단지 사업준공일이 '입주예정월' 칸으로 들어오는 경우라, 공고 연도보다
    과거 연도만 적힌 값은 일정으로 쓰지 않는다. 연도를 못 읽는 값("미정" 등)은 그대로 둔다.
    """
    text = _safe(value)
    if not text:
        return False
    years = [int(year) for year in _YEAR.findall(text)]
    if not years:
        return True
    reference = _reference_year(program)
    if reference is None:
        return True
    return max(years) >= reference


def schedule_facts(program: NormalizedProgram) -> dict[str, str]:
    out: dict[str, str] = {}
    # 원문 표에서 라벨을 함께 잡아 온 값(`당첨자발표일 : 9999.01.01`)과 자리표시 날짜를 걷어 낸다.
    # 수집 단계(sources/*)도 schedule_value 를 쓰지만, 예전에 DB 에 들어간 extra.schedule 도
    # 이 가공을 다시 거치므로 다음 반영에서 같이 고쳐진다 (2026-12-08).
    raw = {k: normalize.schedule_value(v) for k, v in (program.extra.get("schedule") or {}).items()}
    out.update({k: v for k, v in raw.items() if v})
    if program.apply_start and program.apply_end:
        # 표의 접수 기간이 접수 시작·마감과 다른 날을 가리키면(다른 일정 칸을 집어 온 경우) 그 구간을 쓴다 (2026-12-12)
        span = f"{program.apply_start} ~ {program.apply_end}"
        aligned = normalize.aligned_period(out.get("접수") or span, program.apply_start, program.apply_end)
        if aligned:
            out["접수"] = aligned
    if program.deadline:
        out["마감"] = program.deadline
    supply = program.extra.get("supply") or {}
    move_in = _safe(supply.get("입주예정"))
    if move_in and plausible_move_in(move_in, program):
        out["입주예정"] = move_in
    return out


DOCUMENT_KEYWORDS = (
    "주민등록등본", "주민등록초본", "신분증", "주민등록증", "여권", "가족관계증명서",
    "혼인관계증명서", "재학증명서", "졸업증명서", "소득증빙", "건강보험", "원천징수",
    "사업자등록증", "청약통장", "예금잔액증명", "자동차등록증", "장애인등록증",
    "수급자증명", "차상위", "한부모가족증명", "임신진단서", "출생증명서", "서약서", "동의서",
)


_DOC_HEADING = re.compile(r"^(?:제출서류|구비서류|첨부서류|준비서류)\s*[:：|]?\s*")
_DOC_SPLIT = re.compile(r"[,、·/|]|\s{2,}")
_DOC_DELIMS = ",、·/|"


def _split_docs(plain: str) -> list[str]:
    """서류 한 줄을 칸·쉼표로 나눈다 — 괄호 안의 구분자는 나누지 않는다.

    `금융정보 등 (금융·신용·보험정보) 제공 동의서`를 그냥 나누면 `보험정보) 제공 동의서`라는
    잘린 이름이 16건에 올라갔다(2026-12-06 라이브). 괄호 깊이가 0일 때만 자른다.
    """
    parts: list[str] = []
    buf: list[str] = []
    depth = 0
    spaced = False
    for ch in plain:
        if ch in "([":
            depth += 1
        elif ch in ")]" and depth:
            depth -= 1
        if depth == 0 and ch in _DOC_DELIMS:
            parts.append("".join(buf))
            buf = []
            spaced = False
            continue
        if depth == 0 and ch.isspace():
            if spaced:  # 두 칸 이상 띄어 쓴 곳도 칸 경계
                parts.append("".join(buf))
                buf = []
                spaced = False
                continue
            spaced = True
        else:
            spaced = False
        buf.append(ch)
    parts.append("".join(buf))
    return parts

# 서류 이름으로 끝나는 말 — 표·문장에서 서류 항목만 골라내는 기준
_DOC_SUFFIX = (
    "증명서", "확인서", "등본", "초본", "사본", "신분증", "계약서", "동의서", "서약서",
    "통장", "진단서", "증명", "내역서", "영수증", "확인원", "사실증명", "가입확인서",
)


def looks_like_doc(line: str) -> bool:
    """서류 목록 한 칸으로 쓸 수 있는 짧은 말인지 — 설명문·표 머리글·불릿 조각은 뺀다."""
    plain = _strip_bullet(line).strip(" .·-")
    if not (2 <= len(plain) <= 40):
        return False
    # 기호·괄호만 남은 조각("", "(", "·")은 서류가 아니다 (2026-12-07)
    if not re.search(r"[가-힣]", plain):
        return False
    if plain.startswith(("|", "(", "[", ")", "]", ":")):
        return False
    if any(end in plain for end in ("다.", "요.", "경우", "때문", "합니다", "입니다", "제출하")):
        return False
    if plain.endswith(_DOC_SUFFIX):
        return True
    return len(plain) <= 30 and any(keyword in plain for keyword in DOCUMENT_KEYWORDS)


def _doc_items(line: str) -> list[str]:
    """한 줄에서 서류 항목을 꺼낸다.

    공고문은 서류를 표로 주기도 하고("제출서류 | 주민등록등본, 신분증"), 한 줄에 쉼표로
    몰아 주기도 한다("제출서류: 주민등록등본, 가족관계증명서"). 예전에는 '|' 가 있는 줄을
    통째로 버려서 표로 된 공고문의 준비서류가 비었다 — 칸·쉼표로 나눠 서류만 남긴다.
    """
    plain = _strip_bullet(line)
    plain = _DOC_HEADING.sub("", plain)
    items: list[str] = []
    for part in _split_docs(plain):
        candidate = part.strip().strip(" .·-")
        if looks_like_doc(candidate):
            items.append(candidate[:60])
    return items


def documents(text: str) -> list[str]:
    """제출서류 — '제출서류' 머리말 아래 목록을 먼저 보고, 없으면 서류 이름만 짧게 뽑는다.

    자격 설명문("…제출하지 않을 경우")을 서류로 올리지 않도록, 목록 줄은 짧고
    문장으로 끝나지 않는 것만 쓴다.
    """
    lines = _lines(text)
    found: list[str] = []
    # 띄어쓰기만 다른 같은 서류("제공 동의서" / "제공동의서")를 한 번만 남긴다 (2026-12-07)
    seen: set[str] = set()

    def add(items: list[str]) -> None:
        for item in items:
            key = re.sub(r"[\s·ㆍ.,]+", "", item)
            if key and key not in seen:
                seen.add(key)
                found.append(item)

    # 1) '제출서류' 머리말 — 같은 줄에 이어 적힌 서류 + 아래 20줄
    for index, line in enumerate(lines):
        plain = _strip_bullet(line)
        if plain.startswith(("제출서류", "구비서류", "첨부서류", "준비서류")):
            add(_doc_items(line))
            for candidate in lines[index + 1: index + 21]:
                add(_doc_items(candidate))
                if len(found) >= 10:
                    break
            if found:
                return found[:10]

    # 2) 머리말이 없으면 서류 이름이 들어간 짧은 줄
    for line in lines:
        add(_doc_items(line))
        if len(found) >= 10:
            break
    return found[:10]


def mistakes(text: str) -> list[str]:
    out: list[str] = []
    for line in _lines(text):
        plain = _strip_bullet(line)
        if len(plain) < 12 or len(plain) > 220:
            continue
        if any(word in plain for word in ("무효", "취소", "불이익", "제외", "부적합", "당첨 취소")):
            if plain not in out:
                out.append(plain)
        if len(out) >= 5:
            break
    return out


def checklist(program: NormalizedProgram, qual: dict[str, str], text: str) -> list[str]:
    items: list[str] = []
    if "무주택" in text:
        items.append("세대 구성원 전원이 무주택인가요? (분양권·입주권 포함)")
    if program.category in ("국민임대", "행복주택"):
        items.append("청약통장 가입 기간과 납입 횟수가 기준을 넘나요?")
    if "도시근로자" in text:
        items.append("가구원 수에 맞는 소득 기준을 넘지 않나요?")
    if qual.get("asset"):
        items.append("부동산·자동차·금융자산을 합친 총자산이 기준 이하인가요?")
    if qual.get("vehicle"):
        items.append("보유한 자동차 가액이 기준 이하인가요?")
    if "1세대 1주택" in text or "중복" in text:
        items.append("같은 기간 다른 공공임대에 중복 신청하지 않았나요?")
    if any(word in text for word in ("우선공급", "1순위", "2순위")):
        items.append("우선공급·순위 요건(거주지·연령·장애 등)에 해당하나요?")
    return list(dict.fromkeys(items))[:8]


PITFALL_RULES = (
    (
        ("중복", "무효"),
        "같은 기간 중복 신청은 전부 무효",
        "1세대 1주택 원칙이라 같은 기간 다른 공공임대에 함께 신청하면 모두 무효 처리될 수 있어요. 접수 전에 다른 공고에 넣었는지 확인하세요.",
    ),
    (
        ("사회보장정보시스템",),
        "소득·자산은 당첨 뒤에 검증돼요",
        "신청 때 적은 소득·자산을 사회보장정보시스템으로 다시 확인합니다. 기준을 넘으면 당첨이 취소될 수 있어요.",
    ),
    (
        ("청약통장",),
        "청약통장 순위·납입 횟수 확인",
        "국민임대 등은 청약통장 순위(가입 기간·납입 횟수)로 당첨자를 정합니다. 통장 순위확인서를 미리 발급해 확인하세요.",
    ),
    (
        ("예비입주자",),
        "예비입주자는 바로 입주가 아니에요",
        "예비 순번을 받아도 앞선 신청자가 계약하면 차례가 돌아오지 않을 수 있습니다. 순위와 유효기간을 함께 보세요.",
    ),
    (
        ("불법", "전대"),
        "불법 전대·양도는 재입주 제한",
        "과거 불법양도·전대 이력이 있으면 4년간 공공임대 신청이 제한됩니다.",
    ),
    (
        ("서류", "미제출"),
        "기한 안에 서류를 내지 않으면 탈락",
        "서류제출 대상자로 뽑혀도 기한 안에 서류를 내지 않으면 당첨이 취소됩니다. 제출 기간과 방법을 달력에 적어 두세요.",
    ),
)


def tidy_mistakes(values: object, *, limit: int = 250) -> list[str]:
    """놓치기 쉬운 점(확인 포인트) 한 줄씩 다듬기 (2026-12-15).

    - 상호전환 **예시** 문장("300만원을 더 내면 월 15,000원이 줄어듭니다")은 걷어 낸다
    - 남은 글은 문장 경계에서 자른다 — 글자 수로 중간을 끊지 않는다
    화면은 이 값을 함정 한 줄로 그리므로, 잘린 꼴로 저장해 두면 화면이 다시 자를 수밖에 없다.
    """
    out: list[str] = []
    for value in values if isinstance(values, (list, tuple)) else []:
        kept = normalize.strip_transition_example_sentences(value)
        text = normalize.fit_sentences(kept, limit, overflow=0) if kept else ""
        if text and text not in out:
            out.append(text)
        if len(out) >= 5:
            break
    return out


def tidy_pitfalls(values: object, *, title: int = 80, detail: int = 220) -> list[dict[str, str]]:
    """함정·탈락 사유 항목 다듬기 — 전환 예시 문장 제거 + 문장 경계 자르기 (2026-12-15).

    AI 가 쓴 제목·설명이 길면 화면이 글자 수로 잘라 문장 중간이 끊겼다. 남는 칸(evidence)은 건드리지 않는다.
    """
    out: list[dict[str, str]] = []
    for value in values if isinstance(values, (list, tuple)) else []:
        item = {"title": value} if isinstance(value, str) else dict(value) if isinstance(value, dict) else None
        if item is None:
            continue
        cleaned: dict[str, str] = {}
        for key, size in (("title", title), ("detail", detail)):
            text = normalize.fit_sentences(normalize.strip_transition_example_sentences(_clean(item.get(key))), size, overflow=0)
            if text:
                cleaned[key] = text
        if "title" not in cleaned:
            continue
        if item.get("evidence"):
            cleaned["evidence"] = _clean(item.get("evidence"))
        out.append(cleaned)
        if len(out) >= 3:
            break
    return out


def pitfalls(text: str) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for keywords, title, detail in PITFALL_RULES:
        if not all(word in text for word in keywords):
            continue
        evidence = _sentence_with(text, *keywords, limit=140)
        out.append({"title": title, "detail": detail, "evidence": evidence} if evidence else {"title": title, "detail": detail})
        if len(out) >= 3:
            break
    if len(out) < 3 and "입주자모집공고일" in text:
        out.append(
            {
                "title": "기준일은 공고일이에요",
                "detail": "무주택·나이·혼인 기간 같은 자격은 공고일 기준으로 판단합니다. 공고일 이후에 바뀐 상황은 반영되지 않아요.",
            }
        )
    if len(out) < 3 and "소인" in text:
        out.append(
            {
                "title": "우편은 소인일 기준",
                "detail": "우편 접수는 도착일이 아니라 우체국 소인일로 판단합니다. 마지막 날 소인을 놓치면 접수되지 않아요.",
            }
        )
    return out[:3]


def forms(program: NormalizedProgram) -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in program.attachments:
        name = _clean(item.get("name"))
        url = _clean(item.get("url"))
        if not name or not url.startswith("https://") or url in seen:
            continue
        if name.strip().lower() in _PLACEHOLDER and not any(name.lower().endswith(ext) for ext in _FORM_EXT):
            continue
        seen.add(url)
        out.append({"name": name[:100], "url": url})
        if len(out) >= 8:
            break
    return out


def _exact_won(value: int) -> str:
    """표에서 옮긴 금액 → '2,509,000원' (만원 단위로 반올림하지 않는다)."""
    return f"{value:,}원"


def quick_facts(program: NormalizedProgram, rent: dict[str, str], when: dict[str, str]) -> dict[str, str]:
    who = program.target or _first_match(program.attachment_text, r"신청자격\s*[:：]?\s*([^.\n]{5,120})")
    # 공고문에 보증금 한 줄만 있고 월임대료 범위가 없을 수 있다 — 없는 칸으로 KeyError 가 나 수집이 통째로 멈추던 문제(2026-12-10)
    amount = program.amount or ""
    if not amount and rent.get("deposit"):
        amount = f"보증금 {rent['deposit']}"
        monthly = (rent.get("monthly") or "").replace(" (월)", "").strip()
        if monthly:
            amount += f" · 월 {monthly}"
    period = when.get("접수") or (f"{program.apply_start} ~ {program.apply_end}" if program.apply_start else "")
    where = program.apply_method or ""
    return {k: v for k, v in {"who": who, "amount": amount, "when": period, "where": where}.items() if v}


def refine_program(program: NormalizedProgram) -> dict[str, Any]:
    """공고 하나 → {guide, pitfalls, checklist_docs}. 값이 없으면 그 칸은 비운다."""
    text = "\n".join(part for part in (program.attachment_text, program.summary, program.target) if part)
    rent = rent_facts(text, program)
    qual = qualification(text)
    when = schedule_facts(program)
    # 주택형별 표·단지 위치 — 공고문(PDF·HWP)을 열지 않아도 보증금·월세를 볼 수 있게 (2026-12-04)
    unit_rows = unit_tables.parse_units(text)
    location = unit_tables.parse_location(text)
    if unit_rows and not rent.get("deposit"):
        # 범위가 비었으면 표의 최소~최대를 범위로 쓴다 (정렬된 값만 들어 있다)
        deposits = sorted(int(row["deposit"].replace(",", "").replace("원", "")) for row in unit_rows if row.get("deposit"))
        monthly = sorted(int(row["monthly"].replace(",", "").replace("원", "")) for row in unit_rows if row.get("monthly"))
        # 표에 적힌 금액은 원 단위 그대로 쓴다 — '250만원'으로 반올림하면 2,509,000원이 2,500,000원이 된다(2026-12-10 영암남풍)
        if deposits:
            rent["deposit"] = _exact_won(deposits[0]) if deposits[0] == deposits[-1] else f"{_exact_won(deposits[0])} ~ {_exact_won(deposits[-1])}"
        if monthly:
            rent["monthly"] = (f"{monthly[0]:,}원" if monthly[0] == monthly[-1] else f"{_exact_won(monthly[0])} ~ {_exact_won(monthly[-1])}") + " (월)"
    guide: dict[str, Any] = {
        "quick": quick_facts(program, rent, when),
        "rent": rent,
        "units": unit_rows,
        "location": location,
        "qualification": qual,
        "schedule": when,
        "checklist": checklist(program, qual, text),
        "documents": documents(text),
        "mistakes": tidy_mistakes(mistakes(text)),
        "forms": forms(program),
        "checklist_mode": "all",
    }
    # 표 행 조각(`… 이하이고 | 북한이탈주민등록확인서 | X | 시·군·구청`)이 해설 값에 섞이지 않게
    # 모든 문자열을 표 칸 경계에서 자른다 — 2026-12-05 37건 점검(12건 혼입)
    guide = quality.clean_guide(guide)
    guide = {k: v for k, v in guide.items() if v not in ({}, [], None, "")}
    if isinstance(guide.get("quick"), dict) and len(guide["quick"]) < 3:
        guide.pop("quick", None)
    return {
        "guide": guide,
        "pitfalls": tidy_pitfalls(quality.clean_guide(pitfalls(text))),
        "checklist_docs": guide.get("documents", []),
    }


def columns_from_guide(guide: dict[str, Any]) -> dict[str, Any]:
    """AI 가 쓴 해설 → home_programs 의 개별 컬럼(ai_refine.apply 가 home_apply_refined 에 싣는다).

    함정 TOP3 는 guide 가 아니라 pitfalls 컬럼, 준비서류는 checklist_docs 컬럼에도 들어간다 — refine_program 과 같은 모양.
    """
    out: dict[str, Any] = {
        "guide": {key: value for key, value in guide.items() if key != "pitfalls"},
        "checklist_docs": list(guide.get("documents") or []),
    }
    if "pitfalls" in guide:
        out["pitfalls"] = list(guide["pitfalls"])
    return out


def apply_refined(program: NormalizedProgram, refined: dict[str, Any]) -> NormalizedProgram:
    """가공 결과를 프로그램에 다시 채운다 — 요약·대상·금액이 비었을 때만 원문에서 보강."""
    guide = refined.get("guide") or {}
    program.extra = dict(program.extra or {})
    program.extra["guide"] = guide
    program.extra["pitfalls"] = refined.get("pitfalls") or []
    # 원문 JS 조각이 요약으로 굳어 있으면 비운다 — 화면 카드·검색 설명에 코드가 실리지 않게
    if normalize.looks_like_script(program.summary):
        program.summary = ""
    # 앞머리의 상투 안내문("□ LH에서는 마이홈센터…")만 떼고 뒤 문장은 살린다 (2026-12-12)
    program.summary = normalize.strip_boilerplate_lead(program.summary)
    # 카드 요약이 상투 안내문(“19.9.27일 이후 …”)이면 대상·공고문 첫 유용한 문장으로 바꾼다 (2026-12-04)
    if not program.summary or normalize.is_boilerplate_summary(program.summary):
        program.summary = (program.target or "").strip()[:140] or normalize.first_useful_sentence(program.attachment_text)
    if not program.target and guide.get("quick", {}).get("who"):
        program.target = guide["quick"]["who"]
    if not program.summary and program.attachment_text:
        program.summary = normalize.split_sentences(program.attachment_text, 1)[0] if normalize.split_sentences(program.attachment_text, 1) else program.name
    return program
