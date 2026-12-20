"""수집·첨부 추출·2차 가공 CLI.

  python -m home_data sources                                    # 등록된 공사·게시판 보기
  python -m home_data collect --source all --limit 30 --out ../web/data/programs.json
  python -m home_data collect --source lh --limit 5 --no-text    # 첨부는 받지 않고 목록·상세만
  python -m home_data collect --include-closed                  # 마감된 공고도 함께(기본은 마감일 지난 공고 제외)

**같은 날 두 번 수집하지 않는다** — 오늘(KST) 이미 정상 수집한 소스는 건너뛴다. 수집 이력은
`data/collect-state.json` 에 남기고 날짜는 KST 로 비교한다. 정말 한 번 더 받으려면 `--force`.
워크플로 파일은 고칠 필요가 없다 — 가드는 코드(collect) 안에 있다.
  python -m home_data extract downloads/공고문.hwp               # 첨부 텍스트 확인
  python -m home_data fetch-attachment <url> --name 공고문.pdf    # 받아서 텍스트까지

  청약·입주 후기·팁(네이버 블로그 → 1인칭 각색):
  python -m home_data reviews --programs data/programs.json --limit 2 --out data/reviews.json
  python -m home_data reviews-rewrite --in data/reviews.json --out data/review_tips.json
  python -m home_data reviews-apply --in data/review_tips.json            # SUPABASE 키 필요
  python -m home_data reviews-apply --in data/reviews.json --dry-run      # 키 없이 모양 확인

  2차 가공(규칙이 바뀌었을 때 스냅샷 전체를 다시):
  python -m home_data refine --in ../web/data/programs.json --out ../web/data/programs.json
  python -m home_data apply-refined --in ../web/data/programs.json            # SUPABASE 키 필요
  python -m home_data apply-refined --in ../web/data/programs.json --dry-run  # 키 없이 확인
  python -m home_data apply-refined --in ../web/data/programs.json --max-new 30  # 하루 신규 상한(기본 30)
  ※ apply-refined 는 글을 공개로 올리지 못한다 — 새 글은 비공개(pending)로 들어가고 규칙 해설은 AI 가 읽는 초안이다.

  AI 2차 가공(통과한 글만 공개 — docs/ai-refine.md). 피클과 Claude(MCP)가 같은 함수(ai_refine.py)를 탄다:
  python -m home_data ai-export --limit 20 --budget-chars 300000 --out pending_refine.json  # 가공할 글·규칙·초안·원문 조각 (= MCP refine_next)
  python -m home_data ai-apply --in refined_ready.json [--dry-run]       # 검사·반영·공개       (= MCP refine_save)
  python -m home_data mcp                                               # MCP 서버(stdio) — pip install "mcp>=2.3,<3"
  python -m home_data apply-refined --in ../web/data/programs.json --no-indexnow  # 검색엔진 알림 생략

  원문 다시 채우기(옛 한도로 잘려 저장된 글 — 한 번에 조금씩, 상태는 DB 에 남아 다음 실행이 이어서 한다):
  python -m home_data source-refill --limit 10 --budget 240 [--dry-run]  # SUPABASE 키 필요

  내림 목록(규칙 변경 전에 들어간 글 정리 — 입력 파일 옆 retired.json 을 자동으로 읽는다):
  python -m home_data apply-refined --in data/programs.json --retire data/retired.json

  계산기 기준값(전환이율·도시근로자 소득표·자산 한도 → home_calc_rules):
  python -m home_data rules --dry-run          # 무엇이 들어갈지만 본다
  python -m home_data rules                    # DB 에 반영(멱등) — SUPABASE 키 필요
  python -m home_data rules --merge            # DB 에 있는 값 위에 바뀐 칸만 덮어쓴다

환경변수
  SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY   — DB 반영에만 쓴다
  DATA_GO_KR_API_KEY                          — (지금은 쓰지 않음) 공공데이터포털 API 교차 확인용 자리, 코드는 아직 없다
  INDEXNOW_KEY · INDEXNOW_SITE_URL            — 검색엔진 알림(기본값 있음, 보통 비워 둔다)
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
from pathlib import Path
from typing import Any

from . import ai_refine, attachments, calc_rules, collect_guard, indexnow, pipeline, reviews
from .sources import SOURCES, list_sources
from .supabase import Supabase, SupabaseError


def _write(path: Path, payload: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


# ── sources ─────────────────────────────────────────────────
def cmd_sources(_args: argparse.Namespace) -> int:
    for source in list_sources():
        print(f"{source['code']:6} {source['agency']:3} {source['label']}")
    print("\n소스 코드를 쉼표로 이어 여러 곳을 한 번에 받을 수 있습니다: --source lh,sh")
    return 0


def _log_run(
    db: object | None,
    source: str,
    *,
    started: dt.datetime | None = None,
    inserted: int = 0,
    updated: int = 0,
    unchanged: int = 0,
    errors: int = 0,
    note: str = "",
) -> None:
    """실행 한 번을 `home_collect_runs` 에 남긴다 — /admin '최근 수집'이 이 표를 읽는다(2026-12-20).

    예전에는 `supabase.log_run()` 이 정의만 있고 아무도 부르지 않아, 운영자 화면의 수집 기록 패널이
    오래된 `home_program_staging`·`home_sync_state`(0건)만 보여 주었다. 수집(collect)과 적재(apply-refined)가
    끝날 때 한 줄씩 남긴다. 기록 실패는 수집·적재를 막지 않는다(log_run 이 SupabaseError 를 삼킨다).
    """
    log = getattr(db, "log_run", None)
    if not callable(log):
        return
    now = dt.datetime.now(dt.UTC)
    try:
        log(
            {
                "source": source,
                "started_at": (started or now).isoformat(),
                "finished_at": now.isoformat(),
                "inserted": int(inserted),
                "updated": int(updated),
                "unchanged": int(unchanged),
                "errors": int(errors),
                "note": (note or "")[:500],
            }
        )
    except Exception:  # noqa: BLE001, S110 - 실행 기록은 없어도 수집을 막지 않는다
        pass


# ── 수집 ────────────────────────────────────────────────────
def cmd_collect(args: argparse.Namespace) -> int:
    codes = list(SOURCES) if args.source in ("all", "전체") else [c.strip() for c in args.source.split(",") if c.strip()]
    # 하루 한 번만 수집한다 — 오늘(KST) 이미 정상 수집한 소스는 사이트를 다시 두드리지 않는다.
    # (수동 실행 뒤 예약 크론이 또 돌던 일, 2026-12-06)
    state_file = collect_guard.state_path(args.state_dir, args.state)
    state = collect_guard.load(state_file)
    started_at = dt.datetime.now(dt.UTC)
    report: dict[str, Any] = {}
    rows = pipeline.collect(
        sources=codes,
        limit=args.limit,
        with_text=not args.no_text,
        timeout=args.timeout,
        skip_closed=not args.include_closed,
        log=lambda message: print(message, flush=True),
        force=args.force,
        state=state,
        report=report,
    )
    for code, result in (report.get("sources") or {}).items():
        collect_guard.mark(
            state,
            code,
            ok=bool(result.get("ok")),
            error=result.get("error"),
            count=result.get("count"),
        )
        # 운영자 화면(/admin)의 '최근 수집' — 출처별로 한 줄 남긴다(2026-12-20)
        count = int(result.get("count") or 0)
        _log_run(
            Supabase.from_env(),
            code,
            started=started_at,
            unchanged=count,
            errors=0 if result.get("ok") else 1,
            note=f"{count}건 수집" if result.get("ok") else f"실패 — {str(result.get('error') or '')[:200]}",
        )
    if not collect_guard.save(state_file, state):
        print(f"  ! 수집 이력을 남기지 못했습니다({state_file}) — 다음 실행이 다시 받습니다", file=sys.stderr, flush=True)
    if not rows:
        if report.get("skipped"):  # 오늘 이미 수집해 건너뛴 것뿐 — 실패가 아니다
            print("오늘은 이미 수집을 마쳤습니다 — 건너뜁니다 (--force 로 다시 받기)")
            _write(Path(args.out), [])
            return 0
        print("수집된 공고가 없습니다 — 네트워크·사이트 구조를 확인하세요", file=sys.stderr)
        return 1
    _write(Path(args.out), rows)
    print(f"\n{len(rows)}건 → {args.out}")
    by_agency: dict[str, int] = {}
    for row in rows:
        by_agency[row.get("managing_agency") or "?"] = by_agency.get(row.get("managing_agency") or "?", 0) + 1
    print("  " + " · ".join(f"{k} {v}건" for k, v in sorted(by_agency.items())))
    with_text = sum(1 for row in rows if row.get("attachment_text"))
    print(f"  첨부 본문 추출 {with_text}건 / {len(rows)}건")
    return 0


# ── 첨부 ────────────────────────────────────────────────────
def cmd_extract(args: argparse.Namespace) -> int:
    data = Path(args.path).read_bytes()
    extraction = attachments.extract_text(Path(args.path).name, data)
    print(f"{attachments.kind_of(Path(args.path).name, data)} · {extraction.method} · {len(extraction.text):,}자")
    for warning in extraction.warnings:
        print(f"  ! {warning}")
    print("-" * 60)
    print(extraction.text[: args.chars])
    return 0


def cmd_fetch_attachment(args: argparse.Namespace) -> int:
    downloaded = attachments.fetch_attachment(args.url)
    extraction = attachments.extract_text(args.name or downloaded.name, downloaded.data)
    print(f"{downloaded.name} · {len(downloaded.data):,} bytes · {extraction.method} · {len(extraction.text):,}자")
    print("-" * 60)
    print(extraction.text[: args.chars])
    return 0


# ── 2차 가공 ────────────────────────────────────────────────
def cmd_refine(args: argparse.Namespace) -> int:
    rows = pipeline.load_rows(args.input)
    refined, changed = pipeline.refine_rows(rows)
    _write(Path(args.out), refined)
    print(f"{len(refined)}건 가공 · {changed}건 갱신 → {args.out}")
    return 0


def _retired_ids(path: Path) -> list[str]:
    """retired.json — 목록에서 내릴 글 id 목록.

    모양: {"retired": [{"id": "sh:314317", "reason": "..."}, ...]} 또는 ["sh:314317", ...]
    """
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        print(f"  {path.name} 을 읽지 못했습니다 — {error}", file=sys.stderr)
        return []
    rows = data.get("retired") if isinstance(data, dict) else data
    ids: list[str] = []
    for row in rows or []:
        if isinstance(row, str):
            ids.append(row)
        elif isinstance(row, dict) and row.get("id"):
            ids.append(str(row["id"]))
    return ids


def cmd_apply_refined(args: argparse.Namespace) -> int:
    rows = pipeline.load_rows(args.input)
    db = None if args.dry_run else Supabase.from_env()
    if db is None and not args.dry_run:
        print("SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 가 없습니다 — --dry-run 으로 확인만 하세요", file=sys.stderr)
        return 2
    applied: list[dict] = []
    started_at = dt.datetime.now(dt.UTC)
    try:
        counts = pipeline.apply_rows(
            rows,
            db,
            dry_run=args.dry_run,
            max_new=args.max_new,
            close_expired=not args.no_close,
            applied=applied,
        )
    except SupabaseError as error:
        print(f"DB 반영 실패: {error}", file=sys.stderr)
        return 1
    print(" · ".join(f"{key} {value}" for key, value in counts.items()))
    if not args.dry_run and db is not None:
        # 운영자 화면 '최근 수집' — 적재 결과를 한 줄 남긴다(2026-12-20)
        _log_run(
            db,
            "apply-refined",
            started=started_at,
            inserted=counts.get("inserted", 0),
            updated=max(0, counts.get("uploaded", 0) - counts.get("inserted", 0) - counts.get("skipped", 0)),
            unchanged=counts.get("kept_ai", 0),
            errors=counts.get("errors", 0),
            note=(
                f"적재 {counts.get('uploaded', 0)} · 새로 {counts.get('inserted', 0)} · 해설 {counts.get('refined', 0)}"
                f" · 오류 {counts.get('errors', 0)} · 마감 내림 {counts.get('closed', 0)}"
            ),
        )
    if not args.dry_run and db is not None:
        # 규칙이 바뀌기 전에 들어간 글 중 지금 규칙으로는 내보내면 안 되는 것 — retired.json
        retire_path = Path(args.retire) if args.retire else Path(args.input).parent / "retired.json"
        retired = _retired_ids(retire_path)
        if retired:
            try:
                gone = db.retire_programs(retired)
                print(f"  내림 {gone}건 — {retire_path.name} 목록")
            except SupabaseError as error:
                print(f"  내림 목록 반영 건너뜀 — {error}", file=sys.stderr)
    if not args.dry_run and db is not None and not args.no_supersede:
        # 정정공고가 공개 중이면 같은 공고의 옛 글을 내린다 — 두 페이지로 남지 않게(2026-12-05)
        try:
            candidates = db.amendment_candidates()
            retired_by_amendment = set(pipeline.supersede_amendments(candidates, db, log=print))
            if retired_by_amendment:
                applied[:] = [row for row in applied if str(row.get("id")) not in retired_by_amendment]
        except SupabaseError as error:
            print(f"  정정공고 승계 건너뜀 — {error}", file=sys.stderr)
    if not args.dry_run and not args.no_rules:
        # 계산기 기준값도 함께 맞춘다 — 웹은 이 표를 읽으므로, 파일(web/data/calc-rules.json)만 고쳐도
        # 다음 수집에서 DB 에 들어가 배포 없이 화면에 반영된다. 표가 없으면(004 전) 그 줄만 건너뛴다.
        try:
            synced = calc_rules.sync_rules(db, calc_rules.load_rules())
            print(f"  계산기 기준값 {len(synced)}건 반영(home_calc_rules) — {', '.join(item['slug'] for item in synced)}")
        except (calc_rules.CalcRulesError, SupabaseError) as error:
            print(f"  계산기 기준값은 건너뜀 — {error}", file=sys.stderr)
    if not args.dry_run and not args.no_indexnow:
        # 새 글·갱신 글의 주소를 검색엔진에 알린다 — 실패해도 반영 결과는 그대로 둔다.
        # 아직 공개 전(pending)인 새 글 주소는 알리지 않는다 — AI 가 쓴 뒤 ai_refine.apply 가 알린다
        try:
            states = db.program_states([str(row.get("id")) for row in applied if row.get("id")])
            visible = {state.get("id") for state in states if state.get("status") in ai_refine.VISIBLE}
            result = indexnow.submit(indexnow.program_urls([row for row in applied if row.get("id") in visible]))
        except SupabaseError as error:
            result = {"error": str(error)}
        if result.get("error"):
            print(f"  IndexNow 알림 건너뜀 — {result['error']}", file=sys.stderr)
        else:
            print(f"  IndexNow 알림 {result['submitted']}건 (HTTP {result['status']})")
    if counts.get("skipped"):
        print(f"  상한(--max-new {args.max_new})을 넘어 오늘 넣지 않은 새 글 {counts['skipped']}건 — 내일 수집에서 다시 시도된다")
    return 0


def cmd_ai_export(args: argparse.Namespace) -> int:
    """피클 쪽 AI 2차 가공 대기열 — MCP refine_next 와 같은 함수(ai_refine.queue)."""
    payload = ai_refine.queue(_require_db(), limit=args.limit, budget_chars=args.budget_chars)
    _write(Path(args.out), payload)
    print(f"AI 가공 대기 {payload['counts']} → {args.out}")
    return 0


def cmd_ai_apply(args: argparse.Namespace) -> int:
    """피클이 쓴 결과 반영 — MCP refine_save 와 같은 함수(ai_refine.apply)."""
    payload = json.loads(Path(args.input).read_text(encoding="utf-8"))
    report = ai_refine.apply(_require_db(), payload if isinstance(payload, dict) else {}, dry_run=args.dry_run)
    if args.report:
        _write(Path(args.report), report)
    print(" ".join(f"{key}={value}" for key, value in report["counts"].items()))
    for item in report["rejected"]:
        print(f"  · 반려 {item['id']} — {' · '.join(item['problems'][:3])}")
    for item in report["errors"]:
        print(f"  ! 실패 {item['id']} — {item['error']}", file=sys.stderr)
    return 0 if not report["errors"] else 1


def cmd_source_refill(args: argparse.Namespace) -> int:
    """옛 한도로 잘린 원문을 다시 받아 전문으로 채운다 — 정해진 건수·시간만 쓰고 멈춘다(pipeline.source_refill)."""
    try:
        report = pipeline.source_refill(
            _require_db(), limit=args.limit, budget=args.budget, dry_run=args.dry_run, timeout=args.timeout, log=print
        )
    except SupabaseError as error:
        print(f"원문 다시 채우기 실패: {error}", file=sys.stderr)
        return 1
    print(f"filled={len(report['filled'])} failed={len(report['failed'])} remaining={report['remaining']}")
    return 0


def cmd_mcp(args: argparse.Namespace) -> int:
    from . import mcp_server  # mcp 패키지는 이 명령에서만 필요하다

    mcp_server.main()
    return 0


def _require_db() -> Supabase:
    db = Supabase.from_env()
    if db is None:
        raise SupabaseError("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 없습니다.")
    return db


def cmd_rules(args: argparse.Namespace) -> int:
    try:
        rules = calc_rules.load_rules(args.input)
    except calc_rules.CalcRulesError as error:
        print(f"기준값 오류: {error}", file=sys.stderr)
        return 2
    if args.slug:
        if args.slug not in rules:
            print(f"'{args.slug}' 규칙이 없습니다 — {', '.join(rules)}", file=sys.stderr)
            return 2
        rules = {args.slug: rules[args.slug]}
    db = None if args.dry_run else Supabase.from_env()
    if db is None and not args.dry_run:
        print("SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 가 없습니다 — --dry-run 으로 확인만 하세요", file=sys.stderr)
        return 2
    try:
        done = calc_rules.sync_rules(db, rules, merge=args.merge, dry_run=args.dry_run)
    except SupabaseError as error:
        print(f"기준값 반영 실패: {error}", file=sys.stderr)
        print("  home_calc_rules 표가 없다면 pipeline/sql/004_calc_rules.sql 을 먼저 실행하세요", file=sys.stderr)
        return 1
    mode = "드라이런" if args.dry_run else "반영"
    for entry in done:
        merged = " (기존 값에 합침)" if entry["merged"] else ""
        print(f"  · {entry['slug']} — {entry['year']}년 · 칸 {len(entry['keys'])}개{merged}")
    print(f"{mode} — 규칙 {len(done)}건 {'확인' if args.dry_run else '저장(home_calc_rules)'}")
    return 0


# ── 후기·팁(블로그 수집 → 1인칭 각색) ─────────────────────────
def cmd_reviews(args: argparse.Namespace) -> int:
    """주제별 네이버 블로그 후보를 모아 규칙으로 1인칭 각색한 JSON 을 만든다.

    키가 없으면 빈 결과로 끝난다(수집·게시는 계속) — CI 에 키를 넣기 전에도 파이프라인이 멈추지 않게.
    """
    codes = (
        [t.code for t in reviews.TOPICS]
        if args.topic in ("all", "전체")
        else [c.strip() for c in args.topic.split(",") if c.strip()]
    )
    programs = pipeline.load_rows(args.programs) if args.programs and Path(args.programs).exists() else []
    if args.programs and not programs:
        print(f"  (공고 연결 없이 진행 — {args.programs} 가 없습니다)", flush=True)
    items: list[dict[str, Any]] = []
    skipped: list[dict[str, str]] = []
    used_programs: set[str] = set()  # 한 공고에는 한 주제의 후기만 붙인다 (2026-12-08)
    try:
        reviews._credentials()
    except reviews.ReviewError as error:
        print(f"! {error}", file=sys.stderr)
        print("  후기 수집을 건너뜁니다 — 수집·가공은 그대로 진행됩니다.", file=sys.stderr)
        _write(Path(args.out), {"version": 1, "count": 0, "items": [], "skipped": [{"reason": str(error)}]})
        return 0

    for code in codes:
        topic = reviews.topic_of(code)
        print(f"[{code}] {topic.label}", flush=True)
        try:
            found = reviews.collect_topic(topic, per_query=args.per_query, limit=args.limit)
        except reviews.ReviewError as error:
            print(f"  ! {error}", file=sys.stderr, flush=True)
            continue
        program = reviews.pick_program(topic, programs, used=used_programs)
        made = 0
        for candidate in found["candidates"]:
            # 공고 하나에 후기가 3건 이상 붙으면 상세 하단이 같은 유형의 사연으로 채워진다 — 최대 2건
            program_id = str((program or {}).get("id") or "")
            if program_id and sum(1 for row in items if str(row.get("program_id") or "") == program_id) >= 2:
                skipped.append({"url": candidate["url"], "reason": "공고당 후기 2건 제한"})
                continue
            tip = reviews.rewrite_tip(candidate["text"], topic, seed=candidate["url"])
            problems = reviews.validate_tip(tip, source_text=candidate["text"])
            if problems:
                skipped.append({"url": candidate["url"], "reason": " · ".join(problems[:3])})
                continue
            payload = reviews.build_review(
                topic=topic, item=candidate, text=candidate["text"], tip=tip, program=program
            )
            items.append(payload)
            made += 1
        if program and made:
            used_programs.add(str(program.get("id") or ""))
        print(f"  → 후보 {found['searched']}건 중 {made}건 각색", flush=True)

    items, duplicates = reviews.dedupe_tips(items)
    for dropped in duplicates:
        skipped.append({"url": "", "reason": f"중복 제외({dropped['reason']}) — {dropped['headline']}"})
    _write(
        Path(args.out),
        {
            "version": 1,
            "generated_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
            "count": len(items),
            "items": items,
            "skipped": skipped[:30],
        },
    )
    print(f"{len(items)}건 → {args.out}")
    return 0


def cmd_reviews_rewrite(args: argparse.Namespace) -> int:
    """각색 전 재료를 규칙 각색해 tips JSON 으로 만든다.

    입력 두 가지 모양을 받는다.
      · {"by_topic": {코드: [candidate, ...]}} — `reviews` 가 모은 후보(글 본문 포함)
      · {"items": [{topic, headline, body, voice, ...}]} — AI 가 다시 쓴 글(검증만 한다)
    """
    data = json.loads(Path(args.input).read_text(encoding="utf-8"))
    items: list[dict[str, Any]] = []
    rejected = 0

    for code, candidates in ((data.get("by_topic") or {}) if isinstance(data, dict) else {}).items():
        topic = reviews.topic_of(code)
        for candidate in candidates or []:
            tip = reviews.rewrite_tip(candidate.get("text", ""), topic, seed=candidate.get("url", ""))
            if reviews.validate_tip(tip, source_text=candidate.get("text", "")):
                rejected += 1
                continue
            items.append(
                reviews.build_review(topic=topic, item=candidate, text=candidate.get("text", ""), tip=tip)
            )

    for row in (data.get("items") or []) if isinstance(data, dict) else []:
        if not isinstance(row, dict):
            continue
        try:
            topic = reviews.topic_of(str(row.get("topic") or ""))
        except KeyError:
            rejected += 1
            continue
        tip = {key: row.get(key) for key in ("kind", "voice", "headline", "body", "confidence")}
        if reviews.validate_tip(tip, source_text=str(row.get("source_text") or "")):
            rejected += 1
            continue
        payload = {
            **reviews.build_review(topic=topic, item={}, text="", tip=tip),
            **{k: v for k, v in row.items() if k != "source_text"},
        }
        items.append(payload)

    items, duplicates = reviews.dedupe_tips(items)
    _write(Path(args.out), {"version": 1, "count": len(items), "rejected": rejected, "items": items})
    print(f"{len(items)}건 → {args.out} (검증 제외 {rejected}건 · 중복 제외 {len(duplicates)}건)")
    return 0


def cmd_reviews_apply(args: argparse.Namespace) -> int:
    """후기·팁 JSON 을 DB 에 적재(005). 검증에 떨어진 건은 넣지 않는다."""
    data = json.loads(Path(args.input).read_text(encoding="utf-8"))
    rows = data.get("items") if isinstance(data, dict) else data
    rows = [row for row in (rows or []) if isinstance(row, dict)]
    rows, duplicates = reviews.dedupe_tips(rows)
    if duplicates:
        print(f"  중복 제외 {len(duplicates)}건 — {' · '.join(d['headline'] for d in duplicates[:3])}")
    counts = {"inserted": 0, "updated": 0, "unchanged": 0, "rejected": 0, "errors": 0}
    db = None if args.dry_run else Supabase.from_env()
    if db is None and not args.dry_run:
        raise SupabaseError(
            "SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 없습니다. --dry-run 으로 모양만 확인할 수 있습니다."
        )
    if db is not None:
        # 아직 공개 전(pending)인 공고에는 후기를 붙이지 않는다 — 게시판 카드가 공고 이름을 내보이고 안 열리는 주소로 잇는다.
        # 공고가 공개된 뒤 같은 글이 다시 수집되면 그때 붙는다(home_upsert_review 는 빈 값으로 덮어쓰지 않는다).
        states = db.program_states(sorted({str(row["program_id"]) for row in rows if row.get("program_id")}))
        visible = {state.get("id") for state in states if state.get("status") in ai_refine.VISIBLE}
        for row in rows:
            if row.get("program_id") and row["program_id"] not in visible:
                row.update(program_id=None, program_name=None, program_slug=None)
    for row in rows:
        problems = reviews.validate_tip(row)
        if problems:
            counts["rejected"] += 1
            print(f"  · 제외 {str(row.get('headline') or '')[:30]} — {' · '.join(problems[:3])}")
            continue
        if args.dry_run or db is None:
            counts["inserted"] += 1
            continue
        try:
            result = db.upsert_review(row)
        except SupabaseError as error:
            if "home_upsert_review" in str(error):
                print(f"! 005_program_reviews.sql 을 먼저 실행해야 합니다: {error}", file=sys.stderr)
                return 2
            counts["errors"] += 1
            continue
        if result in counts:
            counts[result] += 1
        else:
            counts["errors"] += 1
    print(" ".join(f"{key}={value}" for key, value in counts.items()))
    return 0 if counts["errors"] == 0 else 1


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="home-data", description="공공임대모아 수집·가공 CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("sources", help="등록된 공사·게시판").set_defaults(func=cmd_sources)

    collect = sub.add_parser("collect", help="공고 수집")
    collect.add_argument("--source", default="all", help="lh,sh,gh 또는 all")
    collect.add_argument("--limit", type=int, default=None, help="소스마다 이만큼만")
    collect.add_argument("--no-text", action="store_true", help="첨부 본문 추출 생략")
    collect.add_argument(
        "--include-closed",
        action="store_true",
        help="이미 마감된 공고도 수집한다 (기본은 마감일이 지난 공고를 수집에서 뺀다)",
    )
    collect.add_argument("--timeout", type=float, default=40)
    collect.add_argument(
        "--force",
        action="store_true",
        help="오늘(KST) 이미 수집했어도 한 번 더 받는다 (기본은 하루 한 번만)",
    )
    collect.add_argument("--state", default="", help="수집 이력 파일 (기본: data/collect-state.json)")
    collect.add_argument("--state-dir", default="data", help="수집 이력 파일을 둘 폴더 (기본: data)")
    collect.add_argument("--out", default="../web/data/programs.json")
    collect.set_defaults(func=cmd_collect)

    extract = sub.add_parser("extract", help="첨부 파일 하나의 텍스트")
    extract.add_argument("path")
    extract.add_argument("--chars", type=int, default=2000)
    extract.set_defaults(func=cmd_extract)

    fetch = sub.add_parser("fetch-attachment", help="첨부 URL 받아서 텍스트까지")
    fetch.add_argument("url")
    fetch.add_argument("--name", default="")
    fetch.add_argument("--chars", type=int, default=2000)
    fetch.set_defaults(func=cmd_fetch_attachment)

    refine = sub.add_parser("refine", help="스냅샷 다시 가공")
    refine.add_argument("--in", dest="input", required=True)
    refine.add_argument("--out", required=True)
    refine.set_defaults(func=cmd_refine)

    apply = sub.add_parser("apply-refined", help="DB 반영")
    apply.add_argument("--in", dest="input", required=True)
    apply.add_argument("--dry-run", action="store_true")
    apply.add_argument(
        "--max-new",
        type=int,
        default=30,
        help="오늘(KST) 만든 글 중 공개된 글이 이만큼이면 새 글을 더 넣지 않는다 — 0 이면 제한 없음 (기본 30). "
        "새 글은 비공개(pending)로 들어가므로 AI 가 그날 공개한 수가 닿았을 때만 걸린다. 기존 글 갱신은 제한 없음",
    )
    apply.add_argument("--no-close", action="store_true", help="마감일 지난 글 내리기를 건너뛴다")
    apply.add_argument("--no-supersede", action="store_true", help="정정공고로 대체된 원 공고 내리기를 건너뛴다")
    apply.add_argument("--no-rules", action="store_true", help="계산기 기준값(home_calc_rules) 반영을 건너뛴다")
    apply.add_argument("--no-indexnow", action="store_true", help="검색엔진(IndexNow) 알림을 건너뛴다")
    apply.add_argument(
        "--retire",
        default=None,
        help="목록에서 내릴 글 id 파일 (기본: 입력 파일과 같은 폴더의 retired.json)",
    )
    apply.set_defaults(func=cmd_apply_refined)

    ai_export = sub.add_parser("ai-export", help="AI 2차 가공 대기열 내보내기 (피클용 — MCP refine_next 와 같다)")
    ai_export.add_argument("--out", default="pending_refine.json")
    ai_export.add_argument("--limit", type=int, default=20)
    ai_export.add_argument(
        "--budget-chars",
        type=int,
        default=ai_refine.BUDGET_CHARS,
        help="한 묶음에 싣는 원문 글자 수 예산 (기본 300000) — 넘게 되면 거기서 멈춘다(최소 1건)",
    )
    ai_export.set_defaults(func=cmd_ai_export)

    ai_apply = sub.add_parser("ai-apply", help="AI 가 쓴 결과 반영·공개 (피클용 — MCP refine_save 와 같다)")
    ai_apply.add_argument("--in", dest="input", required=True)
    ai_apply.add_argument("--report", default="")
    ai_apply.add_argument("--dry-run", action="store_true")
    ai_apply.set_defaults(func=cmd_ai_apply)

    refill = sub.add_parser("source-refill", help="옛 한도로 잘린 원문을 다시 받아 전문으로 채운다 (한 번에 조금씩)")
    refill.add_argument("--limit", type=int, default=10, help="한 번에 다시 받을 글 수 (기본 10)")
    refill.add_argument("--budget", type=float, default=240, help="쓸 시간(초) — 넘으면 다음 글을 시작하지 않는다 (기본 240)")
    refill.add_argument("--timeout", type=float, default=40)
    refill.add_argument("--dry-run", action="store_true", help="내려받지도 쓰지도 않고 대상만 본다")
    refill.set_defaults(func=cmd_source_refill)

    sub.add_parser("mcp", help="MCP 서버(stdio) — Claude 가 AI 2차 가공을 할 때").set_defaults(func=cmd_mcp)

    reviews_cmd = sub.add_parser("reviews", help="청약·입주 후기·팁 후보 수집 + 1인칭 각색")
    reviews_cmd.add_argument("--topic", default="all", help="주제 코드(쉼표) 또는 all")
    reviews_cmd.add_argument("--limit", type=int, default=3, help="주제당 후기 수")
    reviews_cmd.add_argument("--per-query", type=int, default=10)
    reviews_cmd.add_argument("--programs", default="", help="수집 스냅샷(data/programs.json) — 팁을 공고에 연결")
    reviews_cmd.add_argument("--out", default="data/reviews.json")
    reviews_cmd.set_defaults(func=cmd_reviews)

    rewrite_cmd = sub.add_parser("reviews-rewrite", help="후보 JSON → 규칙 각색 tips JSON")
    rewrite_cmd.add_argument("--in", dest="input", required=True)
    rewrite_cmd.add_argument("--out", default="data/review_tips.json")
    rewrite_cmd.set_defaults(func=cmd_reviews_rewrite)

    reviews_apply = sub.add_parser("reviews-apply", help="후기·팁 DB 반영(005)")
    reviews_apply.add_argument("--in", dest="input", required=True)
    reviews_apply.add_argument("--dry-run", action="store_true")
    reviews_apply.set_defaults(func=cmd_reviews_apply)

    rules = sub.add_parser("rules", help="계산기 기준값(web/data/calc-rules.json)을 home_calc_rules 에 반영")
    rules.add_argument("--in", dest="input", default=None, help="기준값 JSON (기본 web/data/calc-rules.json)")
    rules.add_argument("--slug", default=None, help="한 규칙만 (deposit · eligibility)")
    rules.add_argument("--merge", action="store_true", help="DB 에 있는 값 위에 칸 단위로 덮어쓴다")
    rules.add_argument("--dry-run", action="store_true", help="DB 에 쓰지 않고 무엇이 들어갈지만 본다")
    rules.set_defaults(func=cmd_rules)
    return parser


def main(argv: list[str] | None = None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
