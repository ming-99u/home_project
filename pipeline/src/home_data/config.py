"""환경변수 — 키는 이 모듈을 통해서만 읽고, 오류 메시지에 값을 넣지 않는다."""

from __future__ import annotations

import os

MISSING = (
    "환경변수 {name} 이(가) 없습니다. GitHub Actions 에서는 Settings → Secrets and variables → Actions 에 넣고, "
    "로컬에서는 .env(커밋 금지)나 셸 환경변수로 넣으세요."
)


def get(name: str, default: str | None = None) -> str | None:
    value = os.environ.get(name, default)
    if value is not None:
        value = value.strip()
    return value or default


def require(name: str) -> str:
    value = get(name)
    if not value:
        raise RuntimeError(MISSING.format(name=name))
    return value


def mask(name: str) -> str:
    """로그에 남겨도 되는 형태 — 앞 2자만."""
    value = get(name) or ""
    return (value[:2] + "***") if value else "(없음)"
