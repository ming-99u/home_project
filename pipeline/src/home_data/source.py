"""원문 전문을 조각으로 나눠 읽기 — 조각(part)·확인표(receipt)·전문 표시(full).

AI 는 긴 공고문을 한 번에 못 읽는다. 원문은 자르지 않고 DB 에 두고, 읽을 때만 조각으로 끊는다.
조각마다 확인표가 있어, 저장할 때(ai_refine.apply) 모든 조각을 순서대로 읽었는지 확인한다.

교원모아·공공임대모아·비즈모아가 같은 이름·같은 동작으로 쓴다. 다른 모듈에 기대지 않는다.
"""

from __future__ import annotations

import hashlib
from typing import Any

PART_CHARS = 15_000


def split(text: str) -> list[str]:
    """줄 경계에서 PART_CHARS 이하 조각으로 나눈다. 한 줄이 더 길면 그 줄만 강제로 자른다.

    글자를 버리지 않는다 — 조각을 이어 붙이면 원문과 같다. 본문이 없으면 조각도 없다.
    """
    if not (text or "").strip():
        return []
    parts: list[str] = []
    current = ""
    for line in text.splitlines(keepends=True):
        while len(line) > PART_CHARS:
            if current:
                parts.append(current)
                current = ""
            parts.append(line[:PART_CHARS])
            line = line[PART_CHARS:]
        if len(current) + len(line) > PART_CHARS:
            parts.append(current)
            current = ""
        current += line
    if current:
        parts.append(current)
    return parts


def receipt(program_id: str, n: int, text: str) -> str:
    """조각 확인표 — 그 글의 n번째 조각 본문을 받아야만 알 수 있는 값."""
    return hashlib.sha256(f"{program_id}\n{n}\n{text}".encode()).hexdigest()[:10]


def parts(program_id: str, text: str) -> list[dict[str, Any]]:
    """[{"n": 1, "receipt": "…", "text": "…"}, …] — n 은 1부터."""
    return [{"n": n, "receipt": receipt(program_id, n, part), "text": part} for n, part in enumerate(split(text), 1)]


def info(text: str, meta: list[dict[str, Any]]) -> dict[str, Any]:
    """AI 에게 알려 주는 원문 정보 — 글자 수·조각 수·파일별 결과(못 읽은 파일 포함)·잘림 여부."""
    files: list[dict[str, Any]] = []
    for item in meta or []:
        entry: dict[str, Any] = {
            "name": str(item.get("name") or ""),
            "chars": int(item.get("chars") or 0),
            "ok": bool(item.get("ok")),
        }
        warning = item.get("warning") or item.get("error")
        if warning:
            entry["warning"] = str(warning)
        files.append(entry)
    return {
        "chars": len(text or ""),
        "parts": len(split(text)),
        "files": files,
        # 상한에 걸렸거나, 옛 한도(4만 자·파일 3개)로 읽어 뒤가 잘렸을 수 있는 원문
        "truncated": any(item.get("truncated") or not item.get("full") for item in meta or []),
    }


def is_full(row: dict[str, Any]) -> bool:
    """전문이 채워진 글인가 — 읽은 첨부가 없거나, attachment_meta 의 모든 항목이 full=true."""
    return all(item.get("full") for item in row.get("attachment_meta") or [])
