"""파이프라인 — 수집 → 2차 가공 → 스냅샷/DB 반영.

  collect        LH·SH·GH 목록·상세·첨부(전문) → web/data/programs.json (또는 --out)
  source-refill  옛 한도로 잘려 저장된 원문을 첨부 주소로 다시 받아 전문으로 채운다 (한 번에 조금씩)
  refine         스냅샷을 다시 가공(규칙이 바뀌었거나 첨부가 늘었을 때) — AI 가 읽는 초안
  apply-refined  Supabase home_upsert_program + home_apply_refined (새 글은 status='pending')
  ai-export / ai-apply · MCP refine_next / refine_save  AI 2차 가공 — 통과한 글만 공개 (ai_refine.py)

모든 단계가 멱등이다: 같은 입력을 다시 넣으면 같은 결과가 되고, 글 원문(content_hash)이나
첨부(attachment_hash)가 바뀌었을 때만 해설을 다시 만든다.
"""

from __future__ import annotations

import datetime as dt
import html as html_lib
import json
import re
import time
from collections.abc import Iterable
from pathlib import Path
from typing import Any

from . import collect_guard, normalize, quality, refine, source
from .models import RULE_CHARS, NormalizedProgram
from .sources import SOURCES, adapter
from .supabase import Supabase

QUEUE_VERSION = 1

# 날짜는 한국 시간 기준 — 실행 환경(UTC 러너)과 상관없이 사이트·사용자가 보는 날과 같게
KST = dt.timezone(dt.timedelta(hours=9))


# ── 날짜 기준 ───────────────────────────────────────────────
def today_kst() -> dt.date:
    """오늘(KST). 사용자가 보는 날짜와 같은 기준으로 마감을 판단한다."""
    return dt.datetime.now(KST).date()


def is_closed_notice(apply_end: str | None, *, today: dt.date | None = None) -> bool:
    """신청 마감일이 이미 지났나 — 신규 공고를 수집에서 걸러 낼 때 쓰는 기준.

    마감일 당일은 아직 접수 중으로 본다(하루 일찍 내리지 않는다).
    상시모집·기간 미상(None·빈 값·날짜가 아닌 글자)은 걸러지지 않는다.
    """
    end = str(apply_end or "").strip()
    if not end:
        return False
    try:
        end_date = dt.date.fromisoformat(end[:10])
    except ValueError:
        return False
    return end_date < (today or today_kst())


# ── 파일 입출력 ─────────────────────────────────────────────
def load_rows(path: str | Path) -> list[dict[str, Any]]:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(data, dict):
        items = data.get("items") or data.get("programs") or []
        return [item for item in items if isinstance(item, dict)]
    if isinstance(data, list):
        return [item for item in data if isinstance(item, dict)]
    raise ValueError(f"공고 목록 형식이 아닙니다: {path}")


