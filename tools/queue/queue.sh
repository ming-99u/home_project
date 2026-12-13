#!/usr/bin/env bash
# AI 2차 가공 대기열 도구 — 피클·Claude Code·Claude Duet(키 없음)과 GitHub Actions 가 같이 쓴다.
# DB·API 키 없이 gh(GitHub CLI) 로 pipeline/queue 브랜치만 오간다. 네 사이트(home·edu·biz) 가 같은 파일을 쓴다.
#
# 에이전트(피클 등)
#   tools/queue/queue.sh doctor         # gh 로그인·저장소 쓰기 권한·대기열 브랜치 확인 (처음 한 번)
#   tools/queue/queue.sh pull           # Actions 가 만든 대기열 → .queue/pending_refine.json
#   tools/queue/queue.sh status         # 대기열 건수·올려 둔 결과 (로컬 파일은 건드리지 않는다)
#   tools/queue/queue.sh push [file]    # 가공 결과(.queue/refined_ready.json)를 올리고 반영 워크플로를 깨운다
#                                       #   아직 반영 안 된 결과가 있으면 id 기준으로 합쳐 올린다(덮어쓰지 않는다)
#   tools/queue/queue.sh apply          # 반영 워크플로를 손으로 한 번 돌린다
#   tools/queue/queue.sh result         # 마지막 반영 결과
# Actions (워크플로가 부른다)
#   tools/queue/queue.sh get <이름> <받을 파일>
#   tools/queue/queue.sh put <이름> <올릴 파일> [커밋 메시지]   # 대기열 브랜치가 없으면 만든다
#   tools/queue/queue.sh clear <처리한 파일>                    # 그사이 새 결과가 안 올라왔을 때만 비운다
#
# 대기열 항목의 원문은 source_parts(조각)다 — 끝까지 읽고 조각의 receipt 를 순서대로 결과의 receipts 에 넣는다.
# 반영이 끝나면 워크플로가 다음 묶음을 올린다 — 다시 pull 하면 이어서 받는다.
#
# 환경변수: QUEUE_REPO(기본: 이 저장소의 origin) · QUEUE_BRANCH(pipeline/queue) · QUEUE_DIR(.queue)
# 파일 모양·흐름: docs/ai-refine.md · 에이전트 안내: AGENTS.md
set -euo pipefail

BRANCH=${QUEUE_BRANCH:-pipeline/queue}
ROOT=$(git rev-parse --show-toplevel 2>/dev/null || pwd)
DIR="$ROOT/${QUEUE_DIR:-.queue}"
WORKFLOW=ai-apply.yml

die() { echo "✗ $*" >&2; exit 1; }

