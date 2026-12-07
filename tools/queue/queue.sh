#!/usr/bin/env bash
# AI 2차 가공 대기열 도구 — 피클(키 없음)과 GitHub Actions 가 같이 쓴다. DB·API 키 없이 gh api 만 쓴다.
#
# 피클
#   tools/queue/queue.sh pull           # Actions 가 만든 대기열 → .queue/pending_refine.json
#   tools/queue/queue.sh status         # 대기열 건수·생성 시각
#   tools/queue/queue.sh push [file]    # 가공 결과(.queue/refined_ready.json)를 올리고 반영 워크플로를 깨운다
#   tools/queue/queue.sh apply          # 반영 워크플로를 손으로 한 번 돌린다
#   tools/queue/queue.sh result         # 마지막 반영 결과
# Actions (워크플로가 부른다)
#   tools/queue/queue.sh get <이름> <받을 파일>
#   tools/queue/queue.sh put <이름> <올릴 파일> [커밋 메시지]   # 대기열 브랜치가 없으면 만든다
#   tools/queue/queue.sh clear <처리한 파일>                    # 그사이 새 결과가 안 올라왔을 때만 비운다
#
# 환경변수: QUEUE_REPO(기본은 아래) · QUEUE_BRANCH(pipeline/queue) · QUEUE_DIR(.queue)
# 파일 모양·흐름: docs/ai-refine.md
set -euo pipefail

REPO=${QUEUE_REPO:-ming-99u/home_project}
SCHEMA=home-data
BRANCH=${QUEUE_BRANCH:-pipeline/queue}
ROOT=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
DIR="$ROOT/${QUEUE_DIR:-.queue}"
WORKFLOW=ai-apply.yml

die() { echo "✗ $*" >&2; exit 1; }
command -v gh >/dev/null || die "gh 가 필요합니다 (GitHub CLI)"

# 저장소의 파일 하나를 그대로 받는다 (raw — 1MB 넘는 대기열도 받는다)
fetch_file() { # $1 = 이름, $2 = 받을 파일
  mkdir -p "$(dirname "$2")"
  gh api -H "Accept: application/vnd.github.raw+json" "repos/$REPO/contents/pipeline/queue/$1?ref=$BRANCH" > "$2"
}

ensure_branch() {
  gh api "repos/$REPO/branches/$BRANCH" >/dev/null 2>&1 && return 0
  local default sha
  default=$(gh api "repos/$REPO" --jq .default_branch)
  sha=$(gh api "repos/$REPO/git/ref/heads/$default" --jq .object.sha)
  gh api -X POST "repos/$REPO/git/refs" -f ref="refs/heads/$BRANCH" -f sha="$sha" >/dev/null
  echo "✓ 대기열 브랜치를 만들었습니다: $BRANCH"
}

# 저장소의 파일 하나를 커밋한다 (있으면 덮어쓰기)
put_file() { # $1 = 이름, $2 = 올릴 파일, $3 = 커밋 메시지
  ensure_branch
  local path="pipeline/queue/$1" sha
  sha=$(gh api "repos/$REPO/contents/$path?ref=$BRANCH" --jq .sha 2>/dev/null || true)
  python3 - "$BRANCH" "$2" "$3" "$sha" <<'PY' | gh api -X PUT "repos/$REPO/contents/$path" --input - >/dev/null
import base64, json, sys
branch, src, msg, sha = sys.argv[1:5]
body = {"message": msg, "content": base64.b64encode(open(src, "rb").read()).decode(), "branch": branch}
if sha:
    body["sha"] = sha
print(json.dumps(body))
PY
}

counts() { # $1 = json 파일
  python3 - "$1" <<'PY'
import json, sys
try:
    d = json.load(open(sys.argv[1], encoding="utf-8"))
except Exception:
    print("(없음)"); raise SystemExit
print(f"items={len(d.get('items') or [])} skipped={len(d.get('skipped') or [])} "
      f"generated_at={d.get('generated_at', '-')} counts={d.get('counts', '-')}")
PY
}

stamp() { date -u +%Y-%m-%dT%H:%MZ; }

