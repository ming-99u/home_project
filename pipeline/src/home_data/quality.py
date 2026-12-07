"""공고 가공 결과의 표시 가드 — 첨부 원문 덤프·표 행 조각이 화면에 나가지 않게.

공고문(PDF·HWP)을 글자로 풀면 표가 `셀 | 셀 | 셀` 한 줄로 붙어 나오고, 문단 구분 없이 8,000자가
이어지기도 한다. 2026-12-05 37건 점검에서 소득·자격 문장 뒤에 서류 표 행
(`… 충족한 자 | 북한이탈주민등록확인서 | X | 시·군·구청`)이 인라인으로 붙은 글이 12건이었다.

값을 새로 만들지 않는다 — 표 칸 경계에서 자르고, 덤프 모양 본문은 요약으로 되돌린다.

  * `clean_text`  한 문자열 → 표 칸 경계(`|`)에서 자른 문장
  * `clean_guide` 해설(dict/list) 안의 모든 문자열에 clean_text (깊은 복사)
  * `body_problems` 본문이 덤프인가 (한 문단 800자↑ · 목차 점선 · 쪽 번호 · 파일명 머리)
  * `check`       AI 가 쓴 해설을 공개해도 되는가 — 고치지 않고 문제 목록만 돌려준다 (ai_refine.build_guide)
"""

from __future__ import annotations

import re
from typing import Any

from . import normalize

DUMP_PARAGRAPH_CHARS = 800

_TABLE_CELL = re.compile(r"\s*\|\s*")
_DOTS = re.compile(r"(?:[·ㆍ‧•]\s*){3,}")
_PAGE_MARK = re.compile(r"(?m)^\s*-\s*\d{1,4}\s*-\s*$")
_FILE_NAME = re.compile(r"\[[^\]\n]{0,120}\.(?:hwp|hwpx|hml|pdf|docx?|xlsx?|pptx?)\]", re.I)
_TAGS = re.compile(r"<[^>]+>")
_SPACES = re.compile(r"\s+")


def clean_text(value: str, *, min_chars: int = 8) -> str:
    """표 행이면 첫 칸만 — `… 이하이고 | 북한이탈주민등록확인서 | X | 시·군·구청` → `… 이하이고`.

    표가 아닌 문장은 그대로 둔다. 첫 칸이 너무 짧으면(표 머리) 빈 문자열.
    """
    text = str(value or "")
    if "|" not in text:
        return text
    first = _TABLE_CELL.split(text)[0].strip()
    return first if len(first) >= min_chars else ""


def clean_guide(value: Any) -> Any:
    """해설·목록 안의 문자열을 모두 clean_text 로 — 중첩 dict/list 도 따라간다."""
    if isinstance(value, str):
        return clean_text(value)
    if isinstance(value, list):
        return [item for item in (clean_guide(item) for item in value) if item not in ("", None, [], {})]
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for key, item in value.items():
            cleaned = clean_guide(item)
            if cleaned in ("", None, [], {}):
                continue
            out[key] = cleaned
        return out
    return value


def body_problems(body: str | None) -> list[str]:
    """본문(HTML 또는 글)이 첨부 원문 덤프인가 — 문제 목록(없으면 빈 목록)."""
    raw = str(body or "")
    if not raw.strip():
        return []
    problems: list[str] = []
    plain = _TAGS.sub("\n", raw)
    paragraphs = [part.strip() for part in plain.split("\n") if part.strip()]
    longest = max((len(_SPACES.sub(" ", part)) for part in paragraphs), default=0)
    if longest >= DUMP_PARAGRAPH_CHARS:
        problems.append(f"본문 한 문단이 {longest}자 (최대 {DUMP_PARAGRAPH_CHARS}자) — 첨부 원문 덤프")
    if _DOTS.search(plain):
        problems.append("본문에 목차 점선(····)이 남아 있음")
    if _PAGE_MARK.search(plain):
        problems.append("본문에 쪽 번호(- 12 -)가 남아 있음")
    header = _FILE_NAME.search(plain)
    if header:
        problems.append(f"본문에 첨부 파일명({header.group(0)[:40]})이 남아 있음")
    return problems


