"""수집·첨부 추출·2차 가공 CLI.

  python -m home_data sources                                    # 등록된 공사·게시판 보기
  python -m home_data collect --source all --limit 30 --out ../web/data/programs.json
  python -m home_data collect --source lh --limit 5 --no-text    # 첨부는 받지 않고 목록·상세만
  python -m home_data extract downloads/공고문.hwp               # 첨부 텍스트 확인
  python -m home_data fetch-attachment <url> --name 공고문.pdf    # 받아서 텍스트까지

  2차 가공(규칙이 바뀌었을 때 스냅샷 전체를 다시):
  python -m home_data refine --in ../web/data/programs.json --out ../web/data/programs.json
  python -m home_data apply-refined --in ../web/data/programs.json            # SUPABASE 키 필요
  python -m home_data apply-refined --in ../web/data/programs.json --dry-run  # 키 없이 확인
  python -m home_data apply-refined --in ../web/data/programs.json --max-new 30  # 하루 신규 상한(기본 30)
  python -m home_data apply-refined --in ../web/data/programs.json --no-indexnow  # 검색엔진 알림 생략

  계산기 기준값(전환이율·도시근로자 소득표·자산 한도 → home_calc_rules):
  python -m home_data rules --dry-run          # 무엇이 들어갈지만 본다
  python -m home_data rules                    # DB 에 반영(멱등) — SUPABASE 키 필요
  python -m home_data rules --merge            # DB 에 있는 값 위에 바뀐 칸만 덮어쓴다

환경변수
  SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY   — DB 반영에만 쓴다
  DATA_GO_KR_API_KEY                          — 공공데이터포털 분양임대공고문 API(교차 확인용)
  INDEXNOW_KEY · INDEXNOW_SITE_URL            — 검색엔진 알림(기본값 있음, 보통 비워 둔다)
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import attachments, calc_rules, indexnow, pipeline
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


# ── 수집 ────────────────────────────────────────────────────
def cmd_collect(args: argparse.Namespace) -> int:
    codes = list(SOURCES) if args.source in ("all", "전체") else [c.strip() for c in args.source.split(",") if c.strip()]
    rows = pipeline.collect(
        sources=codes,
        limit=args.limit,
        with_text=not args.no_text,
        timeout=args.timeout,
        log=lambda message: print(message, flush=True),
    )
    if not rows:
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


def cmd_apply_refined(args: argparse.Namespace) -> int:
    rows = pipeline.load_rows(args.input)
    db = None if args.dry_run else Supabase.from_env()
    if db is None and not args.dry_run:
        print("SUPABASE_URL · SUPABASE_SERVICE_ROLE_KEY 가 없습니다 — --dry-run 으로 확인만 하세요", file=sys.stderr)
        return 2
    applied: list[dict] = []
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
    if not args.dry_run and not args.no_rules:
        # 계산기 기준값도 함께 맞춘다 — 웹은 이 표를 읽으므로, 파일(web/data/calc-rules.json)만 고쳐도
        # 다음 수집에서 DB 에 들어가 배포 없이 화면에 반영된다. 표가 없으면(004 전) 그 줄만 건너뛴다.
        try:
            synced = calc_rules.sync_rules(db, calc_rules.load_rules())
            print(f"  계산기 기준값 {len(synced)}건 반영(home_calc_rules) — {', '.join(item['slug'] for item in synced)}")
        except (calc_rules.CalcRulesError, SupabaseError) as error:
            print(f"  계산기 기준값은 건너뜀 — {error}", file=sys.stderr)
    if not args.dry_run and not args.no_indexnow:
        # 새 글·갱신 글의 주소를 검색엔진에 알린다 — 실패해도 반영 결과는 그대로 둔다
        result = indexnow.submit(indexnow.program_urls(applied))
        if result.get("error"):
            print(f"  IndexNow 알림 건너뜀 — {result['error']}", file=sys.stderr)
        else:
            print(f"  IndexNow 알림 {result['submitted']}건 (HTTP {result['status']})")
    if counts.get("skipped"):
        print(f"  상한(--max-new {args.max_new})을 넘어 오늘 넣지 않은 새 글 {counts['skipped']}건 — 내일 수집에서 다시 시도된다")
    return 0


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


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="home-data", description="공공임대모아 수집·가공 CLI")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("sources", help="등록된 공사·게시판").set_defaults(func=cmd_sources)

    collect = sub.add_parser("collect", help="공고 수집")
    collect.add_argument("--source", default="all", help="lh,sh,gh 또는 all")
    collect.add_argument("--limit", type=int, default=None, help="소스마다 이만큼만")
    collect.add_argument("--no-text", action="store_true", help="첨부 본문 추출 생략")
    collect.add_argument("--timeout", type=float, default=40)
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
        help="오늘(KST) 새로 공개할 최대 건수 — 0 이면 제한 없음 (기본 30). 기존 글 갱신은 제한 없음",
    )
    apply.add_argument("--no-close", action="store_true", help="마감일 지난 글 내리기를 건너뛴다")
    apply.add_argument("--no-rules", action="store_true", help="계산기 기준값(home_calc_rules) 반영을 건너뛴다")
    apply.add_argument("--no-indexnow", action="store_true", help="검색엔진(IndexNow) 알림을 건너뛴다")
    apply.set_defaults(func=cmd_apply_refined)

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