# 저장소 — QUEUE_REPO 가 없으면 origin 주소에서 owner/name 을 읽는다(포크·이름 바꿈에도 그대로 돈다).
repo_from_origin() {
  local url
  url=$(git -C "$ROOT" remote get-url origin 2>/dev/null || true)
  url=${url%.git}
  case "$url" in
    *github.com[:/]*) printf '%s\n' "${url#*github.com[:/]}" ;;
    */git/*/*) printf '%s\n' "${url#*/git/}" ;;  # 프록시 주소(…/git/owner/name)
    *) return 1 ;;
  esac
}
REPO=${QUEUE_REPO:-$(repo_from_origin || true)}
[ -n "$REPO" ] || die "저장소를 알 수 없습니다 — QUEUE_REPO=owner/name 으로 알려 주세요"
NAME=${REPO#*/}
SCHEMA="${NAME%_project}-data"

command -v gh >/dev/null || die "gh 가 필요합니다 (GitHub CLI — GH_TOKEN 이나 gh auth login)"
command -v python3 >/dev/null || die "python3 가 필요합니다"

# 대기열 파일의 blob sha — 없으면 빈 값 (오류 응답이 sha 자리에 들어가지 않게 종료 코드로 가른다)
remote_sha() { # $1 = 이름
  local sha
  if sha=$(gh api "repos/$REPO/contents/pipeline/queue/$1?ref=$BRANCH" --jq '.sha // empty' 2>/dev/null); then
    printf '%s' "$sha"
  fi
}

# 저장소의 파일 하나를 받는다 — Git Blobs API(100MB 까지). 실패하면 받을 파일을 건드리지 않고 1 을 돌려준다.
fetch_blob() { # $1 = blob sha, $2 = 받을 파일
  mkdir -p "$(dirname "$2")"
  if gh api -H "Accept: application/vnd.github.raw" "repos/$REPO/git/blobs/$1" > "$2.part" 2>/dev/null && [ -s "$2.part" ]; then
    mv "$2.part" "$2"
    return 0
  fi
  rm -f "$2.part"
  return 1
}

fetch_file() { # $1 = 이름, $2 = 받을 파일
  local sha
  sha=$(remote_sha "$1")
  [ -n "$sha" ] || return 1
  fetch_blob "$sha" "$2"
}

ensure_branch() {
  gh api "repos/$REPO/branches/$BRANCH" >/dev/null 2>&1 && return 0
  local default sha
  default=$(gh api "repos/$REPO" --jq .default_branch)
  sha=$(gh api "repos/$REPO/git/ref/heads/$default" --jq .object.sha)
  gh api -X POST "repos/$REPO/git/refs" -f ref="refs/heads/$BRANCH" -f sha="$sha" >/dev/null
  echo "✓ 대기열 브랜치를 만들었습니다: $BRANCH"
}

# 파일 하나를 커밋한다. $4(기대 sha) 를 주면 그 sha 일 때만 쓴다(다르면 409 → 2 를 돌려준다).
# $4 를 안 주면 최신 sha 를 읽어 덮어쓰고, 409(동시 커밋 경합)는 짧게 쉬고 다시 한다.
put_file() { # $1 = 이름, $2 = 올릴 파일, $3 = 커밋 메시지, [$4 = 기대 sha]
  ensure_branch
  local path="pipeline/queue/$1" sha err attempt=1 delay=2 max=4 expect=${4-__latest__}
  while [ "$attempt" -le "$max" ]; do
    if [ "$expect" = "__latest__" ]; then sha=$(remote_sha "$1"); else sha=$expect; fi
    err=$(mktemp)
    if python3 - "$BRANCH" "$2" "$3" "$sha" <<'PY' | gh api -X PUT "repos/$REPO/contents/$path" --input - >/dev/null 2>"$err"
import base64, json, sys
branch, src, msg, sha = sys.argv[1:5]
body = {"message": msg, "content": base64.b64encode(open(src, "rb").read()).decode(), "branch": branch}
if sha:
    body["sha"] = sha
print(json.dumps(body))
PY
    then
      rm -f "$err"
      return 0
    fi
    if grep -qiE "409|sha isn't a match|does not match" "$err"; then
      rm -f "$err"
      [ "$expect" = "__latest__" ] || return 2
      if [ "$attempt" -lt "$max" ]; then
        echo "! 대기열 커밋 충돌(409) — ${delay}초 뒤 다시 올립니다 (${attempt}/${max}): $1" >&2
        sleep "$delay"
        delay=$((delay * 2))
        attempt=$((attempt + 1))
        continue
      fi
      return 1
    fi
    cat "$err" >&2
    rm -f "$err"
    return 1
  done
  return 1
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
  doctor)
    echo "저장소: $REPO (브랜치 $BRANCH, 스키마 $SCHEMA)"
    gh api "repos/$REPO" --jq '"✓ 저장소 읽기: \(.full_name)"' 2>/dev/null || die "저장소를 읽지 못했습니다 — GH_TOKEN 을 넣거나 gh auth login"
    perm=$(gh api "repos/$REPO" --jq '.permissions.push // false' 2>/dev/null || echo false)
    [ "$perm" = "true" ] && echo "✓ 쓰기 권한 있음" || echo "! 쓰기 권한을 확인하지 못했습니다 — push 가 막힐 수 있습니다"
    if gh api "repos/$REPO/branches/$BRANCH" >/dev/null 2>&1; then
      echo "✓ 대기열 브랜치 있음"
      tmp=$(mktemp -d)
      fetch_file pending_refine.json "$tmp/p.json" && echo "  대기열: $(counts "$tmp/p.json")" || echo "  대기열 파일 없음"
      rm -rf "$tmp"
    else
      echo "! 대기열 브랜치가 아직 없습니다 — 수집 워크플로가 처음 돌 때 만들어집니다"
    fi
    ;;
  pull)
    fetch_file pending_refine.json "$DIR/pending_refine.json" || die "대기열을 받지 못했습니다 — '$0 doctor' 로 확인하세요"
    echo "✓ $DIR/pending_refine.json — $(counts "$DIR/pending_refine.json")"
    ;;
  status)
    tmp=$(mktemp -d)
    trap 'rm -rf "$tmp"' EXIT
    fetch_file pending_refine.json "$tmp/pending.json" || true
    echo "대기열: $(counts "$tmp/pending.json")"
    fetch_file refined_ready.json "$tmp/ready.json" || true
    echo "올려 둔 결과(아직 반영 전이면 items>0): $(counts "$tmp/ready.json")"
    ;;
  push)
    src=${2:-$DIR/refined_ready.json}
    [ -f "$src" ] || die "파일이 없습니다: $src"
    mkdir -p "$DIR"
    remote=$(remote_sha refined_ready.json)
    rm -f "$DIR/.ready_remote.json"
    [ -z "$remote" ] || fetch_blob "$remote" "$DIR/.ready_remote.json" || true
    # 아직 반영되지 않은 결과가 브랜치에 있으면 id 기준으로 합친다(새 결과가 이긴다) — 앞선 결과를 잃지 않는다.
    python3 - "$src" "$DIR/.ready_remote.json" "$DIR/.ready_push.json" "$SCHEMA" <<'PY' || exit 1