# ── 공개 검사 (AI 2차 가공) ─────────────────────────────────
# 규칙 가공이 지키는 것(표 조각 `|`·코드 조각 금지, 상단 요약 3칸 — refine.refine_program)과
# 화면이 받는 개수·길이(web/lib/program-guide.ts parseGuide · detail-blocks.ts)를 그대로 본다.
# 여기서는 고치지 않는다 — 넘으면 잘라 내지 않고 문제로 돌려줘서 반려 사유로 남긴다.
QUICK_KEYS = ("who", "amount", "when", "where")
MIN_QUICK = 3
QUICK_ITEM_MAX = 200
QUALIFICATION_KEYS = ("income", "asset", "vehicle", "note")
QUALIFICATION_ITEM_MAX = 400
LIST_LIMITS = {"checklist": (8, 150), "documents": (10, 120), "mistakes": (5, 250)}  # 칸: (최대 개수, 한 항목 글자 수)
PITFALLS_MAX = 3
PITFALL_LIMITS = {"title": 80, "detail": 220}
FAQ_MAX = 10
FAQ_LIMITS = {"q": 120, "a": 600}

_MARKUP = re.compile(r"<[a-zA-Z/!]")


def _text_problem(label: str, value: Any, limit: int) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return f"{label} 이(가) 글자가 아니거나 비어 있음"
    if len(value) > limit:
        return f"{label} 이(가) {len(value)}자 (최대 {limit}자)"
    if _MARKUP.search(value) or "**" in value:
        return f"{label} 에 HTML·마크다운 기호"
    if clean_text(value) != value:
        return f"{label} 에 표 조각(|)"
    if normalize.looks_like_script(value):
        return f"{label} 에 코드 조각"
    return None


def _dict_problems(label: str, value: Any, keys: tuple[str, ...], limit: int) -> list[str]:
    if not isinstance(value, dict):
        return [f"{label} 은(는) 객체여야 함"]
    unknown = sorted(set(value) - set(keys))
    if unknown:
        return [f"{label} 에 모르는 칸: {', '.join(unknown)}"]
    return [found for key in keys if key in value and (found := _text_problem(f"{label}.{key}", value[key], limit))]


def _rows_problems(label: str, value: Any, max_items: int, limits: dict[str, int]) -> list[str]:
    """{칸: 글자} 객체의 배열 — 첫 칸은 꼭 있어야 하고, 나머지는 있으면 본다."""
    if not isinstance(value, list) or len(value) > max_items:
        return [f"{label} 은(는) 최대 {max_items}개 배열이어야 함"]
    problems: list[str] = []
    required = next(iter(limits))
    for item in value:
        if not isinstance(item, dict) or required not in item:
            problems.append(f"{label} 항목에 {required} 가 없음")
            continue
        problems.extend(
            found for key, limit in limits.items() if key in item and (found := _text_problem(f"{label}.{key}", item[key], limit))
        )
    return problems


def check(guide: dict[str, Any] | None) -> list[str]:
    """AI 가 쓴 해설(초안 위에 얹은 뒤)을 공개 기준으로 본다 → 문제 목록(없으면 공개 가능)."""
    guide = guide if isinstance(guide, dict) else {}
    quick = guide.get("quick") if isinstance(guide.get("quick"), dict) else {}
    problems = _dict_problems("quick", quick, QUICK_KEYS, QUICK_ITEM_MAX)
    if len([key for key in QUICK_KEYS if str(quick.get(key) or "").strip()]) < MIN_QUICK:
        problems.append(f"상단 요약(quick)이 누가·얼마·언제·어디서 중 {MIN_QUICK}칸 미만")
    if "qualification" in guide:
        problems.extend(_dict_problems("qualification", guide["qualification"], QUALIFICATION_KEYS, QUALIFICATION_ITEM_MAX))
    for key, (max_items, limit) in LIST_LIMITS.items():
        if key not in guide:
            continue
        items = guide[key]
        if not isinstance(items, list) or len(items) > max_items:
            problems.append(f"{key} 은(는) 최대 {max_items}개 배열이어야 함")
            continue
        problems.extend(found for item in items if (found := _text_problem(key, item, limit)))
    if "pitfalls" in guide:
        problems.extend(_rows_problems("pitfalls", guide["pitfalls"], PITFALLS_MAX, PITFALL_LIMITS))
    if "faq" in guide:
        problems.extend(_rows_problems("faq", guide["faq"], FAQ_MAX, FAQ_LIMITS))
    return problems[:12]
