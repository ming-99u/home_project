"""수집 소스 목록 — 실제로 200 OK 와 첨부 본문 추출까지 확인한 곳만 등록한다.

확인일: 2026-11-30 (목록 → 상세 → 첨부 내려받기 → HWP/PDF 텍스트 추출)

| 코드 | 공사 | 목록 | 확인 결과 |
|---|---|---|---|
| `lh` | 한국토지주택공사 | LH청약플러스 임대주택 공고 | 공고 50건 · PDF 625KB · 50,266자 |
| `sh` | 서울주택도시개발공사 | SH 주택임대·장기안심 공고 | 공고 10건 · PDF 1.0MB · 34,327자 |
| `gh` | 경기주택도시공사 | GH 임대주택 청약공고 | 공고 10건 · HWP 1.15MB · 60,001자 |

빈 게시판·구조가 바뀐 사이트가 있어도 다른 소스 수집은 계속된다(`pipeline.collect` 가 소스별로 격리).
새 공사를 붙일 때는 `Source` 하나를 만들어 `SOURCES` 에 넣으면 된다.
"""

from __future__ import annotations

from typing import Protocol

from ..models import NormalizedProgram
from .base import Attachment, Detail, ListEntry
from .gh import GhSource
from .lh import LhSource
from .sh import ShSource


class Source(Protocol):
    """공사 하나를 수집하는 어댑터의 최소 인터페이스."""

    code: str
    agency: str
    label: str

    def list(self, **kwargs: object) -> list[ListEntry]: ...

    def detail(self, entry: ListEntry) -> Detail: ...

    def to_program(self, entry: ListEntry, detail: Detail) -> NormalizedProgram: ...


SOURCES: dict[str, type] = {
    "lh": LhSource,
    "sh": ShSource,
    "gh": GhSource,
}

# 화면 필터와 같은 공사 코드 — web/lib/regions.ts 의 AGENCIES 와 같다
AGENCIES = ("LH", "SH", "GH")


def adapter(code: str, *, timeout: float = 40) -> Source:
    try:
        factory = SOURCES[code]
    except KeyError as error:
        raise KeyError(f"모르는 소스입니다: {code} (가능: {', '.join(SOURCES)})") from error
    return factory(timeout=timeout)


def list_sources() -> list[dict[str, str]]:
    out: list[dict[str, str]] = []
    for code, factory in SOURCES.items():
        instance = factory()
        out.append({"code": code, "agency": instance.agency, "label": instance.label})
    return out


__all__ = [
    "AGENCIES",
    "SOURCES",
    "Attachment",
    "Detail",
    "ListEntry",
    "Source",
    "adapter",
    "list_sources",
]
