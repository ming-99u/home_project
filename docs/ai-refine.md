# AI 2차 가공 — 피클·Claude(MCP) 공통

새 글은 **AI 가 쓴 해설이 검사를 통과한 뒤에만 공개**된다(복지모아와 같은 방식).
AI 는 피클(대기열 JSON)이든 Claude(MCP)든 **같은 함수 두 개**를 탄다 — `pipeline/src/home_data/ai_refine.py`.

| | 가공할 글 받기 | 쓴 결과 저장 |
|---|---|---|
| 코어 | `ai_refine.queue(db)` | `ai_refine.apply(db, payload)` |
| 피클 | `tools/queue/queue.sh pull` (Actions 의 `ai-export` 가 올린 파일) | `tools/queue/queue.sh push` → `ai-apply.yml` 이 `ai-apply` 실행 |
| Claude | MCP `refine_next(limit)` | MCP `refine_save(items, skipped)` |

**고칠 때는 `ai_refine.py` 만 고친다.** 고를 글·규칙·검사·공개 조건을 `cli.py`·`mcp_server.py`·워크플로에 따로 넣지 않는다
(`tests/test_ai_refine.py` 의 `PairTest` 가 지킨다). 그래야 어느 쪽으로 돌려도 결과가 같다.

## 흐름

```
daily-collect.yml (06:30 KST)                         피클 또는 Claude
  collect → 규칙 가공(초안) → DB 반영
     새 글은 status='pending' (화면에 안 나옴)
  ai-export → pipeline/queue 브랜치                ─▶ queue.sh pull / MCP refine_next
     pending_refine.json (글·규칙·초안)                  rules·spec 대로 해설 작성
ai-apply.yml (dispatch · 09:30 안전망)             ◀─ queue.sh push / MCP refine_save
  ai_refine.apply: 검사 → 반영 → status='published'
  last_apply.json (결과)
```

- **상태**: `pending`(AI 대기, 비공개) → `published`. AI 가 올리지 않기로 한 글은 `skipped`(비공개, 원문이 바뀌면 다시 `pending`).
  `pending`·`skipped` 는 화면의 `VISIBLE_STATUS`·`DETAIL_STATUS`(web/lib/program-status.ts)와 공개 RLS 정책·집계 RPC(`status in ('published','draft')`)에
  없어서 목록·상세·사이트맵·통계 어디에도 나오지 않는다. DB 스키마는 그대로다(실행할 SQL 없음).
- **가공 순서**(`reason`): `new` 새 글 → `changed` AI 가 쓴 뒤 원문·첨부가 바뀐 글 → `upgrade` 규칙 해설만 있는 기존 공개 글.
  AI 도입 전에 공개된 글은 내리지 않고 `upgrade` 로 차례차례 다시 쓴다.
- **규칙**: `rules` 는 운영자 규칙(`home_refine_rules` 현재 행, `/admin/rules`) — 부를 때마다 새로 읽으므로 고치면 양쪽에 바로 반영된다.
  `spec` 은 출력 모양(`ai_refine.SPEC`).
- **AI 가 쓰는 칸**(`ai_refine.AI_KEYS`): `quick`·`qualification`·`checklist`·`documents`·`mistakes`·`pitfalls`·`faq` — 글로 풀어 쓰는 칸만.
  임대조건 `rent`·주택형별 표 `units`·단지 주소 `location`·일정 `schedule`·서식 링크 `forms` 와 금액 컬럼(보증금·월세)은
  **기계가 공고문에서 읽은 값을 그대로 둔다**(AI 가 숫자 표를 옮겨 적다 틀리지 않게 — 이 칸을 보내면 반려된다).
  `pitfalls` 는 `guide` 안에 써서 보내면 `pitfalls` 컬럼으로, `documents` 는 `checklist_docs` 컬럼으로도 들어간다.
- **검사**: `quality.check` — 상단 요약(`quick`) 3칸 이상(규칙 가공·화면과 같은 기준), 칸별 개수·길이(화면 `parseGuide` 와 같은 값),
  HTML·마크다운·표 조각(`|`)·코드 조각 금지(규칙 가공이 걸러 내는 것과 같다). 못 미치면 `rejected` 에 이유가 남고 글은 비공개로 남는다.
- **충돌 방지**: 건마다 반영 직전에 DB 를 다시 읽어 `content_hash` 가 그대로일 때만 쓴다. 피클과 Claude 가 같은 글을 써도 먼저 쓴 쪽이 남고,
  그사이 원문이 바뀐 글은 `stale` 로 건너뛴다.
- **규칙 가공(refine.py)의 자리**: AI 가 읽는 초안(`items[].draft`)이다. 규칙 경로(`apply-refined`)는 글을 공개로 올리지 못하고,
  AI 가 쓴 해설(`guide.refined_by == "ai"`)을 덮어쓰지 않는다(확인 시각 `refined_at` 과 금액·첨부 같은 기계 값만 갱신한다).
- **정정공고**: 정정공고가 AI 가공을 거쳐 공개되면 그 자리에서 같은 공고의 옛 글을 내린다(`ai_refine.apply` → `supersede_amendments`).
  그때까지는 원 공고가 그대로 공개돼 있다.
- **`--max-new`**: 새 글이 `pending` 으로 들어가므로 "오늘 만든 글 중 공개된 글 수"가 상한에 닿았을 때만 새 글 넣기를 멈춘다.
  하루에 공개되는 양은 AI 가 쓰는 양(`ai-export --limit 20`)이 정한다.
- **검색 알림·후기**: 공개 전 글의 주소는 IndexNow 로 보내지 않고, 블로그 후기도 공개 전 공고에는 붙이지 않는다
  (상세 페이지는 한 번 404 가 나면 다음 배포까지 캐시에 남을 수 있다 — docs/isr-cache.md).

## 피클 쪽 절차

```bash
tools/queue/queue.sh pull      # .queue/pending_refine.json
# rules·spec 을 따라 .queue/refined_ready.json 작성 — id·content_hash 는 받은 값 그대로
tools/queue/queue.sh push      # 올리고 ai-apply.yml 을 깨운다
tools/queue/queue.sh result    # 반영·반려·건너뜀
```

`refined_ready.json`:

```jsonc
{ "items":   [{ "id": "lh:2015122300021166", "content_hash": "…", "summary": "(선택)", "guide": { "quick": { … }, "mistakes": [ … ], "pitfalls": [ … ] } }],
  "skipped": [{ "id": "…", "content_hash": "…", "reason": "주거 공고가 아님" }] }
```

## Claude(MCP) 쪽 설정

키가 있는 PC 에서 돈다(Claude Desktop `claude_desktop_config.json`).

```json
{ "mcpServers": { "home-data": {
    "command": "python3", "args": ["-m", "home_data", "mcp"],
    "env": { "PYTHONPATH": "<저장소>/pipeline/src", "SUPABASE_URL": "…", "SUPABASE_SERVICE_ROLE_KEY": "…" } } } }
```

`pip install -e "pipeline[mcp]"` 로 `mcp` 패키지를 먼저 깐다(수집·CI 에는 필요 없다).
공고문 본문(`attachment_text`)이 글마다 최대 4만 자라, Claude 로 할 때는 `refine_next(limit=2)` 처럼 조금씩 받는다.

## 손으로 확인

```bash
cd pipeline
PYTHONPATH=src python -m home_data ai-export --limit 5 --out /tmp/q.json     # 키 필요
PYTHONPATH=src python -m home_data ai-apply --in refined_ready.json --dry-run
PYTHONPATH=src python -m unittest tests.test_ai_refine
```