def write_rows(path: str | Path, rows: list[dict[str, Any]]) -> None:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(rows, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def row_to_program(row: dict[str, Any]) -> NormalizedProgram:
    """스냅샷·DB 행 → NormalizedProgram (다시 가공할 때 쓰기 위해)."""
    return NormalizedProgram(
        source=str(row.get("source") or ""),
        source_id=str(row.get("source_id") or ""),
        name=str(row.get("name") or ""),
        url=str(row.get("url") or ""),
        category=str(row.get("category") or ""),
        subcategory=str(row.get("subcategory") or ""),
        region=str(row.get("region") or "전국"),
        district=str(row.get("district") or ""),
        provider=str(row.get("provider_name") or row.get("provider") or ""),
        agency=str(row.get("managing_agency") or row.get("agency") or ""),
        complex_name=str(row.get("complex_name") or ""),
        contact=str(row.get("contact") or ""),
        target=str(row.get("target") or ""),
        amount=str(row.get("amount") or ""),
        summary=str(row.get("summary") or ""),
        apply_method=str(row.get("apply_method") or ""),
        apply_start=row.get("apply_start") or row.get("application_start") or None,
        apply_end=row.get("apply_end") or row.get("application_end") or None,
        deadline=row.get("deadline") or None,
        status=str(row.get("status") or "published"),
        views=int(row.get("views") or 0),
        posted_at=row.get("posted_at") or None,
        author=str(row.get("author") or ""),
        hashtags=list(row.get("hashtags") or []),
        attachments=[dict(item) for item in row.get("attachments") or []],
        attachment_text=str(row.get("attachment_text") or ""),
        attachment_meta=[dict(item) for item in row.get("attachment_meta") or []],
        deposit_min=row.get("deposit_min"),
        deposit_max=row.get("deposit_max"),
        rent_min=row.get("rent_min"),
        rent_max=row.get("rent_max"),
        updated_at=row.get("updated_at") or None,
        extra=dict(row.get("extra") or {}),
    )


def slug_for(source: str, source_id: str) -> str:
    """URL 슬러그 — `lh-2015122300021145` 처럼 출처와 공고 번호가 남게."""
    base = re.sub(r"[^a-z0-9]+", "-", (source or "home").lower()).strip("-") or "home"
    number = re.sub(r"[^0-9a-zA-Z]+", "", str(source_id))[:24] or "post"
    return f"{base}-{number}"


def paragraphs_html(text: str) -> str:
    """외부 HTML 을 그대로 싣지 않는다 — 글자만 받아 문단으로 다시 만든다."""
    parts = [p.strip() for p in re.split(r"\n{2,}", normalize.clean((text or "").replace("\r", ""))) if p.strip()]
    return "\n".join(f"<p>{html_lib.escape(p)}</p>" for p in parts[:80])


def fix_money_order(program: NormalizedProgram) -> None:
    """보증금·월세 범위의 앞뒤가 뒤집혔으면 바로잡는다 — 화면에 '5,500만원 ~ 3,500만원'처럼 보이던 문제.

    공고 원문·API 마다 최소/최대를 넣는 칸이 달라 생긴다. 값 자체는 그대로 두고 자리만 바꾼다.
    """
    for low_name, high_name in (("deposit_min", "deposit_max"), ("rent_min", "rent_max")):
        low, high = getattr(program, low_name, None), getattr(program, high_name, None)
        if low and high and low > high:
            setattr(program, low_name, high)
            setattr(program, high_name, low)


def _rent_numbers(rent: dict[str, Any] | None) -> tuple[tuple[int | None, int | None], tuple[int | None, int | None]]:
    """해설의 `guide.rent` 글자("238만원 ~ 1,700만원") → 원 단위 범위.

    공고문 표를 직전 파서가 못 읽어 DB 금액 칸(deposit_min… )이 빈 공고도, 2차 가공은 주택형 표에서
    값을 옮겨 적어 두는 경우가 있다(2026-12-06 `lh:2015122300021166`: 카드·JSON-LD·계산기 프리필이 빈칸).
    그 글자를 같은 숫자로 되돌려 빈 칸만 채운다 — 공고문에 없는 값은 집어넣지 않는다.
    """

    def parse(text: object, lo: int, hi: int) -> tuple[int | None, int | None]:
        values = [
            value
            for value in (normalize.won(part) for part in re.split(r"[~∼\-–]", str(text or "")) if part.strip())
            if value is not None and lo <= value <= hi
        ]
        return (min(values), max(values)) if values else (None, None)

    rent = rent or {}
    return parse(rent.get("deposit"), 100_000, 2_000_000_000), parse(rent.get("monthly"), 1_000, 5_000_000)


def _fill_numbers_from_guide(program: NormalizedProgram, refined: dict[str, Any]) -> None:
    """guide.rent 의 금액으로 비어 있는 보증금·월세 칸을 채운다."""
    from .sources.base import fill_amount

    (d_lo, d_hi), (r_lo, r_hi) = _rent_numbers((refined.get("guide") or {}).get("rent"))
    # 해설(guide.rent)의 "보증금 300만원"은 매입·전세임대 공고문의 상호전환 **예시**를 옮긴 것이다.
    #   금액 칸·amount 로 번지면 카드·요약·본문 첫 줄이 "보증금 300만원"으로 굴는다(2026-12-15 lh:…1086).
    if normalize.is_transition_example_rent(
        (d_lo, d_hi), (r_lo, r_hi), allow_missing_monthly=normalize.is_purchase_lease(program.category)
    ):
        return
    changed = False
    if not program.deposit_min and d_lo:
        program.deposit_min, program.deposit_max = d_lo, d_hi or d_lo
        changed = True
    if not program.rent_min and r_lo:
        program.rent_min, program.rent_max = r_lo, r_hi or r_lo
        changed = True
    if changed and not program.amount:
        program.amount = fill_amount((program.deposit_min, program.deposit_max), (program.rent_min, program.rent_max))


def _period_from_materials(
    program: NormalizedProgram, refined: dict[str, Any] | None
) -> tuple[str | None, str | None]:
    """본문에서 못 읽은 접수 기간을 해설의 '언제'·첨부 공고문에서 다시 읽는다.

    2026-12-09: 옥류서원(sh:314244)은 게시판 본문에 기간이 없고 공고문 PDF 에만
    "신청서 접수 2026.12.02~12.07" 이 있어 apply_end 가 비었고, /open 의 '지금 신청 가능'에 남았다.
    """
    guide = (refined or {}).get("guide") or {}
    when = str((guide.get("quick") or {}).get("when") or "").strip()
    for text in (when, program.attachment_text or ""):
        if not text:
            continue
        start, end = normalize.parse_period(text)
        if end:
            return start, end
        deadline = normalize.parse_deadline(text)
        if deadline:
            return start, deadline
    return None, None


def program_to_row(program: NormalizedProgram, *, refined: dict[str, Any] | None = None) -> dict[str, Any]:
    fix_money_order(program)
    # 정정 표시가 두 번 붙은 제목은 하나로 — 화면·llms.txt·검색 결과에 `(정정공고)(정정공고)…` 가 나가지 않게
    program.name = normalize.normalized_title(program.name)
    row = program.to_dict()
    row["status"] = "expired" if is_closed_notice(program.apply_end) else "published"
    row["slug"] = slug_for(program.source, program.source_id)
    # 본문 첫머리의 상투 안내문("□ LH에서는 마이홈센터…")은 읽지 않는다 — 상세 도입부가 모든 공고에서
    # 같은 말로 시작했다(2026-12-12 점검 lh:…1156·1157·1160). 문장 단위로 앞에서만 뗀다.
    body = normalize.strip_boilerplate_lead(program.extra.get("body_text") or "") or program.summary or ""
    # 본문이 카드 요약 한 줄뿐이고 그 앞에 상호전환 예시 금액이 붙어 있으면 그 덩이를 뺀다 —
    #   화면 가드(stripTransitionExampleLead)가 보여 주는 줄과 같은 모양을 DB 에 넣는다(2026-12-15).
    row["content_html"] = paragraphs_html(
        normalize.strip_transition_example_lead(
            body,
            category=program.category,
            has_terms=bool(program.deposit_min or program.rent_min),
        )
    )
    # 첨부 원문 덤프(한 문단 800자↑·목차 점선·쪽 번호·파일명 머리)는 본문으로 올리지 않는다 — 요약으로 되돌린다
    if quality.body_problems(row["content_html"]):
        row["content_html"] = paragraphs_html(
            normalize.strip_transition_example_lead(
                program.summary or "",
                category=program.category,
                has_terms=bool(program.deposit_min or program.rent_min),
            )
        )
    # 해설·요약·대상에도 표 행 조각(`|`)이 남지 않게 (표시 가드, 2026-12-05)
    # 카드 첫 줄이 된 요약(summary)도 본문과 같은 규칙으로 전환 예시 금액을 걷어 낸다(2026-12-15)
    row["summary"] = normalize.strip_transition_example_lead(
        normalize.strip_boilerplate_lead(quality.clean_text(row.get("summary") or "")),
        category=program.category,
        has_terms=bool(program.deposit_min or program.rent_min),
    )
    row["target"] = quality.clean_text(row.get("target") or "")
    row["provider_name"] = program.provider
    row["managing_agency"] = program.agency
    row["collected_at"] = dt.datetime.now(dt.UTC).isoformat(timespec="seconds")
    row["source_updated_at"] = program.updated_at or program.posted_at
    row["registered_at"] = program.posted_at
    row["application_start"] = program.apply_start
    row["application_end"] = program.apply_end
    if refined is not None:
        row["guide"] = refined.get("guide") or {}
        row["pitfalls"] = refined.get("pitfalls") or []
        row["checklist_docs"] = refined.get("checklist_docs") or []
        row["guide"]["attachment_hash"] = row.get("attachment_hash") or ""
    # 접수 기간이 비었으면 해설·첨부에서 한 번 더 찾는다 — 마감일 없이 공개되면 /open 의
    # '지금 신청 가능'에 끝난 공고가 섞인다(2026-12-09 옥류서원).
    if not row.get("apply_end"):
        start, end = _period_from_materials(program, refined)
        if end:
            row["apply_start"] = row.get("apply_start") or start
            row["apply_end"] = end
            row["application_start"] = row.get("application_start") or start
            row["application_end"] = end
            row["deadline"] = row.get("deadline") or end
            if row.get("status") != "expired" and is_closed_notice(end):
                row["status"] = "expired"
    # 접수 종료일·마감일이 둘 다 글자로도 날짜로도 없는 글은 마감 정리 함수가 건드리지 못해
    # 무기한 공개된다(2026-12-15 — '기간 확인' 카드 4건). 게시일이 90일을 넘었고 '상시'·
    # '예산 소진 시' 같은 열린 기간 표시도 없으면 지난 공고로 보고 내린다.
    if row.get("status") != "expired" and normalize.stale_without_end(
        row.get("apply_end"), row.get("deadline"), row.get("posted_at") or row.get("registered_at")
    ):
        row["status"] = "expired"
    # 마지막 그물 — 어느 경로에서 만든 값이든 \x00 은 DB 로 나가지 않는다(2026-12-09 errors 2)
    return normalize.deep_sanitize(row)  # type: ignore[return-value]


# ── 수집 ────────────────────────────────────────────────────
def collect(
    *,
    sources: Iterable[str] | None = None,
    limit: int | None = None,
    with_text: bool = True,
    timeout: float = 40,
    skip_closed: bool = True,
    today: dt.date | None = None,
    log: Any = None,
    force: bool = False,
    state: dict[str, Any] | None = None,
    report: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """등록된 공사 소스를 차례로 수집한다. 한 소스가 실패해도 나머지는 계속 간다.

    skip_closed: 이미 신청이 끝난 공고는 수집하지 않는다(기본). 마감일이 지난 공고를 새로 넣으면
                 목록에서 곧바로 내려가면서 첨부 다운로드·가공 자리만 차지한다
                 (2026-12-04 GH 마감 공고 8건이 그래서 하루 자리를 먹었다).
                 대신 이미 DB에 있는 공고의 마감 처리는 apply-refined 의 `close_expired` 가 한다.
    today      : 마감일 판단 기준일(기본 KST 오늘). 테스트에서 날짜를 고정하려고 받는다.
    force      : True 면 오늘 이미 수집한 소스도 다시 받는다(기본은 하루 한 번만).
    state      : collect_guard.load() 로 읽은 수집 이력 — 오늘(KST) 이미 정상 수집한 소스는 건너뛴다.
                 None 이면 가드 없이 전부 수집한다(기존 호출·테스트 그대로).
    report     : 넘기면 소스별 결과를 채운다 — `{"sources": {code: {ok, count, error}}, "skipped": [code]}`.
    """
    codes = list(sources or SOURCES.keys())
    effective_today = today or today_kst()
    rows: list[dict[str, Any]] = []
    source_reports: dict[str, dict[str, Any]] = {}
    skipped: list[str] = []
    for code in codes:
        # 하루 한 번만 수집한다 — 오늘(KST) 이미 정상 수집한 소스는 사이트를 다시 두드리지 않는다(2026-12-06)
        if state is not None and not force and collect_guard.already_collected_today(state, code, effective_today):
            if log:
                log(f"[{code}] 오늘({effective_today}) 이미 수집을 마쳤습니다 — 건너뜁니다")
            skipped.append(code)
            continue
        try:
            source = adapter(code, timeout=timeout)
        except KeyError:
            if log:
                log(f"[{code}] 모르는 소스 — 건너뜁니다")
            continue
        if log:
            log(f"[{code}] {source.label} 수집 시작")
        try:
            entries = source.list()
        except Exception as error:  # noqa: BLE001 — 소스 하나가 죽어도 전체는 계속
            source_reports[code] = {"ok": False, "error": f"{type(error).__name__}: {error}"}
            if log:
                for note in getattr(source, "notes", []):
                    log(f"[{code}] {note}")
                log(f"[{code}] 목록 실패: {error}")
            continue
        # 소스가 알아낸 사정(차단 페이지·0행·리다이렉트)을 그대로 남긴다 — "목록 0건"만 남기지 않는다
        if log:
            for note in getattr(source, "notes", []):
                log(f"[{code}] {note}")
        before = len(rows)
        if skip_closed:
            # 목록에 마감일이 있으면 상세·첨부를 받기 전에 거른다 — 자리(limit)도 쓰지 않게 먼저 뺀다
            alive = [entry for entry in entries if not is_closed_notice(entry.deadline, today=today)]
            if len(alive) != len(entries) and log:
                log(f"[{code}] 이미 마감된 공고 {len(entries) - len(alive)}건 — 목록에서 걸렀습니다")
            entries = alive
        picked = entries[: limit or len(entries)]
        batch: list[tuple[NormalizedProgram, dict[str, Any]]] = []
        if log:
            log(f"[{code}] 목록 {len(entries)}건 (수집 {len(picked)}건)")
        for entry in picked:
            try:
                detail = source.detail(entry)
            except Exception as error:  # noqa: BLE001
                if log:
                    log(f"[{code}] 상세 실패 {entry.source_id}: {error}")
                continue
            program = source.to_program(entry, detail)
            # 소스 목록 단계에서 걸렀더라도 한 번 더 — 제목이 "공고" 뿐이고 본문에 상가·개찰·채용이
            # 있는 글은 여기서 내린다 (첨부를 내려받기 전에 거르므로 시간도 아낀다)
            if normalize.is_non_residential(program.name, detail.body_text):
                if log:
                    log(f"[{code}] 비주거 공고 건너뜀 — {entry.title[:40]}")
                continue
            if skip_closed and is_closed_notice(program.apply_end, today=today):
                # 목록에 마감일이 없던 공고도 본문에서 신청 기간을 읽은 뒤 한 번 더 본다 —
                # 첨부를 내려받기 전에 거르므로 다운로드·가공 자리를 아낀다
                if log:
                    log(f"[{code}] 이미 마감된 공고 건너뜀 — {entry.title[:40]} ({program.apply_end})")
                continue
            full_text = program.attachment_text
            if with_text and detail.attachments:
                from .sources.base import read_attachments

                full_text, meta, rule_text = read_attachments(
                    detail.attachments, timeout=timeout, referer=detail.referer or None
                )
                # 규칙 초안·금액은 전문 저장 전과 같은 분량만 읽는다(초안 값이 달라지지 않게) — 전문은 AI 가 읽는다
                program.attachment_text = rule_text
                program.attachment_meta = meta
                if rule_text:
                    # 금액은 잘리지 않은 전문으로 다시 읽는다 — 2027-01-02 lh:…1246 은 주택목록 xlsx(63,163자)가
                    #   rule_text(파일당 60,000자)에서 잘린 뒤라, 잘린 글자로 읽은 금액(보증금 1,231만 6,000원~…)이
                    #   어제 교정값(1억 877만 8,000원~…)을 덮었다. 초안·해시는 지금처럼 rule_text 로 만든다.
                    _refresh_money(program, text=full_text)
                    _refresh_period(program)
                    _refresh_target(program)
                    _refresh_schedule(program)
            if log:
                log(f"[{code}] {entry.title[:40]} — 첨부 {len(program.attachment_meta)}건 · 본문 {len(full_text):,}자")
            refined = refine.refine_program(program)
            # 해설에 옮겨 적힌 임대조건이 있는데 DB 금액 칸이 비었으면 그 값으로 채운다 (2026-12-06)
            _fill_numbers_from_guide(program, refined)
            # 저장은 전문 — attachment_hash 도 전문으로 계산된다
            program.attachment_text = full_text
            batch.append((program, refined))
        # 같은 제목 공고 둘 이상 → 게시일 병기 — 표시가 없으면 같은 글이 두 장으로 보인다(2026-12-10)
        _label_rounds([program for program, _ in batch])
        for program, refined in batch:
            rows.append(program_to_row(program, refined=refined))
        source_reports[code] = {"ok": True, "count": len(rows) - before}
    if report is not None:
        report["sources"] = source_reports
        report["skipped"] = skipped
    rows.sort(key=lambda row: (str(row.get("posted_at") or ""), str(row.get("name") or "")), reverse=True)
    return rows


def _label_rounds(programs: list[NormalizedProgram]) -> None:
    """같은 제목의 공고가 같은 배치에 둘 이상이면 제목 뒤에 게시일을 병기한다 — `… (12.09 공고)`.

    2026-12-10 옥류서원: SH 가 같은 모집을 다시 올리면서 제목이 같은 글 두 장이 되었고,
    목록에서는 어느 것이 지금 접수하는 공고인지 알 수 없었다. 회차(1차/2차)는 붙이지 않는다 —
    두 공고문이 모두 스스로를 '첫 입주자 모집 공고'라고 적어 순번을 만들면 사실과 달라진다.
    게시일이 같으면 붙이지 않는다(구분이 되지 않으므로).
    """
    groups: dict[str, list[NormalizedProgram]] = {}
    for program in programs:
        base = re.sub(r"\s+", "", normalize.amendment_base_name(program.name))
        groups.setdefault(f"{program.source}|{base}", []).append(program)
    for items in groups.values():
        if len(items) < 2:
            continue
        posted = {item.posted_at for item in items if item.posted_at}
        if len(posted) < 2:
            continue
        for item in items:
            day = normalize.ymd(item.posted_at)
            if not day:
                continue
            month, date = int(day[5:7]), int(day[8:10])
            item.name = f"{item.name} ({month:02d}.{date:02d} 공고)"


def _deposit_copied_as_rent(program: NormalizedProgram, text: str | None = None) -> bool:
    """지금 월세 칸이 보증금을 그대로 옮겨 적은 값인가 — 공고문이 `주택별`·`별도` 로 정한 글만."""
    body = program.attachment_text if text is None else text
    return bool(
        program.rent_min
        and program.rent_min == program.deposit_min
        and program.rent_max == program.deposit_max
        and normalize.rent_varies_by_unit(body)
    )


def _refresh_period(program: NormalizedProgram) -> None:
    """첨부 공고문의 모집일정 표에서 비어 있는 접수 시작일을 채운다 (2026-12-12 lh:…1156).

    LH 목록은 마감일만 주고, 공고문의 모집일정은 연도 없이 표로 적혀 있어 `parse_period` 가
    읽지 못한다 → 접수 시작일이 비어 달력·JSON-LD 에서 빠지고, 모집 일정 표의 접수 기간에는
    다른 칸(서류제출대상자 발표일)이 들어가 마감일과 어긋났다.
    이미 읽은 값은 건드리지 않는다 — 표의 하루짜리 줄(1순위 신청일)보다 목록·본문 값이 낫다.

    2026-12-15: SH 도 같이 본다(`sh:314674` — 두 자리 연도·모집일정 블록).
    2026-12-19: 단지별 접수일이 둘 이상인 공고는 **가장 이른 날**을 시작일로 넓힌다(`lh:…1229`).
    2026-12-30: GH 매입임대(gh:949) — 상세의 `접수처 운영기간` 은 신청 기간이 아니라 비워 두었으니
    (sources/gh.to_program), 공고문의 `신청접수 2027.1.4.~1.28.` 을 시작·마감과 일정 표에 쓴다.
    """
    if not program.attachment_text:
        return
    if program.source == "gh":
        from .sources import gh as gh_source

        if not program.apply_start:
            period = gh_source.notice_apply_period(program.attachment_text)
            if period:
                start, end = period
                program.apply_start = start
                program.apply_end = program.apply_end or end
                program.deadline = program.deadline or end
                schedule = program.extra.get("schedule")
                if isinstance(schedule, dict) and schedule.get("접수"):
                    schedule["접수"] = f"{start.replace('-', '.')} ~ {end.replace('-', '.')}"
                    program.extra["schedule"] = schedule
        return
    if program.source not in ("lh", "sh"):
        return
    if not (program.apply_start and program.apply_end):
        start, end = normalize.recruit_period_from_table(
            program.attachment_text,
            reference=program.apply_end or program.deadline or program.posted_at,
        )
        if start and not program.apply_start:
            program.apply_start = start
        if end and not program.apply_end:
            program.apply_end = end
            program.deadline = program.deadline or end
    _widen_for_unit_dates(program)


def _widen_for_unit_dates(program: NormalizedProgram) -> None:
    """공고문이 접수일을 단지별로 나눠 적었으면 가장 이른 날을 접수 시작일로 삼는다 (2026-12-19).

    `lh:…1229` 충주 국민(매입)임대는 더푸른리버뷰 12.29 · 호암부강 12.30 두 날인데, 상세 표의
    접수기간이 `2026.12.30 ~ 2026.12.30` 하나라 카드의 '신청 기간'이 하루만 접수하는 것처럼 보였고
    달력·푸시 알림도 하루 늦었다. 날짜가 하나뿐인 표는 건드리지 않는다(오탐 방지).
    """
    days = normalize.unit_apply_dates(
        program.attachment_text,
        reference=program.apply_end or program.deadline or program.posted_at,
    )
    if len(days) < 2:
        return
    first, last = days[0], days[-1]
    if not program.apply_start or program.apply_start > first:
        program.apply_start = first
    if not program.apply_end or program.apply_end < last:
        program.apply_end = last
        program.deadline = program.deadline or last
    schedule = program.extra.get("schedule")
    if isinstance(schedule, dict) and schedule.get("접수"):
        value = str(schedule.get("접수") or "")
        if len(set(normalize.all_dates(value))) <= 1:
            schedule["접수"] = f"{first.replace('-', '.')} ~ {last.replace('-', '.')}"
            program.extra["schedule"] = schedule
    program.extra["apply_note"] = (
        "단지·주택형에 따라 접수일이 다릅니다: "
        + ", ".join(day.replace("-", ".") for day in days)
    )


def _refresh_schedule(program: NormalizedProgram) -> None:
    """공고문의 시각까지 본 서류 제출 기간으로 일정 표를 바로잡는다 (2026-12-18 lh:…1215).

    LH 상세 표의 `서류접수기간`은 날짜만 적혀 있어, 시작일이 발표일과 같으면 `after_announcement` 가
    하루 뒤로 옮긴다(1210 은 그게 맞았다 — 공고문도 다음 날부터). 1215 는 공고문이
    `인터넷: 27.01.18(월) 16:00 ~ 27.01.22(금) 16:00` 으로 발표일 당일 16:00 부터 받는다고
    적었다 — 첨부를 읽은 뒤 그런 문장이 확인되면 시작일을 발표일로 되돌린다.

    2026-12-21: GH 상세 표의 `현장접수기간` 은 일반 접수 기간을 그대로 적는다 — 공고문의 현장접수
    사전예약 기간(gh:930 `‘26.12.16.~12.17.`)으로 바로잡는다.
    """
    if not program.attachment_text:
        return
    if program.source == "gh":
        from .sources import gh as gh_source

        schedule = program.extra.get("schedule")
        if isinstance(schedule, dict) and schedule:
            fixed = gh_source.reconcile_schedule_with_notice(program.attachment_text, schedule)
            if fixed != schedule:
                program.extra["schedule"] = fixed
        return
    if program.source != "lh":
        return
    schedule = program.extra.get("schedule")
    # 상세 표의 일정 날짜가 공고문에 없으면 공고문의 같은 라벨 날짜로 맞춘다 (2026-12-20 lh:…1170)
    if isinstance(schedule, dict) and schedule:
        fixed_schedule = normalize.reconcile_schedule_with_notice(program.attachment_text, schedule)
        if fixed_schedule != schedule:
            schedule = fixed_schedule
            program.extra["schedule"] = schedule
    if not isinstance(schedule, dict) or not schedule.get("서류제출"):
        return
    period = str(schedule.get("서류제출") or "")
    fixed = normalize.same_day_document_period(
        program.attachment_text, period, schedule.get("서류제출대상자발표")
    )
    if fixed and fixed != period:
        schedule["서류제출"] = fixed
        program.extra["schedule"] = schedule


def _refresh_target(program: NormalizedProgram) -> None:
    """공고문(첨부)의 자격 칸에서 대상 계층을 다시 잡는다 (2026-12-15).

    LH 상세 페이지의 **유형 안내**(청년·신혼·고령자·일반 매입임대)와 SH 의 사이트 메뉴가
    대상 계층으로 새어 들어가, 고령자 매입임대(`1105`)·일반 매입임대(`1086`)에 "청년, 한부모가족,
    고령자, 일반, 무주택세대구성원"이 함께 붙었다. 공고문의 '입주자격·공급대상' 칸에서
    확인된 계층이 있으면 그것으로 바로잡는다 — 확인된 자리가 없으면 원래 값을 둔다.
    """
    from .sources import gh as gh_source
    from .sources import lh as lh_source
    from .sources import sh as sh_source

    module = {"lh": lh_source, "sh": sh_source, "gh": gh_source}.get(program.source)
    if module is None or not program.attachment_text:
        return
    target = module.target_from_attachment(program.attachment_text, program.name)
    if target:
        program.target = target


def _refresh_money(program: NormalizedProgram, *, text: str | None = None) -> None:
    """첨부 공고문에서 보증금·월세를 다시 읽는다.

    2027-01-02 lh:…1246: 수집 중에는 `program.attachment_text` 가 규칙 초안용으로 잘린 글(rule_text, 파일당
    60,000자)이라, 63,163자짜리 주택목록 xlsx 의 뒤쪽이 잘린 글에서 금액을 읽어 틀린 값이 저장됐다.
    부르는 쪽이 잘리지 않은 전문을 `text` 로 넘긴다 — 초안·해시는 지금처럼 rule_text 로 만든다.
    """
    from .sources.base import fill_amount

    source_text = program.attachment_text if text is None else text
    deposit, rent = normalize.rent_money(source_text)
    if not (deposit[0] or rent[0]):
        # 공고문에 금액 표기가 없으면 요약에 적힌 값으로 빈 칸을 채운다 — 요약은 공고문을 읽고 쓴 문장이다
        deposit, rent = normalize.summary_money(program.summary or "")
    if deposit[0]:
        program.deposit_min, program.deposit_max = deposit
    if rent[0]:
        program.rent_min, program.rent_max = rent
    if program.rent_min and normalize.is_transition_example_rent(
        (program.deposit_min, program.deposit_max),
        (program.rent_min, program.rent_max),
        text=source_text,
    ):
        # 전환 예시 문장에만 나오는 월세는 구조화 칸에 남기지 않는다 (2026-12-21 lh:…1150)
        program.rent_min = None
        program.rent_max = None
    if not program.rent_min and _deposit_copied_as_rent(program, source_text):
        # 공고문은 월세를 주택별·별도로 정한다고 적었는데 월세가 보증금과 같은 값이다 —
        # 상세 본문 문장에서 보증금을 월세로 옮겨 담은 값이라 지운다(2026-12-19 lh:…1216)
        program.rent_min = None
        program.rent_max = None
    if program.deposit_min or program.rent_min:
        program.amount = fill_amount((program.deposit_min, program.deposit_max), (program.rent_min, program.rent_max))
    # 어느 경로에서 왔든 전환 예시 금액은 `amount` 로 두지 않는다 — 카드 요약·본문 한 줄로 그대로 나간다
    if normalize.is_transition_example_amount(
        program.amount,
        allow_missing_monthly=normalize.is_purchase_lease(program.category),
        context=source_text,
    ):
        program.amount = normalize.strip_transition_example_amount(
            program.amount, allow_missing_monthly=normalize.is_purchase_lease(program.category)
        )
    # 신청 방법 — 공고문(첨부)에 우편·이메일·현장 접수 안내가 있으면 그것을 먼저 쓴다 (2026-12-10, 2026-12-16)
    #   lh:…1213 은 "입주 신청은 우편접수만 가능합니다" 인데 화면·API 에 온라인 접수로 적혔다.
    #   sh:314905 는 이메일 접수만 받는데 SH 기본값이 그대로 나갔다.
    #   2026-12-21: gh:930 — PC 전용 인터넷 접수·현장 사전예약 안내를 반영한다.
    if program.source in ("lh", "sh", "gh") and program.attachment_text:
        from .sources import gh as gh_source
        from .sources import lh as lh_source
        from .sources import sh as sh_source

        module = {"lh": lh_source, "sh": sh_source, "gh": gh_source}[program.source]
        evidence = module.apply_method(program.attachment_text, default="")
        if evidence:
            program.apply_method = evidence
        # 운영기관 자체 접수 링크는 문구와 따로 보관한다 (2026-12-30 gh:949 — 입주신청서 폼·서류 업로드)
        collect_links = getattr(module, "apply_links", None)
        if callable(collect_links):
            links = collect_links(program.attachment_text)
            if links:
                program.extra["apply_links"] = links
    def same_text(a: str, b: str) -> bool:
        return normalize.clean(a).replace(" ", "") == normalize.clean(b).replace(" ", "")

    if not program.target:
        # '공급대상자' 근처에서만 계층 이름을 찾는다 — 본문 어디에나 나오는 단어를 대상으로 쓰지 않게
        text = program.attachment_text
        anchor = text.find("공급대상자")
        scope = text[anchor: anchor + 400] if anchor >= 0 else text[:3000]
        labels = ("대학생", "청년", "신혼부부", "한부모가족", "주거급여수급자", "고령자", "무주택세대구성원", "무주택 세대구성원")
        found = [label.replace(" ", "") for label in labels if label in scope]
        if found:
            program.target = ", ".join(dict.fromkeys(found))

    # 요약을 다시 만드는 때: 제목 그대로 · 비었음 · 면책/서비스 안내문만 있음 (2026-12-10)
    if (
        not program.summary
        or same_text(program.summary, program.name)
        or normalize.is_boilerplate_summary(program.summary)
    ):
        body = "\n".join(
            line for line in program.attachment_text.splitlines() if not line.strip().startswith("[")
        )
        sentences = normalize.split_sentences(body, 3)
        def sentence_like(candidate: str) -> bool:
            text = candidate.strip()
            if "%" in text or ":" in text or text.startswith("("):
                return False
            return len(text) >= 25 and text.endswith(("다.", "요.", "음.", "함.", "습니다.", "입니다."))

        pick = next(
            (s for s in sentences if not same_text(s, program.name) and sentence_like(s) and not normalize.is_boilerplate_summary(s)),
            "",
        )
        # 요약으로 쓸 만한 문장이 없으면 제목을 그대로 두지 않고 비운다 — 카드에서 제목이 두 번 보이지 않게
        # (면책·서비스 안내문만 있는 글은 금액·대상·마감으로 요약을 만든다, 2026-12-10)
        program.summary = (
            pick[:180]
            if pick
            else normalize.card_summary(
                amount=program.amount, target=program.target, end=program.apply_end, category=program.category
            )
        )


# ── 원문 다시 채우기 ────────────────────────────────────────
REFILL_TRIES = 3  # 다시 받기를 이만큼 실패한 글은 더 두드리지 않는다 — 일시 장애 한 번으로 굳히지 않게 3번까지


def refill_targets(states: Iterable[dict[str, Any]], *, today: dt.date | None = None) -> list[dict[str, Any]]:
    """원문을 다시 채울 글 — 공개·대기 상태이고 마감 전인데 전문이 아닌 글. 대기(pending) 먼저 → 조회수 많은 것.

    한 번 이상 실패한 글(meta 에 tries)은 아직 시도하지 않은 글 뒤로 보낸다.
    """
    found = [
        state
        for state in states
        if str(state.get("status") or "") in (PENDING_STATUS, "published", "draft")
        and not source.is_full(state)
        and not is_closed_notice(state.get("apply_end") or state.get("deadline"), today=today)
    ]
    found.sort(
        key=lambda s: (
            any(item.get("tries") for item in s.get("attachment_meta") or []),
            s.get("status") != PENDING_STATUS,
            -int(s.get("views") or 0),
            str(s.get("id")),
        )
    )
    return found


def source_refill(
    db: Any,
    *,
    limit: int = 10,
    budget: float = 240,
    dry_run: bool = False,
    timeout: float = 40,
    today: dt.date | None = None,
    log: Any = None,
    clock: Any = time.monotonic,
) -> dict[str, Any]:
    """옛 한도(파일 3개·4만 자)로 저장된 원문을 저장된 첨부 주소로 다시 받아 전문으로 채운다.

    한 번에 limit 건·budget 초만 쓰고 멈춘다. 상태는 DB(attachment_meta 의 full)에 남아 다음 실행이 이어서 한다.
    공사 목록·상세는 다시 부르지 않는다 — 저장된 `attachments[].url` 만 받고, 수집과 같은 함수로 읽는다.
    못 읽은 글은 있던 원문을 지우지 않고 meta 에 실패 횟수(tries)를 남긴다 — REFILL_TRIES 번까지 다음 실행이 다시 시도하고,
    그 뒤에는 full 표시를 붙여 더 두드리지 않는다.
    해설·금액은 건드리지 않는다 — attachment_hash 가 바뀌므로 AI 대기열(ai_refine.queue)이 다시 쓴다.
    """
    from .sources.base import Attachment, extract_attachments

    targets = refill_targets(db.program_states(), today=today)
    report: dict[str, Any] = {"filled": [], "failed": [], "remaining": len(targets), "dry_run": dry_run}
    started = clock()
    for state in targets[: limit or None]:
        if clock() - started > budget:
            break
        program_id = str(state["id"])
        if dry_run:
            if log:
                log(f"  대상 {program_id} ({state.get('status')})")
            continue
        rows = db.programs_by_ids([program_id])
        if not rows:
            continue
        row = rows[0]
        items = [
            Attachment(name=str(item.get("name") or ""), url=str(item.get("url") or ""))
            for item in row.get("attachments") or []
            if isinstance(item, dict)
        ]
        text, meta = extract_attachments(items, timeout=timeout)
        # 내려받기 실패가 섞여 원문이 오히려 줄었으면(주 공고문을 못 받은 경우) 있던 원문을 덮어쓰지 않는다
        lost = any(item.get("error") for item in meta) and len(text) < len(str(row.get("attachment_text") or ""))
        done = True  # 이 글이 대상에서 빠지는가
        if text and not lost:
            key = "filled"
            fields: dict[str, Any] = {
                "attachment_text": text,
                "attachment_meta": meta,
                "attachment_hash": row_to_program({**row, "attachment_text": text}).attachment_hash(),
            }
        else:
            key = "failed"
            old_meta = [item for item in row.get("attachment_meta") or [] if isinstance(item, dict)]
            failed: list[dict[str, Any]] = []
            for item in meta:
                if item.get("ok"):
                    continue
                # 실패 횟수는 DB 에 있던 같은 파일(같은 url, 없으면 같은 이름)에서 이어 센다
                before = next((m for m in old_meta if m.get("url") == item.get("url")), None) or next(
                    (m for m in old_meta if m.get("name") == item.get("name")), {}
                )
                record = {**item, "tries": int(before.get("tries") or 0) + 1}
                if record["tries"] < REFILL_TRIES:
                    record.pop("full", None)  # 아직 굳히지 않는다 — 다음 실행이 다시 시도한다
                failed.append(record)
            done = all(item.get("full") for item in failed)  # 못 읽은 파일이 없으면(받을 첨부가 없다) 다시 해도 같다
            kept = [item for item in old_meta if item.get("ok")]
            if done:
                kept = [{**item, "full": True, "truncated": True} for item in kept]
            fields = {"attachment_meta": kept + failed}
        if not db.patch_program(program_id, fields, content_hash=str(row.get("content_hash") or "")):
            continue  # 그사이 원문이 바뀌었다 — 다음 수집·다음 실행이 맡는다
        report[key].append(program_id)
        if done:
            report["remaining"] -= 1
        if log:
            log(f"  {key} {program_id} — 첨부 {len(meta)}건 · 본문 {len(text):,}자")
    return report


# ── 2차 가공 ────────────────────────────────────────────────
def refine_rows(rows: Iterable[dict[str, Any]]) -> tuple[list[dict[str, Any]], int]:
    """스냅샷 행들을 다시 가공한다 — 가공 결과가 달라진 행 수를 함께 돌려준다."""
    out: list[dict[str, Any]] = []
    changed = 0
    for row in rows:
        program = row_to_program(row)
        # 저장된 원문은 전문이다 — 규칙 초안은 전문 저장 전과 같은 분량(RULE_CHARS)만 읽는다
        if len(program.attachment_text) > RULE_CHARS:
            program.attachment_text = program.attachment_text[:RULE_CHARS].rstrip() + "…"
        refined = refine.refine_program(program)
        new_row = dict(row)
        new_row["guide"] = refined["guide"]
        new_row["pitfalls"] = refined["pitfalls"]
        new_row["checklist_docs"] = refined["checklist_docs"]
        # 금액 칸이 빈 글은 해설의 guide.rent 값으로 채운다 (2026-12-06)
        _fill_numbers_from_guide(program, refined)
        if not new_row.get("deposit_min") and program.deposit_min:
            new_row["deposit_min"], new_row["deposit_max"] = program.deposit_min, program.deposit_max
        if not new_row.get("rent_min") and program.rent_min:
            new_row["rent_min"], new_row["rent_max"] = program.rent_min, program.rent_max
        if not new_row.get("amount") and program.amount:
            new_row["amount"] = program.amount
        new_row["guide"]["attachment_hash"] = row.get("attachment_hash") or ""
        if new_row.get("guide") != row.get("guide") or new_row.get("pitfalls") != row.get("pitfalls"):
            changed += 1
        out.append(new_row)
    return out, changed


# ── 반영 ────────────────────────────────────────────────────
def upsert_payload(row: dict[str, Any]) -> dict[str, Any]:
    """home_upsert_program(payload) — DB 함수가 읽는 키만 담는다."""
    # 공급 유형은 화면 탭 6종으로 맞춰서 보낸다(단일 소스: normalize.CATEGORIZATION).
    #   공사가 주는 '매입임대'·'전세임대'·'공공임대'·'통합공공임대' 같은 옛 이름이 그대로 들어가면
    #   홈 유형 칩·배지·유형 페이지 숫자가 서로 어긋난다 (2026-12-05: 4건 남음).
    raw_category = str(row.get("category") or "")
    category = normalize.canonical_category(raw_category) or raw_category
    payload = {
        "id": row.get("id") or "",
        "slug": row.get("slug") or slug_for(str(row.get("source") or ""), str(row.get("source_id") or "")),
        "source": row.get("source") or "",
        "source_id": row.get("source_id") or "",
        "name": normalize.normalized_title(row.get("name") or ""),
        "url": row.get("url") or "",
        "category": category,
        "region": row.get("region") or "전국",
        "district": row.get("district") or "",
        "provider_name": row.get("provider_name") or row.get("provider") or "",
        "managing_agency": row.get("managing_agency") or row.get("agency") or "",
        "complex_name": row.get("complex_name") or "",
        "contact": row.get("contact") or "",
        "target": row.get("target") or "",
        "amount": row.get("amount") or "",
        "summary": row.get("summary") or "",
        "apply_method": row.get("apply_method") or "",
        "apply_start": row.get("apply_start") or "",
        "apply_end": row.get("apply_end") or "",
        "deadline": row.get("deadline") or "",
        "status": row.get("status") or "published",
        "views": int(row.get("views") or 0),
        "posted_at": row.get("posted_at") or "",
        "hashtags": list(row.get("hashtags") or []),
        "attachments": list(row.get("attachments") or []),
        "attachment_text": row.get("attachment_text") or "",
        "attachment_meta": list(row.get("attachment_meta") or []),
        "attachment_hash": row.get("attachment_hash") or "",
        "content_hash": row.get("content_hash") or "",
        "content_html": row.get("content_html") or "",
        "deposit_min": row.get("deposit_min"),
        "deposit_max": row.get("deposit_max"),
        "rent_min": row.get("rent_min"),
        "rent_max": row.get("rent_max"),
        "extra": dict(row.get("extra") or {}),
        "collected_at": row.get("collected_at") or "",
        "source_updated_at": row.get("source_updated_at") or "",
        "registered_at": row.get("registered_at") or "",
    }
    # 첨부를 읽지 않은 수집(--no-text, refine.yml)은 attachment_meta 가 빈 목록이다. 그대로 보내면
    # DB 함수가 빈 배열로 덮어써 원문 전문 상태(full·tries)가 지워진다 — 이때는 칸을 싣지 않아 DB 값을 둔다.
    if not payload["attachment_text"] and not payload["attachment_meta"]:
        del payload["attachment_meta"]
    return payload


def refined_payload(row: dict[str, Any]) -> dict[str, Any]:
    """home_apply_refined(payload) — 해설 컬럼 + refined_at 갱신."""
    guide = dict(row.get("guide") or {})
    guide.setdefault("attachment_hash", row.get("attachment_hash") or "")
    return {
        "id": row.get("id") or "",
        "content_hash": row.get("content_hash") or "",
        "attachment_hash": row.get("attachment_hash") or "",
        "target": row.get("target") or "",
        "amount": row.get("amount") or "",
        "pitfalls": list(row.get("pitfalls") or []),
        "checklist_docs": list(row.get("checklist_docs") or []),
        "guide": guide,
    }


# ── AI 가 쓴 뒤에만 공개 ────────────────────────────────
# 새 글은 'pending' 으로 들어간다 — 화면(VISIBLE_STATUS)·공개 RLS 에 없는 값이라 어디에도 안 나온다.
# AI 2차 가공(ai_refine.apply)이 검사를 통과한 해설을 쓰면 그때 'published' 가 된다.
PENDING_STATUS = "pending"
SKIPPED_STATUS = "skipped"  # AI 가 "이 글은 올리지 않는다"고 판단한 글 — 원문이 바뀌면 다시 pending
AI = "ai"


def is_ai(state: dict[str, Any] | None) -> bool:
    return bool(state) and (state or {}).get("refined_by") == AI


def upsert_status(row: dict[str, Any], state: dict[str, Any] | None) -> str | None:
    """규칙 경로가 home_upsert_program 에 실어 보낼 status — None 이면 싣지 않는다(DB 값 유지).

    규칙 경로는 글을 공개로 올리지 못한다: 새 글은 pending, AI 를 기다리는 글은 그대로 둔다.
    이미 공개돼 있던 글(AI 도입 전 글 포함)의 상태 처리는 예전과 같다.
    """
    status = str(row.get("status") or "")
    if state is None:
        return status if status == "expired" else PENDING_STATUS
    current = str(state.get("status") or "")
    if current == PENDING_STATUS:
        return "expired" if status == "expired" else None
    if current == SKIPPED_STATUS:
        changed = str(row.get("content_hash") or "") != str(state.get("content_hash") or "")
        return PENDING_STATUS if changed else None
    return status or None


def _reconcile_open_state(
    db: Supabase, row: dict[str, Any], state: dict[str, Any], counts: dict[str, int]
) -> None:
    """upsert 가 'unchanged' 로 빠져도 마감일·마감 상태는 저장값에 맞춘다.

    content_hash 는 program_to_row 가 접수 기간을 보정하기 **전에**(제목·기간·요약·주소) 계산된다.
    그래서 본문에 기간이 없어 첨부 공고문·해설의 '언제'에서 채운 글(2026-12-09 옥류서원
    `sh:314244`)은 해시가 그대로이고, home_upsert_program 은 'unchanged' 로 빠져
    apply_end·status 칸을 갱신하지 않는다 → 마감이 지난 글이 /open 에 계속 남는다.

    저장된 해시를 조건으로 그 칸만 정정한다(patch_program). 그사이 원문이 바뀌었으면
    아무것도 쓰지 않으므로 다음 수집이 원문 기준으로 다시 판단한다.
    """
    if not state:
        return
    stored_hash = str(state.get("content_hash") or "")
    if not stored_hash:
        return
    fields: dict[str, Any] = {}
    new_end = str(row.get("apply_end") or "")
    if new_end and new_end != str(state.get("apply_end") or ""):
        fields["apply_end"] = new_end
    # 상태는 한 방향으로만 — 끝난 글을 내리는 쪽(expired). 되살리는 판단은 수집이 아니라 DB 값이 한다.
    if str(row.get("status") or "") == "expired" and str(state.get("status") or "") != "expired":
        fields["status"] = "expired"
    if not fields:
        return
    if db.patch_program(str(row.get("id") or ""), fields, content_hash=stored_hash):
        counts["patched"] = counts.get("patched", 0) + 1


def _reconcile_money(db: Supabase, row: dict[str, Any], state: dict[str, Any], counts: dict[str, int]) -> None:
    """저장된 요약·본문에만 금액이 있고 구조화 칸은 빈 글을 채운다.

    2026-12-12 점검(sh:314746 — 유니버설하우징 화곡 사회주택): 상세 '임대조건'은 "공고문 확인"인데
    바로 위 요약은 "보증금 5,500만원에 월 62만원"이라고 적혀 있었다. AI 가공이 요약을 쓸 때
    금액을 구조화 칸에 넣게 했지만(ai_refine._money_fields), 그 전에 이미 가공된 글은
    다음 수집이 훑을 때 이 함수가 채운다 — **비어 있는 칸만** 채우고 공고문에 없는 값을 지어내지 않는다.

    2026-12-17 (gh:930): 이 함수는 갱신(upserted != inserted)에만 돌아, 오늘 새로 들어온 글은
    요약에 "보증금 3억 893만 5,000원"이 있어도 구조화 칸·JSON-LD·계산기 프리필이 비었다.
    새로 넣은 행도 같은 규칙으로 채우고, 요약에 금액이 없으면 저장된 본문(첨부 공고문)도 본다.
    """
    stored_hash = str(state.get("content_hash") or row.get("content_hash") or "")
    if not stored_hash:
        return

    # 지금 저장된 값 — state 에 그 열이 없으면(오래된 조회·테스트) 이번 수집 행의 값으로 본다.
    # 새로 넣은 행은 state 가 비어 있으므로 row 가 지금 저장된 값이다.
    def saved(key: str) -> Any:
        return state[key] if key in state else row.get(key)

    # 2026-12-20 lh:…1154·1186 — 이미 저장된 월세가 매입임대 전환 예시 조합(보증금 100·200만원 +
    #   월 15,000원)이면 지운다. 새 추출이 월세를 비워도 DB upsert 의 coalesce 가 옛 값을 남겨
    #   재수집으로는 지워지지 않았다.
    if saved("rent_min"):
        example_deposit = (saved("deposit_min"), saved("deposit_max") or saved("deposit_min"))
        example_rent = (saved("rent_min"), saved("rent_max") or saved("rent_min"))
        # 2026-12-21 lh:…1150 — 보증금 60만원 + 월 15,000원. 숫자 조합으로는 실제 조건과 겹쳐
        # 가를 수 없으니 첨부 본문에서 그 금액이 전환 예시 문장에만 나오는지도 본다.
        saved_text = str(row.get("attachment_text") or "")
        if normalize.is_transition_example_rent(example_deposit, example_rent, text=saved_text):
            fields: dict[str, Any] = {"rent_min": None, "rent_max": None}
            saved_amount = str(saved("amount") or "")
            if "월" in saved_amount:
                # 금액 한 줄에도 예시 월세가 붙어 있으면 보증금만 남긴다
                from .sources.base import fill_amount

                only_deposit = fill_amount(
                    (example_deposit[0] or 0, example_deposit[1] or 0), (None, None)
                )
                if only_deposit and only_deposit != saved_amount:
                    fields["amount"] = only_deposit
            if db.patch_program(str(row.get("id") or ""), fields, content_hash=stored_hash):
                counts["patched"] = counts.get("patched", 0) + 1
            return

    if saved("deposit_min") and saved("rent_min"):
        return
    deposit, rent = normalize.summary_money(str(state.get("summary") or row.get("summary") or ""))
    if not (deposit[0] or rent[0]):
        # 요약이 금액을 말하지 않는 글 — 공고문(첨부) 본문의 표에서 한 번 더 본다
        deposit, rent = normalize.rent_money(str(row.get("attachment_text") or ""))
    # 요약이 "보증금 300만원"처럼 매입·전세임대 전환 예시를 옮긴 글이면 채우지 않는다(2026-12-15)
    if normalize.is_transition_example_rent(
        deposit,
        rent,
        allow_missing_monthly=normalize.is_purchase_lease(saved("category")),
    ):
        return
    fields: dict[str, Any] = {}
    if deposit[0] and not saved("deposit_min"):
        fields["deposit_min"] = deposit[0]
        fields["deposit_max"] = deposit[1] or deposit[0]
    if rent[0] and not saved("rent_min"):
        fields["rent_min"] = rent[0]
        fields["rent_max"] = rent[1] or rent[0]
    if not fields:
        return
    if not str(saved("amount") or "").strip():
        from .sources.base import fill_amount

        amount = fill_amount(
            (fields.get("deposit_min") or saved("deposit_min") or 0, fields.get("deposit_max") or saved("deposit_max") or 0),
            (fields.get("rent_min") or saved("rent_min") or 0, fields.get("rent_max") or saved("rent_max") or 0),
        )
        if amount:
            fields["amount"] = amount
    if db.patch_program(str(row.get("id") or ""), fields, content_hash=stored_hash):
        counts["patched"] = counts.get("patched", 0) + 1


_TABLE_ROW_LOCATION = re.compile(r"\d+\s*(?:\||\s).*소재|\|")


def tidy_guide_schedule(row: dict[str, Any], guide: dict[str, Any]) -> dict[str, Any]:
    """AI 가 쓴 guide.schedule 을 첨부 공고문 기준으로 정리한다 (2026-12-21).

    · 라벨 접두·자리표시 날짜(`9999.01.01`)가 남은 값을 걷어 낸다 — lh:…1105
    · 접수 기간은 apply_start·apply_end 와 맞춘다
    · GH 현장접수는 공고문의 사전예약 기간으로 맞춘다 — gh:930
    """
    if not isinstance(guide, dict):
        return guide
    schedule = guide.get("schedule")
    if not isinstance(schedule, dict) or not schedule:
        return guide
    out: dict[str, str] = {}
    for key, value in schedule.items():
        cleaned = normalize.schedule_value(value)
        if cleaned:
            out[str(key)] = cleaned
    start, end = row.get("apply_start"), row.get("apply_end")
    if start and end:
        span = f"{str(start).replace('-', '.')} ~ {str(end).replace('-', '.')}"
        aligned = normalize.aligned_period(out.get("접수") or span, start, end)
        if aligned:
            out["접수"] = aligned
    if str(row.get("source") or "") == "gh" and row.get("attachment_text"):
        from .sources import gh as gh_source

        out = gh_source.reconcile_schedule_with_notice(row.get("attachment_text"), out)
    if out == schedule:
        return guide
    updated = dict(guide)
    if out:
        updated["schedule"] = out
    else:
        updated.pop("schedule", None)
    return updated


def tidy_guide_location(row: dict[str, Any], guide: dict[str, Any]) -> dict[str, Any]:
    """guide.location 이 공고문 표 한 줄(`강동구 10 서울시 강동구 소재`)이면 공고문 기준으로 고친다.

    2026-12-21 lh:…1105: 모집지역 표의 첫 줄이 위치 칸에 그대로 들어가 금천구·은평구가 빠지고
    모집세대수(10)가 섞였다 — `units.parse_location` 이 모집지역 표를 `강동구·금천구·은평구` 로 읽는다.
    """
    if not isinstance(guide, dict):
        return guide
    text = str(row.get("attachment_text") or "")
    if not text:
        return guide
    from . import units

    parsed = units.parse_location(text)
    if not parsed:
        return guide
    current = str(guide.get("location") or "").strip()
    if current == parsed:
        return guide
    if not current or _TABLE_ROW_LOCATION.search(current):
        updated = dict(guide)
        updated["location"] = parsed
        return updated
    return guide


def tidy_guide_from_attachment(row: dict[str, Any], guide: dict[str, Any]) -> dict[str, Any]:
    """AI 해설의 기계 칸 일정·위치를 첨부 공고문과 어긋나지 않게 정리한다 — ai_refine.build_guide 가 쓴다."""
    return tidy_guide_location(row, tidy_guide_schedule(row, guide))


def attachment_fields(row: dict[str, Any]) -> dict[str, Any]:
    """이미 저장된 행의 기계 칸(대상·신청방법·임대조건)을 첨부 공고문 기준으로 다시 잡는다 (2026-12-21).

    원문이 바뀌어 AI 대기열로 다시 올라온 글은 수집 upsert 를 거치지 않아 저장된 target·apply_method·
    rent 가 옛 추출값 그대로 남는다(`lh:…1105` 의 '청년, 한부모가족, 일반' · `gh:930` 의 '고령자').
    `ai_refine.apply` 가 다시 가공된 글을 반영할 때 이 값을 함께 PATCH 한다.
    """
    source = str(row.get("source") or "")
    text = str(row.get("attachment_text") or "")
    if source not in ("lh", "sh", "gh") or not text:
        return {}
    from .sources import gh as gh_source
    from .sources import lh as lh_source
    from .sources import sh as sh_source

    module = {"lh": lh_source, "sh": sh_source, "gh": gh_source}[source]
    fields: dict[str, Any] = {}
    target = module.target_from_attachment(text, str(row.get("name") or ""))
    if target and target != str(row.get("target") or "").strip():
        fields["target"] = target
    method = module.apply_method(text, default="")
    if method and method != str(row.get("apply_method") or "").strip():
        fields["apply_method"] = method
    deposit = (row.get("deposit_min"), row.get("deposit_max") or row.get("deposit_min"))
    rent = (row.get("rent_min"), row.get("rent_max") or row.get("rent_min"))
    if rent[0] and normalize.is_transition_example_rent(deposit, rent, text=text):
        fields["rent_min"] = None
        fields["rent_max"] = None
        saved_amount = str(row.get("amount") or "")
        if "월" in saved_amount:
            from .sources.base import fill_amount

            only_deposit = fill_amount((deposit[0] or 0, deposit[1] or 0), (None, None))
            if only_deposit:
                fields["amount"] = only_deposit
    return fields


def _reconcile_target(
    db: Supabase, row: dict[str, Any], state: dict[str, Any], counts: dict[str, int]
) -> None:
    """upsert 가 'unchanged' 로 빠져도 첨부 공고문에서 확인한 지원대상은 맞춘다 (2026-12-21).

    home_upsert_program 의 unchanged 경로는 target·amount 를 덮지 않는다. 첨부가 그대로인 글에서
    규칙이 바뀐 뒤(`lh:…1105` 의 '청년, 한부모가족, 일반' 오태깅) 다음 수집이 와도 target 이 옛 값으로
    남았다 — 출처 모듈이 첨부에서 확인한 값과 같을 때만 그 칸을 PATCH 한다.
    """
    if not state:
        return
    stored_hash = str(state.get("content_hash") or row.get("content_hash") or "")
    if not stored_hash:
        return
    target = str(row.get("target") or "").strip()
    saved = str(state.get("target") or "").strip()
    if not target or target == saved:
        return
    source = str(row.get("source") or "")
    text = str(row.get("attachment_text") or "")
    if source not in ("lh", "sh", "gh") or not text:
        return
    from .sources import gh as gh_source
    from .sources import lh as lh_source
    from .sources import sh as sh_source

    module = {"lh": lh_source, "sh": sh_source, "gh": gh_source}[source]
    attached = module.target_from_attachment(text, str(row.get("name") or ""))
    if attached and attached == target:
        if db.patch_program(str(row.get("id") or ""), {"target": target}, content_hash=stored_hash):
            counts["patched"] = counts.get("patched", 0) + 1


def apply_rows(
    rows: Iterable[dict[str, Any]],
    db: Supabase | None,
    *,
    dry_run: bool = False,
    max_new: int = 30,
    close_expired: bool = True,
    applied: list[dict[str, Any]] | None = None,
) -> dict[str, int]:
    """스냅샷을 DB 에 반영한다.

    규칙 경로는 글을 공개로 올리지 못한다 — 새 글은 status='pending'(비공개)으로 들어가고,
    AI 가 쓴 해설(guide.refined_by == "ai")·함정·서류·요약은 규칙 값으로 덮어쓰지 않는다(kept_ai).
    공개는 ai_refine.apply 가 한다.

    max_new     : 오늘(KST) 만든 글 중 이미 공개된 글이 이만큼이면 새 글을 더 넣지 않는다(기본 30, 0 이면 제한 없음).
                  새 글은 pending 으로 들어가므로, AI 가 그날 공개한 글 수가 상한에 닿았을 때만 걸린다.
                  새 글만 막는다 — 이미 있는 글의 갱신은 몇 건이든 그대로 반영한다.
    close_expired: 반영이 끝나면 마감일 지난 글을 status='expired' 로 내린다.
                   (수집이 매일 30건뿐이라, 수집에서 밀려난 글은 마감이 지나도 목록에 남는다)
    applied      : 넣으면 실제로 반영된 행을 여기에 모은다 — IndexNow 로 알릴 주소를 만들 때 쓴다.
    """
    counts = {
        "uploaded": 0, "inserted": 0, "refined": 0, "stale": 0, "missing": 0, "skipped": 0, "closed": 0, "errors": 0,
        "kept_ai": 0, "patched": 0,
    }
    rows = list(rows)
    # 글마다 지금 상태를 먼저 읽는다 — 새 글인지, AI 가 쓴 해설이 있는지에 따라 쓰는 것이 달라진다.
    # 못 읽으면 "새 글을 공개로 올리는" 사고가 날 수 있으므로 여기서 멈춘다(SupabaseError 를 그대로 올린다).
    states: dict[str, dict[str, Any]] = {}
    if db is not None and not dry_run:
        states = {
            str(state.get("id")): state
            for state in db.program_states([str(row.get("id") or "") for row in rows if row.get("id")])
        }
    for row in rows:
        if dry_run or db is None:
            counts["uploaded"] += 1
            counts["refined"] += 1
            continue
        state = states.get(str(row.get("id") or ""))
        payload = upsert_payload(row)
        keep_ai = is_ai(state)
        if keep_ai and str((state or {}).get("summary") or "").strip():
            # AI 가 쓴 요약도 규칙 요약으로 덮지 않는다 — 목록 카드가 공고문 머리말
            # ("(기준일) 모집공고일은 …", "자세한 활용 방법은 …")로 바뀌어 있었다(2026-12-11 /open 35건 중 14건).
            # 요약은 upsert payload 로 들어가므로 upsert 전에 뺀다. 저장된 요약이 비었으면 규칙 값으로 채운다.
            payload.pop("summary", None)
        status = upsert_status(row, state)
        if status is None:
            payload.pop("status", None)
        else:
            payload["status"] = status
        try:
            upserted = db.upsert_program(payload, max_new=max_new)
        except Exception:  # noqa: BLE001 — 호출부에서 요약해 보고한다
            counts["errors"] += 1
            continue
        counts["uploaded"] += 1
        if upserted == "skipped":
            # 하루 상한을 넘은 새 글 — 넣지 않았으니 해설도 반영하지 않는다
            counts["skipped"] += 1
            continue
        if applied is not None:
            applied.append(row)
        if upserted == "inserted":
            counts["inserted"] += 1
            # 새로 넣은 행도 요약·본문에만 금액이 있으면 구조화 칸을 채운다 — 화면 '임대조건'이
            # '공고문 확인'으로 비지 않게(2026-12-17 gh:930: 요약은 3억 893만 5,000원, 칸은 빈칸)
            _reconcile_money(db, row, {}, counts)
        else:
            # 해시가 그대로여 'unchanged' 로 빠진 글도 마감일·마감 상태는 맞춘다(옥류서원 사례)
            _reconcile_open_state(db, row, state or {}, counts)
            # 요약에만 금액이 있는 글은 구조화 칸(임대조건)도 맞춘다 — 화면이 '공고문 확인'으로 비지 않게(2026-12-12)
            _reconcile_money(db, row, state or {}, counts)
            # 첨부 공고문에서 확인한 지원대상은 unchanged 경로에서도 맞춘다 (2026-12-21 lh:…1105)
            _reconcile_target(db, row, state or {}, counts)
        refined = refined_payload(row)
        if keep_ai:
            # AI 가 쓴 해설·함정·서류를 규칙 초안으로 덮어쓰지 않는다 — 확인 시각(refined_at)만 찍는다.
            # 원문이 바뀌었으면 AI 대기열(ai_refine.queue)에 changed 로 다시 오른다.
            for key in ("guide", "pitfalls", "checklist_docs"):
                refined.pop(key, None)
            counts["kept_ai"] += 1
        try:
            result = db.apply_refined(refined)
        except Exception:  # noqa: BLE001
            counts["errors"] += 1
            continue
        if result == "applied":
            counts["refined"] += 1
        elif result == "stale":
            counts["stale"] += 1
        else:
            counts["missing"] += 1

    if not dry_run and db is not None and close_expired:
        try:
            counts["closed"] = db.close_expired()
        except Exception:  # noqa: BLE001 — 마감 정리는 실패해도 반영 결과를 버리지 않는다
            counts["errors"] += 1
    return counts


# ── 정정공고 승계 ────────────────────────────────────────────
def amendment_groups(rows: Iterable[dict[str, Any]]) -> dict[tuple[str, ...], list[dict[str, Any]]]:
    """같은 공고의 정정판을 한 묶음으로 모은다 — 키는 시도·시군구·단지·기본 이름(normalize.amendment_key).

    LH·SH 는 공고를 고칠 때 `[정정공고]` 를 붙인 글을 새로 올린다. 원 공고도 그대로 남아
    같은 단지·같은 공고가 두 페이지로 공개되고, 사이트맵·검색 결과에 중복이 쌓인다
    (2026-12-05: 대전 유성타워 원본 `…1075` + 정정 `…1111`, 유성구 원본 `…1036` + 정정 `…1135`).

    · 단지 칸이 빈 글은 같은 (공사·시도·시군구·기본 이름)의 다른 글에서 단지를 빌려 온다.
      정정 글은 상세의 공급정보 표가 비어 단지가 들어오지 않는 경우가 있다(2026-12-06 유성타워).
      같은 이름의 단지가 둘 이상이면 어느 쪽인지 알 수 없으므로 비워 둔다(추측해서 합치지 않는다).
    """
    items = [row for row in rows if row.get("id")]
    sites: dict[tuple[str, str, str, str], set[str]] = {}
    for row in items:
        site = normalize.amendment_base_name(row.get("complex_name"))
        if site:
            sites.setdefault(_amendment_name_key(row), set()).add(site)

    groups: dict[tuple[str, str, str, str], list[dict[str, Any]]] = {}
    for row in items:
        site = row.get("complex_name")
        if not normalize.amendment_base_name(site):
            siblings = sites.get(_amendment_name_key(row)) or set()
            if len(siblings) == 1:
                site = next(iter(siblings))
        key = normalize.amendment_key(
            row.get("name"),
            row.get("region"),
            row.get("district"),
            site,
            row.get("source"),
        )
        groups.setdefault(key, []).append(row)
    return groups


def _amendment_name_key(row: dict[str, Any]) -> tuple[str, str, str, str]:
    """단지를 빼고 본 묶음 키 — 빈 단지 칸을 같은 공고의 다른 글에서 채울 때 쓴다."""
    return (
        normalize.clean(row.get("source")),
        normalize.clean(row.get("region")),
        normalize.clean(row.get("district")),
        normalize.amendment_base_name(row.get("name")),
    )


def _amendment_order(row: dict[str, Any]) -> tuple[str, str, str]:
    """정정판 중 가장 최근 글을 고르는 순서 — 게시일 → 수집일 → id."""
    return (
        str(row.get("posted_at") or ""),
        str(row.get("collected_at") or ""),
        str(row.get("source_id") or row.get("id") or ""),
    )


def supersede_amendments(
    rows: Iterable[dict[str, Any]],
    db: Any,
    *,
    log: Any = None,
) -> list[str]:
    """정정공고가 공개 중이면 같은 공고의 옛 글을 목록에서 내린다.

    · 가장 최근 정정판만 `published` 로 두고, 원 공고·지난 정정판은 `expired` 로 내린다.
    · 내린 글에는 `extra.superseded_by`(정정판 slug·이름)를 남겨, 상세 페이지가 "정정공고로 대체되었습니다"와
      함께 지금 유효한 공고로 보내 준다(주소는 살아 있고 검색·사이트맵에서만 빠진다).
    · 목록 화면은 이미 web/lib/amendments.ts 가 한 장으로 합치지만, 상세 페이지·사이트맵·IndexNow 까지
      중복이 남지 않게 하려면 DB 상태를 내리는 편이 맞다(2026-12-05 사용자 승인).

    돌려주는 값: 내려간 글 id (IndexNow 에서 빼기 위해). home_supersede_program RPC(006) 가 없으면 빈 목록.
    """
    retired: list[str] = []
    for members in amendment_groups(rows).values():
        amendments = [row for row in members if normalize.is_amendment(row.get("name"))]
        if not amendments or len(members) < 2:
            continue
        primary = max(amendments, key=_amendment_order)
        ids = [str(row["id"]) for row in members if row.get("id") and str(row["id"]) != str(primary.get("id"))]
        if not ids:
            continue
        try:
            gone = db.supersede_program(ids, str(primary.get("slug") or ""), str(primary.get("name") or ""))
        except Exception as error:  # noqa: BLE001 — 승계는 실패해도 반영 결과를 버리지 않는다
            if log:
                log(f"  정정공고 승계 건너뜀 — {error}")
            continue
        retired.extend(ids[:gone] if gone else ids)
        # 내려간 건수·0건을 모두 남긴다 — 0건은 RPC(006) 가 없거나 대상이 이미 내려간 경우인데,
        # 로그가 없으면 다음 날에도 "승계가 돌았는지" 알 수 없다(2026-12-17).
        if log:
            if gone:
                log(f"  정정공고 승계 — {primary.get('name')[:40]} 로 {gone}건 내림")
            else:
                log(
                    f"  정정공고 승계 — {primary.get('name')[:40]} 내려간 행 0건"
                    f" (대상 {len(ids)}건 · home_supersede_program(006) 응답 0)"
                )
    return retired
