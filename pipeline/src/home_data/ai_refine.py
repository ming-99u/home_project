"""AI 2차 가공 — 피클(대기열 JSON)과 Claude(MCP)가 **같이 쓰는 한 곳**.

  queue(db)           가공할 글 + 규칙 + 초안   → 피클: `ai-export` 가 파일로 / Claude: MCP `refine_next`
  apply(db, payload)  AI 가 쓴 해설 검사·반영·공개 ← 피클: `ai-apply` 가 파일에서 / Claude: MCP `refine_save`

두 경로는 이 두 함수만 부른다. 고를 글·규칙·검사·공개 조건을 고칠 때는 **여기만** 고치면 양쪽이 같이 바뀐다
(cli.py·mcp_server.py 에 가공 판단을 넣지 않는다 — tests/test_ai_refine.py 가 지킨다).

새 글은 수집 때 status='pending'(화면에 안 나온다)으로 들어가고, AI 가 쓴 해설이 공개 검사(quality.check)를
통과해야 'published' 가 된다. 규칙으로 만든 해설(refine.py)은 AI 가 읽는 초안(draft)이다.
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from . import indexnow, pipeline, quality, refine
from .pipeline import AI, PENDING_STATUS, SKIPPED_STATUS

QUEUE_SCHEMA = "home-data/refine-queue@1"
READY_SCHEMA = "home-data/refined-ready@1"
VISIBLE = ("published", "draft")

# AI 가 쓰는 칸 — 글로 풀어 쓰는 칸만. 그 밖의 칸은 초안(기계가 공고문에서 읽은 값)을 그대로 둔다:
# 임대조건 rent · 주택형별 표 units · 단지 주소 location · 일정 schedule · 서식 링크 forms.
# 숫자 표를 AI 가 다시 옮겨 적다 틀리면 보증금·월세가 틀린 채 공개된다(units.py·normalize.py 가 읽은 값을 쓴다).
AI_KEYS = ("quick", "qualification", "checklist", "documents", "mistakes", "pitfalls", "faq")

SPEC = """\
글마다 아래 모양으로 돌려준다. id·content_hash 는 받은 값을 그대로 단다(그사이 원문이 바뀐 글을 덮어쓰지 않게).

  {"id": "...", "content_hash": "...", "summary": "(선택) 목록 카드에 나가는 2~3문장 요약",
   "guide": {
     "quick": {"who": "누가", "amount": "보증금·월세", "when": "언제", "where": "어디서 신청"},  // 3칸 이상, 칸마다 200자 이내
     "qualification": {"income": "소득 기준", "asset": "총자산 기준", "vehicle": "자동차 기준", "note": "무주택 등"},
     "checklist": ["자격 확인 질문 — 모두 해당해야 하는 조건만 …"],   // 최대 8
     "documents": ["준비서류 이름 …"],                              // 최대 10
     "mistakes": ["놓치기 쉬운 점 …"],                              // 최대 5
     "pitfalls": [{"title": "함정 한 줄", "detail": "왜 탈락하는지·어떻게 피하는지", "evidence": "(선택) 원문 근거 문장"}],  // 최대 3
     "faq": [{"q": "…", "a": "…"}]                                 // 최대 10
   }}

- guide 에는 위 칸만 쓴다. 안 쓴 칸은 초안(draft) 값이 그대로 남는다.
- 임대조건(rent)·주택형별 표(units)·단지 주소(location)·일정(schedule)·서식(forms)은 쓰지 않는다 — 공고문에서 기계가 읽은 값을 쓴다.
  quick.amount·qualification 의 금액·퍼센트는 원문(attachment_text)·초안에 적힌 숫자 그대로 옮긴다(계산해서 바꾸지 않는다).
- 원문(attachment_text·첨부 파일·url)에 없는 값은 만들지 않는다 — 없는 자격·서류·일정을 지어내지 않는다.
- HTML·마크다운·표 조각(`|`)을 쓰지 않는다.
- 올리지 않을 글(주거 공고가 아닌 글·원문을 읽을 수 없는 글)은 items 대신
  skipped 에 {"id", "content_hash", "reason"} 으로 보낸다.
- 검사(quick 3칸 이상·개수·길이·HTML·표 조각 금지)는 quality.check 다. 못 미치면 반영되지 않고
  결과의 rejected 에 이유가 남는다.
