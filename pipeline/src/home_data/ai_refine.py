"""AI 2차 가공 — 피클(대기열 JSON)과 Claude(MCP)가 **같이 쓰는 한 곳**.

  queue(db)           가공할 글 + 규칙 + 초안   → 피클: `ai-export` 가 파일로 / Claude: MCP `refine_next`
  source_part(db, …)  원문 조각 하나            → Claude: MCP `refine_source` (피클은 파일에 조각이 다 들어 있다)
  apply(db, payload)  AI 가 쓴 해설 검사·반영·공개 ← 피클: `ai-apply` 가 파일에서 / Claude: MCP `refine_save`

원문은 자르지 않고 저장돼 있다. 묶음은 글자 수 예산(BUDGET_CHARS)으로 끊고, 긴 원문은 조각(source.py)으로 나눠 싣는다.
AI 는 조각을 끝까지 읽고 조각마다 붙은 확인표(receipt)를 돌려줘야 반영된다.

두 경로는 이 함수들만 부른다. 고를 글·규칙·검사·공개 조건을 고칠 때는 **여기만** 고치면 양쪽이 같이 바뀐다
(cli.py·mcp_server.py 에 가공 판단을 넣지 않는다 — tests/test_ai_refine.py 가 지킨다).

새 글은 수집 때 status='pending'(화면에 안 나온다)으로 들어가고, AI 가 쓴 해설이 공개 검사(quality.check)를
통과해야 'published' 가 된다. 규칙으로 만든 해설(refine.py)은 AI 가 읽는 초안(draft)이다.
"""

from __future__ import annotations

import datetime as dt
from typing import Any

from . import indexnow, normalize, pipeline, quality, refine, source
from .pipeline import AI, PENDING_STATUS, SKIPPED_STATUS

QUEUE_SCHEMA = "home-data/refine-queue@2"  # @2: attachment_text → source·source_parts, receipts 필수
READY_SCHEMA = "home-data/refined-ready@1"
VISIBLE = ("published", "draft")

BUDGET_CHARS = 300_000  # 한 묶음에 싣는 원문 글자 수 예산
INLINE_CHARS = 20_000  # MCP 응답 하나에 바로 싣는 원문 글자 수 — 나머지 조각은 refine_source 로 받는다

# AI 가 쓰는 칸 — 글로 풀어 쓰는 칸만. 그 밖의 칸은 초안(기계가 공고문에서 읽은 값)을 그대로 둔다:
# 임대조건 rent · 주택형별 표 units · 단지 주소 location · 일정 schedule · 서식 링크 forms.
# 숫자 표를 AI 가 다시 옮겨 적다 틀리면 보증금·월세가 틀린 채 공개된다(units.py·normalize.py 가 읽은 값을 쓴다).
AI_KEYS = ("quick", "qualification", "checklist", "documents", "mistakes", "pitfalls", "faq")

