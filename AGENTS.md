# AGENTS.md — 공공임대모아 (home_project)

어느 에이전트(Claude Code·Claude Duet·피클·사람)든 이 파일 하나로 수집과 AI 2차 가공을 돌릴 수 있게 적었다.
자세한 규칙은 docs/ai-refine.md · docs/architecture.md · docs/collection-sources.md · docs/setup.md.

## 무엇이고, 데이터가 어떻게 흐르나

LH·SH·GH 공공임대 공고를 모아 쉬운 말 해설과 함께 보여 주는 사이트. 웹은 `web/`(Next.js·Cloudflare), 수집·가공은 `pipeline/`(Python 패키지 `home_data`)이다.

```
수집 (GitHub Actions daily-collect.yml, 매일)  ← LH 청약플러스·SH·GH 공고 화면(키 없음)
  → 첨부 본문 추출 → 규칙 가공(초안) → Supabase(home_* 표)에 새 글은 비공개 'pending'
  → AI 가공 대기열 pending_refine.json  (pipeline/queue 브랜치)
  → [에이전트] 원문 조각(source_parts)을 끝까지 읽고 해설을 써서 refined_ready.json
  → ai-apply.yml 이 검사(quality·확인표 receipts·content_hash) → 통과한 글만 공개
  → 결과 last_apply.json, 다음 묶음 pending_refine.json 이 대기열에 올라온다
```

## 어디서 어떻게 돌리나

### A. 키 없이 gh 만 있는 곳 (피클·Claude Duet·클라우드 Claude Code 등) — 기본

DB·API 키가 필요 없다. `gh` 로그인과 이 저장소 쓰기 권한만 있으면 된다.

```bash
tools/queue/queue.sh doctor     # 처음 한 번: gh·권한·대기열 브랜치 확인
tools/queue/queue.sh pull       # 대기열 → .queue/pending_refine.json
#   항목마다 source_parts 를 끝까지 읽고 해설을 쓴다 — 결과 모양은 docs/ai-refine.md
#   결과 항목에는 id · content_hash · receipts(읽은 조각의 receipt 를 순서대로) 가 꼭 있어야 한다
tools/queue/queue.sh push       # .queue/refined_ready.json 을 올리고 반영 워크플로를 깨운다
tools/queue/queue.sh result     # 반영 결과(공개·거절 이유)
```

수집은 직접 하지 않는다 — `gh workflow run daily-collect.yml` 로 Actions 에 맡긴다(키는 Actions 시크릿에 있다).

### B. 키가 있는 컴퓨터 (CLI)

```bash
cd pipeline && pip install -e '.[mcp]'
export SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=...
python -m home_data collect --source all --out data/programs.json     # 수집(키: 없음(공고 화면을 읽는다))
python -m home_data apply-refined --in data/programs.json             # DB 반영(새 글은 pending)
python -m home_data ai-export --out /tmp/pending_refine.json          # AI 대기열 만들기
python -m home_data ai-apply --in refined_ready.json --dry-run        # 검사만(쓰지 않음)
python -m home_data --help                                            # 전체 명령
```

### C. MCP (Claude Desktop·Claude Code)

`python -m home_data mcp` 가 MCP 서버다(`pip install -e '.[mcp]'`, 환경변수는 B 와 같다).
도구: `refine_next`(다음 묶음) → `refine_source`(원문 조각) → `refine_save`(검사·반영). A 의 `ai-apply` 와 같은 함수(`ai_refine.queue`·`apply`)를 쓴다.

## 환경 변수

| 이름 | 쓰는 곳 | 설명 |
|---|---|---|
| `SUPABASE_URL` · `SUPABASE_SERVICE_ROLE_KEY` | B·C 의 DB 읽기·쓰기 | 네 사이트가 같은 Supabase 를 쓰고 표 이름 접두사로 나뉜다(`home_`) |
| `NAVER_SEARCH_CLIENT_ID` · `NAVER_SEARCH_CLIENT_SECRET` | reviews | 후기 후보 검색(없으면 건너뜀) |
| `INDEXNOW_KEY` | 반영 뒤 검색엔진 알림 | 없으면 기본값 또는 건너뜀 |
| `QUEUE_REPO` · `QUEUE_BRANCH` · `QUEUE_DIR` | queue.sh | 기본: 이 저장소 origin · `pipeline/queue` · `.queue` |

## 지킬 것

- 새 글은 `pending` 으로 들어가고, **AI 결과가 검사를 통과할 때만** 공개된다. SQL 로 status 를 직접 바꿔 공개하지 않는다.
- 같은 묶음을 두 경로(A 와 C)가 동시에 맡지 않는다 — 원문이 그대로면 나중에 쓴 쪽이 덮어쓴다.
- 비밀값은 코드·로그·커밋에 넣지 않는다.
- 워크플로는 `.github/workflows/` 와 사본 `docs/workflows/` 를 같이 고친다(앱 권한으로 `.github` 푸시가 막히면 사본만 고치고 알린다).
- `tools/queue/queue.sh` 는 네 저장소가 같은 파일을 쓴다 — 고치면 네 곳에 같이 반영한다.

## 검사

```bash
cd pipeline && pip install -e '.[mcp]' pytest ruff && python -m pytest -q && ruff check src tests tools
npm --prefix web ci && npm --prefix web run lint && npm --prefix web run typecheck && npm --prefix web test   # web 을 고쳤을 때
```

