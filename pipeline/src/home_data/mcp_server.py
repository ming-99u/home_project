"""home-data MCP 서버 (stdio) — Claude 가 AI 2차 가공을 할 때 쓴다.

도구는 ai_refine 의 함수를 그대로 부른다. 피클이 쓰는 `ai-export`·`ai-apply` 와 같은 함수라서 결과가 같다.
가공 판단(고를 글·검사·공개 조건)은 여기 넣지 않는다 — ai_refine.py 를 고친다.

  pip install "mcp>=2.3,<3"   # 이 서버만 쓰는 의존성 (수집·CI 에는 필요 없다)
  SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… PYTHONPATH=src python -m home_data mcp
"""

from __future__ import annotations

from mcp.server.mcpserver import MCPServer

from . import ai_refine
from .supabase import Supabase, SupabaseError

mcp = MCPServer(
    "home-data",
    instructions=(
        "공공임대모아 AI 2차 가공. refine_next 로 가공할 글·규칙(rules)·출력 모양(spec)·규칙 초안(draft)을 받고, "
        "글마다 원문 조각(source_parts)을 끝까지 읽은 뒤(본문이 없는 조각은 refine_source 로 받는다) 해설을 써서 "
        "읽은 조각의 확인표(receipts)와 함께 refine_save 로 저장한다. 검사를 통과한 새 글만 공개된다. "
        "수집은 GitHub Actions(daily-collect)가 한다."
    ),
)


def _db() -> Supabase:
    db = Supabase.from_env()
    if db is None:
        raise SupabaseError("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 없습니다.")
    return db


@mcp.tool()
def refine_next(limit: int = 10, budget_chars: int = ai_refine.BUDGET_CHARS) -> dict:
    """AI 가 가공할 글 묶음 — 새 글(new) → 원문이 바뀐 글(changed) → 규칙 해설만 있는 공개 글(upgrade) 순서.

    결과의 rules(운영자 규칙)와 spec(출력 모양)을 따르고, items[].draft(규칙 초안)를 고쳐 쓴다.
    원문은 items[].source_parts 조각으로 온다 — 본문(text)이 없는 조각은 refine_source 로 받아 끝까지 읽는다.
    budget_chars 는 한 묶음에 싣는 원문 글자 수 예산이다(줄이면 묶음이 작아진다).
    """
    return ai_refine.queue(_db(), limit=limit, budget_chars=budget_chars, inline_chars=ai_refine.INLINE_CHARS)


@mcp.tool()
def refine_source(id: str, part: int) -> dict:
    """원문 조각 하나 — {id, n, of, receipt, text}. 읽은 조각의 receipt 를 순서대로 모아 refine_save 의 receipts 에 넣는다."""
    return ai_refine.source_part(_db(), id, part)


@mcp.tool()
def refine_save(items: list[dict] | None = None, skipped: list[dict] | None = None, dry_run: bool = False) -> dict:
    """AI 가 쓴 해설을 검사·반영한다. 통과한 새 글은 공개된다. 올리지 않을 글은 skipped 로 보낸다.

    items: [{id, content_hash, receipts:[…], guide:{…}, summary?}] · skipped: [{id, content_hash, reason}]
    """
    return ai_refine.apply(_db(), {"items": items or [], "skipped": skipped or []}, dry_run=dry_run)


def main() -> None:
    mcp.run()


if __name__ == "__main__":
    main()