"""


def _now() -> dt.datetime:
    return dt.datetime.now(dt.UTC)


# ── 무엇을 가공할지 ─────────────────────────────────────────
def reason(state: dict[str, Any], *, today: dt.date | None = None) -> str | None:
    """이 글이 AI 가공 대기인 이유 — new(새 글) · changed(AI 가 쓴 뒤 원문이 바뀜) · upgrade(규칙 해설만 있는 공개 글)."""
    status = str(state.get("status") or "")
    if status == PENDING_STATUS:
        # 이미 마감된 글은 공개할 일이 없다
        return None if pipeline.is_closed_notice(state.get("apply_end") or state.get("deadline"), today=today) else "new"
    if status not in VISIBLE:
        return None
    if state.get("refined_by") != AI:
        return "upgrade"
    same = str(state.get("ai_content_hash") or "") == str(state.get("content_hash") or "") and str(
        state.get("ai_attachment_hash") or ""
    ) == str(state.get("attachment_hash") or "")
    return None if same else "changed"


_ORDER = {"new": 0, "changed": 1, "upgrade": 2}


def pick(states: list[dict[str, Any]], limit: int, *, today: dt.date | None = None) -> list[tuple[dict[str, Any], str]]:
    """새 글 → 원문이 바뀐 글 → 기존 공개 글 순서, 그 안에서는 조회수 많은 것부터."""
    found = [(state, why) for state in states if (why := reason(state, today=today))]
    found.sort(key=lambda pair: (_ORDER[pair[1]], -int(pair[0].get("views") or 0), str(pair[0].get("id"))))
    return found[:limit] if limit else found


def queue_item(row: dict[str, Any], why: str) -> dict[str, Any]:
    # 초안은 AI 가 돌려줄 guide 와 같은 모양 — 함정 TOP3 는 pitfalls 컬럼에 있어 여기서 합친다
    draft = {**dict(row.get("guide") or {}), "pitfalls": row.get("pitfalls") or []}
    return {
        "id": row.get("id"),
        "content_hash": row.get("content_hash") or "",
        "reason": why,
        "name": row.get("name") or "",
        "url": row.get("url") or "",
        "category": row.get("category") or "",
        "region": row.get("region") or "",
        "district": row.get("district") or "",
        "complex_name": row.get("complex_name") or "",
        "provider": row.get("provider_name") or "",
        "posted_at": row.get("posted_at") or "",
        "apply_start": row.get("apply_start") or "",
        "apply_end": row.get("apply_end") or "",
        "target": row.get("target") or "",
        "amount": row.get("amount") or "",
        "summary": row.get("summary") or "",
        "attachment_text": row.get("attachment_text") or "",
        "attachments": row.get("attachments") or [],
        "draft": draft,
    }


def queue(db: Any, *, limit: int = 20, today: dt.date | None = None) -> dict[str, Any]:
    """AI 가 가공할 글 묶음. 규칙(home_refine_rules 현재 행)은 부를 때마다 새로 읽는다."""
    found = pick(db.program_states(), 0, today=today)
    chosen = found[:limit] if limit else found
    rows = {str(row.get("id")): row for row in db.programs_by_ids([str(state["id"]) for state, _ in chosen])}
    current = db.refine_rules() or {}
    counts = {key: sum(1 for _, why in found if why == key) for key in _ORDER}
    return {
        "schema": QUEUE_SCHEMA,
        "generated_at": _now().isoformat(timespec="seconds"),
        "counts": {"exported": len(chosen), **counts},
        "rules": {"version": str(current.get("version") or ""), "text": str(current.get("body") or "")},
        "spec": SPEC,
        "items": [queue_item(rows[str(state["id"])], why) for state, why in chosen if str(state["id"]) in rows],
    }


# ── 받은 해설 검사 ──────────────────────────────────────────
def build_guide(item: dict[str, Any], row: dict[str, Any], *, now: dt.datetime | None = None) -> tuple[dict[str, Any], list[str]]:
    """AI 가 쓴 칸을 초안 위에 얹고 공개 검사를 돌린다 → (guide, 문제 목록). guide 에는 pitfalls 가 같이 들어 있다."""
    written = item.get("guide")
    if not isinstance(written, dict) or not written:
        return {}, ["guide 가 없음"]
    unknown = sorted(set(written) - set(AI_KEYS))
    if unknown:
        return {}, [f"AI 가 쓰지 않는 칸: {', '.join(unknown)}"]
    guide = {**dict(row.get("guide") or {}), **written}
    guide.update(
        refined_by=AI,
        refined_at=(now or _now()).isoformat(timespec="seconds"),
        content_hash=row.get("content_hash") or "",
        attachment_hash=row.get("attachment_hash") or "",
        version=refine.GUIDE_VERSION,
    )
    return guide, quality.check(guide)


# ── 반영·공개 ───────────────────────────────────────────────
def apply(db: Any, payload: dict[str, Any], *, dry_run: bool = False, now: dt.datetime | None = None) -> dict[str, Any]:
    """AI 가 쓴 결과를 반영한다. 건마다 DB 를 다시 읽어, 원문 지문이 그대로인 글만 쓴다(먼저 쓴 쪽이 이긴다)."""
    items = [item for item in payload.get("items") or [] if isinstance(item, dict)]
    skips = [item for item in payload.get("skipped") or [] if isinstance(item, dict)]
    ids = [str(item.get("id") or "") for item in items + skips if item.get("id")]
    rows = {str(row.get("id")): row for row in db.programs_by_ids(ids)} if ids else {}
    report: dict[str, list[Any]] = {
        "applied": [], "published": [], "stale": [], "missing": [], "rejected": [], "skipped": [], "errors": [],
    }
    published_rows: list[dict[str, Any]] = []

    def current(item: dict[str, Any]) -> dict[str, Any] | None:
        program_id = str(item.get("id") or "")
        row = rows.get(program_id)
        if row is None:
            report["missing"].append(program_id)
        elif not item.get("content_hash") or str(item["content_hash"]) != str(row.get("content_hash") or ""):
            report["stale"].append(program_id)
        else:
            return row
        return None

    for item in items:
        row = current(item)
        if row is None:
            continue
        program_id = str(row["id"])
        guide, problems = build_guide(item, row, now=now)
        if problems:
            report["rejected"].append({"id": program_id, "problems": problems})
            continue
        if dry_run:
            report["applied"].append(program_id)
            continue
        try:
            result = db.apply_refined(pipeline.refined_payload({**row, **refine.columns_from_guide(guide)}))
            if result != "applied":
                report["stale" if result == "stale" else "missing"].append(program_id)
                continue
            fields: dict[str, Any] = {}
            summary = str(item.get("summary") or "").strip()
            if summary:
                fields["summary"] = summary[:300]
            if row.get("status") == PENDING_STATUS:
                fields["status"] = "published"
            if fields and not db.patch_program(program_id, fields, content_hash=str(row["content_hash"])):
                report["stale"].append(program_id)
                continue
        except Exception as error:  # noqa: BLE001 - 한 건이 실패해도 나머지는 반영한다
            report["errors"].append({"id": program_id, "error": f"{type(error).__name__}: {error}"})
            continue
        report["applied"].append(program_id)
        if fields.get("status") == "published":
            report["published"].append(program_id)
            published_rows.append({**row, "status": "published", "guide": guide})

    for item in skips:
        row = current(item)
        if row is None:
            continue
        program_id = str(row["id"])
        if row.get("status") != PENDING_STATUS:
            # 이미 공개된 글은 스킵으로 내리지 않는다(마감·은퇴 정리가 맡는다)
            report["rejected"].append({"id": program_id, "problems": ["공개된 글은 skipped 로 내릴 수 없음"]})
            continue
        try:
            if dry_run or db.patch_program(program_id, {"status": SKIPPED_STATUS}, content_hash=str(row["content_hash"])):
                report["skipped"].append({"id": program_id, "reason": str(item.get("reason") or "")})
            else:
                report["stale"].append(program_id)
        except Exception as error:  # noqa: BLE001
            report["errors"].append({"id": program_id, "error": f"{type(error).__name__}: {error}"})

    result: dict[str, Any] = {
        "schema": READY_SCHEMA,
        "applied_at": (now or _now()).isoformat(timespec="seconds"),
        "dry_run": dry_run,
        "counts": {key: len(value) for key, value in report.items()},
        **report,
    }
    if published_rows and not dry_run:
        gone = _supersede(db)
        result["superseded"] = gone
        result["indexnow"] = _notify([row for row in published_rows if str(row.get("id")) not in gone])
    return result


def _supersede(db: Any) -> list[str]:
    """새로 공개한 글이 정정공고면 같은 공고의 옛 글을 내린다 — 공개가 여기서 일어나므로 승계도 여기서 한다.

    규칙 경로(apply-refined)가 매일 하는 것과 같은 함수다. 실패해도 반영 결과는 그대로다.
    """
    try:
        return pipeline.supersede_amendments(db.amendment_candidates(), db)
    except Exception:  # noqa: BLE001
        return []


def _notify(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """새로 공개한 주소를 검색 엔진에 알린다 — 실패해도 반영 결과는 그대로다(출력하지 않는다).

    열쇠·사이트 주소는 indexnow 모듈의 기본값(INDEXNOW_KEY · INDEXNOW_SITE_URL 로 바꿀 수 있다).
    """
    try:
        return indexnow.submit(indexnow.program_urls(rows))
    except Exception as error:  # noqa: BLE001
        return {"submitted": 0, "error": type(error).__name__}