import json, os, sys
src, remote_path, out, schema = sys.argv[1:5]
d = json.load(open(src, encoding="utf-8"))
rows = (d.get("items") or []) + (d.get("skipped") or [])
if not rows:
    print("✗ 반영할 건이 없습니다 (items·skipped 가 비었습니다)", file=sys.stderr); raise SystemExit(1)
if any(not (r.get("id") and r.get("content_hash")) for r in rows):
    print("✗ id·content_hash 가 빠진 항목이 있습니다 — 대기열에서 받은 값을 그대로 달아야 합니다", file=sys.stderr)
    raise SystemExit(1)
merged = 0
if os.path.exists(remote_path):
    try:
        old = json.load(open(remote_path, encoding="utf-8"))
    except Exception:
        old = {}
    for key in ("items", "skipped"):
        mine = {r["id"] for r in (d.get(key) or [])}
        others = [r for r in (old.get(key) or []) if r.get("id") and r["id"] not in mine]
        if others:
            d[key] = (d.get(key) or []) + others
            merged += len(others)
d.setdefault("schema", f"{schema}/refined-ready@1")
json.dump(d, open(out, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
note = f" (아직 반영 안 된 앞선 결과 {merged}건과 합침)" if merged else ""
print(f"· 올릴 건 {len(rows)}개{note}")
PY
    put_file refined_ready.json "$DIR/.ready_push.json" "chore(queue): AI 2차 가공 결과 $(stamp)"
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
    fetch_file "$2" "$3" || die "받지 못했습니다: $2"
    ;;
  put)
    [ $# -ge 3 ] || die "사용법: $0 put <이름> <올릴 파일> [커밋 메시지]"
    put_file "$2" "$3" "${4:-chore(queue): $2 $(stamp)}"
    echo "✓ $2"
    ;;
  clear)
    [ $# -ge 2 ] || die "사용법: $0 clear <처리한 파일>"
    mkdir -p "$DIR"
    sha=$(remote_sha refined_ready.json)
    [ -n "$sha" ] || { echo "올려 둔 결과가 없습니다"; exit 0; }
    fetch_blob "$sha" "$DIR/.ready_now.json" || die "결과 파일을 받지 못했습니다"
    if cmp -s "$2" "$DIR/.ready_now.json"; then
      printf '{\n "schema": "%s/refined-ready@1",\n "items": [],\n "skipped": [],\n "note": "ai-apply 가 반영한 뒤 비웠습니다. 결과는 last_apply.json."\n}\n' "$SCHEMA" > "$DIR/.ready_empty.json"
      # 비교한 그 sha 일 때만 비운다 — 그사이 피클이 새 결과를 올렸으면 409 로 막혀 남는다.
      if put_file refined_ready.json "$DIR/.ready_empty.json" "chore(queue): AI 가공 결과 반영 완료 $(stamp)" "$sha"; then
        echo "✓ 비웠습니다"
      else
        echo "그사이 새 결과가 올라왔습니다 — 비우지 않습니다 (다음 실행이 처리)"
      fi
    else
      echo "그사이 새 결과가 올라왔습니다 — 비우지 않습니다 (다음 실행이 처리)"
    fi
    ;;
  help|-h|--help)
    sed -n '2,23p' "$0"
    ;;
  *)
    sed -n '2,23p' "$0"
    exit 2
    ;;
esac