cmd=${1:-pull}
case "$cmd" in
  pull)
    fetch_file pending_refine.json "$DIR/pending_refine.json"
    echo "✓ $DIR/pending_refine.json — $(counts "$DIR/pending_refine.json")"
    ;;
  status)
    fetch_file pending_refine.json "$DIR/pending_refine.json"
    echo "대기열: $(counts "$DIR/pending_refine.json")"
    fetch_file refined_ready.json "$DIR/.ready_remote.json" 2>/dev/null || true
    echo "올려 둔 결과: $(counts "$DIR/.ready_remote.json")"
    ;;
  push)
    src=${2:-$DIR/refined_ready.json}
    [ -f "$src" ] || die "파일이 없습니다: $src"
    python3 - "$src" <<'PY' || exit 1
import json, sys
d = json.load(open(sys.argv[1], encoding="utf-8"))
rows = (d.get("items") or []) + (d.get("skipped") or [])
if not rows:
    print("✗ 반영할 건이 없습니다 (items·skipped 가 비었습니다)", file=sys.stderr); raise SystemExit(1)
if any(not (r.get("id") and r.get("content_hash")) for r in rows):
    print("✗ id·content_hash 가 빠진 항목이 있습니다 — 대기열에서 받은 값을 그대로 달아야 합니다", file=sys.stderr)
    raise SystemExit(1)
print(f"· 올릴 건 {len(rows)}개")
PY
    put_file refined_ready.json "$src" "chore(queue): AI 2차 가공 결과 $(stamp)"
    echo "✓ 올렸습니다 — 반영 워크플로를 깨웁니다"
    # 파일을 올리는 것만으로는 워크플로가 돌지 않는다. 실패해도 안전망 실행(매일 09:30 KST)이 집어 간다.
    if gh api -X POST "repos/$REPO/dispatches" -f event_type=refined-ready >/dev/null 2>&1; then
      echo "✓ 반영 워크플로 시작 (gh run list --repo $REPO --workflow=$WORKFLOW)"
    else
      echo "! 반영 워크플로를 깨우지 못했습니다 — 안전망 실행이 처리하거나 '$0 apply' 로 직접 돌리세요" >&2
    fi
    ;;
  apply)
    gh workflow run "$WORKFLOW" --repo "$REPO"
    echo "✓ $WORKFLOW 를 직접 시작했습니다"
    ;;
  result)
    fetch_file last_apply.json "$DIR/last_apply.json" || die "아직 반영 결과가 없습니다"
    python3 - "$DIR/last_apply.json" <<'PY'
import json, sys
d = json.load(open(sys.argv[1], encoding="utf-8"))
print(f"{d.get('applied_at')} · {d.get('counts')}")
for r in (d.get("rejected") or [])[:20]:
    print(f"  반려 {r.get('id')}: {' · '.join(r.get('problems') or [])}")
for e in (d.get("errors") or [])[:20]:
    print(f"  오류 {e.get('id')}: {e.get('error')}")
for key in ("stale", "missing"):
    if d.get(key):
        print(f"  {key}: {', '.join(map(str, d[key][:20]))}")
PY
    ;;
  get)
    [ $# -ge 3 ] || die "사용법: $0 get <이름> <받을 파일>"
    fetch_file "$2" "$3"
    ;;
  put)
    [ $# -ge 3 ] || die "사용법: $0 put <이름> <올릴 파일> [커밋 메시지]"
    put_file "$2" "$3" "${4:-chore(queue): $2 $(stamp)}"
    echo "✓ $2"
    ;;
  clear)
    [ $# -ge 2 ] || die "사용법: $0 clear <처리한 파일>"
    mkdir -p "$DIR"
    fetch_file refined_ready.json "$DIR/.ready_now.json"
    if cmp -s "$2" "$DIR/.ready_now.json"; then
      printf '{\n "schema": "%s/refined-ready@1",\n "items": [],\n "skipped": [],\n "note": "ai-apply 가 반영한 뒤 비웠습니다. 결과는 last_apply.json."\n}\n' "$SCHEMA" > "$DIR/.ready_empty.json"
      put_file refined_ready.json "$DIR/.ready_empty.json" "chore(queue): AI 가공 결과 반영 완료 $(stamp)"
      echo "✓ 비웠습니다"
    else
      echo "그사이 새 결과가 올라왔습니다 — 비우지 않습니다 (다음 실행이 처리)"
    fi
    ;;
  *)
    sed -n '2,15p' "$0"
    exit 2
    ;;
esac