SPEC = """\
글마다 아래 모양으로 돌려준다. id·content_hash 는 받은 값을 그대로 단다(그사이 원문이 바뀐 글을 덮어쓰지 않게).

  {"id": "...", "content_hash": "...", "receipts": ["1번 조각 확인표", "2번 조각 확인표", …],
   "summary": "(선택) 목록 카드에 나가는 2~3문장 요약",
   "guide": {
     "quick": {"who": "누가", "amount": "보증금·월세", "when": "언제", "where": "어디서 신청"},  // 3칸 이상, 칸마다 200자 이내
     "qualification": {"income": "소득 기준", "asset": "총자산 기준", "vehicle": "자동차 기준", "note": "무주택 등"},
     "checklist": ["자격 확인 질문 — 모두 해당해야 하는 조건만 …"],   // 최대 8
     "documents": ["준비서류 이름 …"],                              // 최대 10
     "mistakes": ["놓치기 쉬운 점 …"],                              // 최대 5
     "pitfalls": [{"title": "함정 한 줄", "detail": "왜 탈락하는지·어떻게 피하는지", "evidence": "(선택) 원문 근거 문장"}],  // 최대 3
     "faq": [{"q": "…", "a": "…"}]                                 // 최대 10
   }}

- 원문은 source_parts 를 1번부터 끝까지 **전부** 읽는다. 한 건씩, 조각마다 자격·제외·금액·일정·서류·절차·주의를 메모하고,
  다 읽은 뒤 합쳐서 쓴다. text 가 없는 조각({"n": k})은 MCP refine_source(id, k) 로 받는다.
- 뒤 조각(별표·붙임·정정)이 앞과 다르면 뒤를 따른다.
- 원문을 통째로 옮기지 않는다 — 표는 신청자에게 필요한 수치만. 해설 칸·길이 한도는 그대로다.
- 저장할 때 읽은 조각의 확인표(receipt)를 순서대로 receipts 에 넣는다. 하나라도 빠지거나 순서가 다르면 반영되지 않는다.
  source.files 에 못 읽은 파일(ok: false)이 있으면 그 내용은 지어내지 않는다. source.truncated 가 true 면 원문 뒤가 잘린 글이다.
- guide 에는 위 칸만 쓴다. 안 쓴 칸은 초안(draft) 값이 그대로 남는다.
- 임대조건(rent)·주택형별 표(units)·단지 주소(location)·일정(schedule)·서식(forms)은 쓰지 않는다 — 공고문에서 기계가 읽은 값을 쓴다.
  quick.amount·qualification 의 금액·퍼센트는 원문(source_parts)·초안에 적힌 숫자 그대로 옮긴다(계산해서 바꾸지 않는다).
- 원문(source_parts·첨부 파일·url)에 없는 값은 만들지 않는다 — 없는 자격·서류·일정을 지어내지 않는다.
- HTML·마크다운·표 조각(`|`)을 쓰지 않는다.
- `mistakes`·`pitfalls` 는 상세 '확인 포인트' 로 그대로 나간다 — 문장은 끝까지 쓴다(중간에 `…` 를 넣지 않는다).
  한 항목은 한두 문장, 250자 이내. 공고문의 상호전환 예시 금액("300만원을 더 내면 월 15,000원")은 옮기지 않는다.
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
    """새 글 → 원문이 바뀐 글 → 기존 공개 글 순서, 그 안에서는 조회수 많은 것부터.

    이미 공개된 글(changed·upgrade)은 전문이 채워진 뒤에만 오른다 — 잘린 원문으로 다시 쓰느라 AI 를 쓰지 않게.
    전문은 다음 수집이나 `source-refill` 이 채운다.
    """
    found = [
        (state, why)
        for state in states
        if (why := reason(state, today=today)) and (why == "new" or source.is_full(state))
    ]
    found.sort(key=lambda pair: (_ORDER[pair[1]], -int(pair[0].get("views") or 0), str(pair[0].get("id"))))
    return found[:limit] if limit else found


def queue_item(row: dict[str, Any], why: str) -> dict[str, Any]:
    # 초안은 AI 가 돌려줄 guide 와 같은 모양 — 함정 TOP3 는 pitfalls 컬럼에 있어 여기서 합친다
    draft = {**dict(row.get("guide") or {}), "pitfalls": row.get("pitfalls") or []}
    text = str(row.get("attachment_text") or "")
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
        "source": source.info(text, row.get("attachment_meta") or []),
        "source_parts": source.parts(str(row.get("id")), text),
        "attachments": row.get("attachments") or [],
        "draft": draft,
    }


def queue(
    db: Any,
    *,
    limit: int = 20,
    budget_chars: int = BUDGET_CHARS,
    inline_chars: int | None = None,
    today: dt.date | None = None,
) -> dict[str, Any]:
    """AI 가 가공할 글 묶음. 규칙(home_refine_rules 현재 행)은 부를 때마다 새로 읽는다.

    우선순위 순으로 담다가 원문 글자 합이 budget_chars 를 넘게 되면 멈춘다(최소 1건은 담는다). limit 은 건수 상한.
    inline_chars 를 주면(MCP) 묶음 앞에서부터 그만큼의 조각에만 본문·확인표를 싣는다 — 나머지는 source_part 로 받는다.
    """
    states = db.program_states()
    found = pick(states, 0, today=today)
    items: list[dict[str, Any]] = []
    used = 0
    for state, why in (found[:limit] if limit else found):
        # 원문 전문이 같이 오므로 한 건씩 읽는다 — 예산이 차면 뒤 글은 읽지 않는다
        row = next(iter(db.programs_by_ids([str(state["id"])])), None)
        if row is None:
            continue
        chars = len(row.get("attachment_text") or "")
        if items and used + chars > budget_chars:
            break
        used += chars
        items.append(queue_item(row, why))
    if inline_chars is not None:
        left = inline_chars
        for item in items:
            for part in item["source_parts"]:
                left -= len(part["text"])
                if left < 0:  # 확인표는 본문과 함께만 나간다
                    del part["receipt"], part["text"]
    current = db.refine_rules() or {}
    counts = {key: sum(1 for _, why in found if why == key) for key in _ORDER}
    # 전문이 아직 안 채워져 다시 쓰기를 기다리는 공개 글 — source-refill 이 줄인다
    counts["source_pending"] = sum(1 for s in states if s.get("status") in VISIBLE and not source.is_full(s))
    return {
        "schema": QUEUE_SCHEMA,
        "generated_at": _now().isoformat(timespec="seconds"),
        "counts": {"exported": len(items), **counts},
        "rules": {"version": str(current.get("version") or ""), "text": str(current.get("body") or "")},
        "spec": SPEC,
        "items": items,
    }


def source_part(db: Any, program_id: str, n: int) -> dict[str, Any]:
    """원문 조각 하나 — {"id", "n", "of", "receipt", "text"}. queue 가 본문 없이 번호만 실은 조각을 받는다."""
    rows = db.programs_by_ids([str(program_id)])
    found = source.parts(str(program_id), str(rows[0].get("attachment_text") or "")) if rows else []
    if not 1 <= int(n) <= len(found):
        raise ValueError(f"조각이 없습니다: {program_id} {n}/{len(found)}")
    return {"id": str(program_id), "of": len(found), **found[int(n) - 1]}


# ── 받은 해설 검사 ──────────────────────────────────────────
def receipt_problems(item: dict[str, Any], row: dict[str, Any]) -> list[str]:
    """원문을 끝까지 읽었나 — 지금 DB 전문으로 계산한 모든 조각의 확인표와 순서까지 같아야 한다. 조각이 없으면 보지 않는다."""
    expected = [part["receipt"] for part in source.parts(str(row.get("id")), str(row.get("attachment_text") or ""))]
    given = item.get("receipts")
    given = [str(value) for value in given] if isinstance(given, list) else []
    if not expected or given == expected:
        return []
    matched = sum(1 for a, b in zip(given, expected, strict=False) if a == b)
    return [f"원문을 끝까지 읽지 않음 (확인표 {matched}/{len(expected)})"]


def _is_max_conversion_rent_min(
    row: dict[str, Any],
    deposit: tuple[int | None, int | None],
    rent: tuple[int | None, int | None],
) -> bool:
    """규칙이 이미 채운 최저 월세가 `최대전환 시` 바닥값인가 — AI 요약의 기본 월세와 대조한다.

    2026-12-31 lh:…1250: 표의 `최대전환시 월 임대료` 80,020원이 rent_min 으로 들어갔는데 같은 글의
    AI 요약은 기본 조건 "월 19만 9,520원~39만 2,480원" 이라고 적었다. 요약의 월세 상한과 보증금 범위가
    규칙값과 같으면서 아래(최저)만 높으면, 규칙 최저값은 최대전환 조건에서 온 것이다.
    첨부 본문이 있으면 그 최저값이 정말 최대전환 열의 월세인지까지 확인한다.
    """
    row_min = int(row.get("rent_min") or 0)
    row_max = int(row.get("rent_max") or row.get("rent_min") or 0)
    if not (row_min and rent[0] and row_min < rent[0]):
        return False
    if rent[1] and row_max and row_max != rent[1]:
        return False
    row_deposit = (
        int(row.get("deposit_min") or 0),
        int(row.get("deposit_max") or row.get("deposit_min") or 0),
    )
    if row_deposit[0] and deposit[0] and row_deposit != deposit:
        return False
    text = str(row.get("attachment_text") or "")
    if text:
        conversion = normalize.max_conversion_rents(text)
        if conversion:
            return row_min in conversion
    return True


def _money_fields(row: dict[str, Any], summary: str) -> dict[str, Any]:
    """AI 가 쓴 요약문의 보증금·월세 → home_programs 의 빈 구조화 칸.

    2026-12-12 점검(sh-314746): 요약은 "보증금 5,500만원에 월 62만원"이라고 하는데
    상세 '임대조건'은 "공고문 확인", 카드·JSON-LD 금액도 비어 있었다. 공고문 표를 읽지 못한 글도
    요약에 적힌 숫자는 공고문에서 읽은 사실이므로, **비어 있는 칸만** 그 값으로 채운다.
    2026-12-31 lh:…1250: 규칙 파서가 최대전환 조건 월세를 최저로 잡은 글은 요약의 기본 월세로 덮는다.
    """
    deposit, rent = normalize.summary_money(summary)
    # AI 요약이 매입·전세임대 전환 예시("보증금 300만원을 월 1만원으로")를 옮겼으면 구조화 칸을 채우지 않는다
    if normalize.is_transition_example_rent(
        deposit, rent, allow_missing_monthly=normalize.is_purchase_lease(row.get("category"))
    ):
        return {}
    fields: dict[str, Any] = {}
    if deposit[0] and not row.get("deposit_min"):
        fields["deposit_min"] = deposit[0]
        fields["deposit_max"] = deposit[1] or deposit[0]
    if rent[0] and not row.get("rent_min"):
        fields["rent_min"] = rent[0]
        fields["rent_max"] = rent[1] or rent[0]
    elif rent[0] and _is_max_conversion_rent_min(row, deposit, rent):
        # 최대전환시 월세가 최저 월세로 굳은 글(2026-12-31 lh:…1250) — 요약의 기본 조건 월세로 덮는다
        fields["rent_min"] = rent[0]
        fields["rent_max"] = rent[1] or row.get("rent_max") or rent[0]
    # 구조값(있던 값 + 새로 채운 값)이 다 있으면 `amount` 를 다시 계산해 다르면 갱신한다 —
    #   예전에는 amount 가 비었을 때만 만들어, 12-24 이전 `krw_text` 가 만원 아래를 버려 만든
    #   "월 15만원~48만원"(lh:…1236·1237)이나 월세가 빠진 "보증금 100만원~200만원"(lh:…1203)이 그대로 남았다.
    deposit_min = fields.get("deposit_min") or row.get("deposit_min") or 0
    deposit_max = fields.get("deposit_max") or row.get("deposit_max") or 0
    rent_min = fields.get("rent_min") or row.get("rent_min") or 0
    rent_max = fields.get("rent_max") or row.get("rent_max") or 0
    if deposit_min and deposit_max and rent_min and rent_max:
        from .sources.base import fill_amount

        amount = fill_amount((deposit_min, deposit_max), (rent_min, rent_max))
        if amount and amount != str(row.get("amount") or "").strip():
            fields["amount"] = amount
    return fields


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
    # 확인 포인트(놓치기 쉬운 점·함정)는 저장 전에 다듬는다 — 화면이 한 줄로 그리는 글이라
    # 문장형 항목이 그대로 저장되면 화면이 80자에서 끊는다(2026-12-15 라이브 9건). 전환 예시 문장도 걷어 낸다.
    if "mistakes" in guide:
        guide["mistakes"] = refine.tidy_mistakes(guide.get("mistakes"))
    if "pitfalls" in guide:
        guide["pitfalls"] = refine.tidy_pitfalls(guide.get("pitfalls"))
    # 일정·위치 기계 칸이 첨부 공고문과 어긋나지 않게 — 자리표시 날짜·GH 현장접수 사전예약 (2026-12-21)
    guide = pipeline.tidy_guide_from_attachment(row, guide)
    return guide, quality.check(guide)


# ── 반영·공개 ───────────────────────────────────────────────
def apply(db: Any, payload: dict[str, Any], *, dry_run: bool = False, now: dt.datetime | None = None) -> dict[str, Any]:
    """AI 가 쓴 결과를 반영한다. 건마다 DB 를 다시 읽어, 원문 지문이 그대로인 글만 쓴다(같은 원문에 두 번 쓰면 나중 것이 남는다)."""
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
        problems = receipt_problems(item, row) + problems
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
            # 첨부 공고문에서 확인한 대상·신청방법·임대조건을 함께 맞춘다 — 원문 변경으로만 다시
            # 올라온 글은 수집 upsert 를 거치지 않아 옛 기계 값이 남는다 (2026-12-21 lh:…1105·gh:930)
            fields.update(pipeline.attachment_fields(row))
            summary = normalize.strip_boilerplate_lead(str(item.get("summary") or "").strip())
            if summary:
                fields["summary"] = summary[:300]
                # 요약에 적힌 보증금·월세로 비어 있는 구조화 칸을 채운다 — 요약만 금액을 말하고
                # 상세 '임대조건'·카드·JSON-LD 는 '공고문 확인'으로 비던 문제(2026-12-12 sh-314746)
                fields.update(_money_fields(row, summary))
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
        gone = _supersede(db, result)
        result["superseded"] = gone
        result["indexnow"] = _notify([row for row in published_rows if str(row.get("id")) not in gone])
    return result


def _supersede(db: Any, result: dict[str, Any] | None = None) -> list[str]:
    """새로 공개한 글이 정정공고면 같은 공고의 옛 글을 내린다 — 공개가 여기서 일어나므로 승계도 여기서 한다.

    규칙 경로(apply-refined)가 매일 하는 것과 같은 함수다. 실패해도 반영 결과는 그대로다.

    2026-12-17: `log` 를 넘기지 않고 예외도 삼켜서, 승계가 돌았는지·몇 건 내려갔는지
    결과 파일(refined_result.json)에 아무것도 남지 않았다. 줄을 모아 `supersede_log` 로 남긴다.
    """
    lines: list[str] = []
    try:
        gone = pipeline.supersede_amendments(db.amendment_candidates(), db, log=lines.append)
    except Exception as error:  # noqa: BLE001
        gone = []
        lines.append(f"정정공고 승계 건너뜀 — {type(error).__name__}: {error}")
    if result is not None:
        result["supersede_log"] = lines
    return gone


def _notify(rows: list[dict[str, Any]]) -> dict[str, Any]:
    """새로 공개한 주소를 검색 엔진에 알린다 — 실패해도 반영 결과는 그대로다(출력하지 않는다).

    열쇠·사이트 주소는 indexnow 모듈의 기본값(INDEXNOW_KEY · INDEXNOW_SITE_URL 로 바꿀 수 있다).
    """
    try:
        return indexnow.submit(indexnow.program_urls(rows))
    except Exception as error:  # noqa: BLE001
        return {"submitted": 0, "error": type(error).__name__}
