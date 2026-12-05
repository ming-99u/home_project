"""공고 가공 결과의 표시 가드 — 첨부 원문 덤프·표 행 조각이 화면에 나가지 않게.

공고문(PDF·HWP)을 글자로 풀면 표가 `셀 | 셀 | 셀` 한 줄로 붙어 나오고, 문단 구분 없이 8,000자가
이어지기도 한다. 2026-12-05 37건 점검에서 소득·자격 문장 뒤에 서류 표 행
(`… 충족한 자 | 북한이탈주민등록확인서 | X | 시·군·구청`)이 인라인으로 붙은 글이 12건이었다.

값을 새로 만들지 않는다 — 표 칸 경계에서 자르고, 덤프 모양 본문은 요약으로 되돌린다.

  * `clean_text`  한 문자열 → 표 칸 경계(`|`)에서 자른 문장
  * `clean_guide` 해설(dict/list) 안의 모든 문자열에 clean_text (깊은 복사)
  * `body_problems` 본문이 덤프인가 (한 문단 800자↑ · 목차 점선 · 쪽 번호 · 파일명 머리)
"""

from __future__ import annotations

import re
from typing import Any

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
