# AI 2차 가공 — 피클·Claude(MCP) 공통

새 글은 **AI 가 쓴 해설이 검사를 통과한 뒤에만 공개**된다(복지모아와 같은 방식).
AI 는 피클(대기열 JSON)이든 Claude(MCP)든 **같은 함수 두 개**를 탄다 — `pipeline/src/home_data/ai_refine.py`.

| | 가공할 글 받기 | 원문 조각 받기 | 쓴 결과 저장 |
|---|---|---|---|
| 코어 | `ai_refine.queue(db)` | `ai_refine.source_part(db, id, n)` | `ai_refine.apply(db, payload)` |
| 피클 | `tools/queue/queue.sh pull` (Actions 의 `ai-export` 가 올린 파일) | 파일에 조각이 다 들어 있다 | `tools/queue/queue.sh push` → `ai-apply.yml` 이 `ai-apply` 실행 |
| Claude | MCP `refine_next(limit, budget_chars)` | MCP `refine_source(id, part)` | MCP `refine_save(items, skipped)` |

**고칠 때는 `ai_refine.py` 만 고친다.** 고를 글·규칙·검사·공개 조건을 `cli.py`·`mcp_server.py`·워크플로에 따로 넣지 않는다
(`tests/test_ai_refine.py` 의 `PairTest` 가 지킨다). 그래야 어느 쪽으로 돌려도 결과가 같다.

## 원문 전문 · 조각 · 확인표 (2026-12-08)

공고문 원문(`attachment_text`)은 **자르지 않고** 저장한다. AI 는 원문을 **끝까지 읽은 뒤** 해설을 쓴다.
화면은 그대로다 — 원문을 화면에 싣지 않고, 해설 칸(지금 틀)을 더 정확하게 채우는 데만 쓴다.

- **수집**(`sources/base.py read_attachments`): 읽을 수 있는 첨부를 전부(최대 12개) 읽는다. 같은 문서의 hwp·pdf 는 먼저 읽힌 하나만 싣는다.
  폭주 방지 상한만 있다 — 파일당 30만 자(`attachments.MAX_TEXT_CHARS`), 합계 60만 자(`models.MAX_ATTACHMENT_CHARS`).
  `attachment_meta` 의 각 항목에 `full: true`(이 방식으로 읽었다), 못 읽은 파일은 `ok: false` + `warning`, 상한에 걸리면 `truncated: true`.
- **규칙 초안은 그대로**: 규칙 가공(refine.py)은 전문 저장 전과 같은 분량만 읽는다 — 수집 때는 앞 3개 파일·파일당 6만 자
  (`base.RULE_FILES`·`RULE_FILE_CHARS`), 저장된 원문으로 다시 만들 때(`refine` 명령)는 앞 4만 자(`models.RULE_CHARS`).
  초안의 숫자 칸(보증금·월세·주택형 표)은 그대로 공개되므로 읽는 분량을 바꾸지 않았다. 전문은 AI 가 읽는다.
- **조각**(`source.py`): 원문을 줄 경계에서 15,000자(`PART_CHARS`) 이하 조각으로 나눈다. 대기열 항목에는 `attachment_text` 대신

  ```jsonc
  "source": {"chars": 118234, "parts": 8, "files": [{"name": "공고문.hwp", "chars": 90211, "ok": true}], "truncated": false},
  "source_parts": [{"n": 1, "receipt": "ab12…", "text": "…"}, {"n": 2, "receipt": "…", "text": "…"}, …]
  ```

  가 온다(`schema` 는 `home-data/refine-queue@2`). 파일(피클)에는 모든 조각의 본문이 들어 있고, MCP `refine_next` 는 응답 앞에서부터
  2만 자(`INLINE_CHARS`)까지만 본문을 싣고 나머지는 `{"n": k}` 만 준다 — `refine_source(id, k)` 로 받는다.
- **확인표**(`receipt`): 조각 본문과 함께만 나가는 값이다. 저장할 때 읽은 조각의 확인표를 **순서대로** `receipts` 에 넣는다.
  `apply` 는 지금 DB 원문으로 다시 계산한 값과 순서까지 같을 때만 반영한다 — 다르면 `rejected` 에
  `원문을 끝까지 읽지 않음 (확인표 a/b)`. 원문이 없는 글(조각 0개)과 `skipped` 에는 요구하지 않는다.
- **예산**: 한 묶음은 원문 글자 합 30만 자(`BUDGET_CHARS`)까지다(긴 글은 한 건만, 최소 1건). `ai-export --budget-chars`,
  `refine_next(budget_chars=…)`, 워크플로는 저장소 변수 `AI_BUDGET_CHARS` 로 줄이거나 늘린다. `--limit` 은 건수 상한 그대로다.

### 이미 들어간 글 다시 채우기 — 조금씩, 이어서

1. **원문 다시 채우기** `python -m home_data source-refill --limit 10 --budget 240 [--dry-run]` — 공개·대기 중이고 마감 전인 글 가운데
   옛 한도(파일 3개·4만 자)로 저장된 글(`source.is_full` 이 아닌 글)을, 대기 글 먼저 → 조회수 순으로 골라 저장된 첨부 주소로 다시 받는다
   (공사 목록·상세는 부르지 않는다). 수집과 같은 함수로 읽고 `attachment_text`·`attachment_meta`·`attachment_hash` 만 고친다.
   못 읽은 글은 있던 원문을 지우지 않고 meta 에 실패 횟수(`tries`)만 남긴다 — 다음 실행이 다시 시도하고(아직 시도 안 한 글 뒤 차례),
   3번(`pipeline.REFILL_TRIES`) 실패하면 `full` 표시를 붙여 더 두드리지 않는다. 그때까지는 AI 대기열(`changed`·`upgrade`)에 오르지 않는다.
   결과는 `filled`·`failed`·`remaining`(아직 대상으로 남은 글 수).
   `daily-collect.yml` 이 DB 반영 뒤 매일 10건씩 돈다(입력 `refill_limit`). 아직 수집 목록에 있는 글은 매일 수집이 전문으로 덮는다.
2. **AI 다시 쓰기** — 대기열이 곧 계획이다. `changed`·`upgrade` 는 **전문이 채워진 글만** 오른다(잘린 원문으로 AI 를 쓰지 않는다).
   기다리는 공개 글 수는 대기열 `counts.source_pending`. 반영된 글은 DB 표시(`refined_by`·해시)로 대기열에서 빠지므로 언제 멈춰도 이어서 돈다.
   `ai-apply.yml` 은 반영이 끝나면 다음 묶음을 바로 내보낸다.

## 흐름

```
daily-collect.yml (06:15 KST)                         피클 또는 Claude
  collect(원문 전문) → 규칙 가공(초안) → DB 반영
     새 글은 status='pending' (화면에 안 나옴)
  source-refill (옛 글 원문 10건 다시 채우기)
  ai-export → pipeline/queue 브랜치                ─▶ queue.sh pull / MCP refine_next (+ refine_source)
     pending_refine.json (글·규칙·초안·원문 조각)         조각을 끝까지 읽고 rules·spec 대로 해설 작성
ai-apply.yml (dispatch · 09:20 안전망)             ◀─ queue.sh push / MCP refine_save (receipts 포함)
  ai_refine.apply: 확인표·검사 → 반영 → status='published'
  last_apply.json (결과) → ai-export (다음 묶음)
  공개·갱신분이 1건 이상이면 cloudflare-deploy.yml 호출 → 화면·사이트맵 다시 만든다(404 캐시도 지운다)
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
- **확인 포인트 다듬기**: `mistakes`(놓치기 쉬운 점)·`pitfalls` 는 저장 직전에 `refine.tidy_mistakes`·`refine.tidy_pitfalls` 를 지난다 —
  공고문의 상호전환 예시 문장("300만원을 더 내면 월 15,000원이 줄어듭니다")을 걷어 내고, 넘치는 길이는 글자 수가 아니라 문장 끝에서 자른다.
  화면은 이 칸을 한 줄(제목 80자·설명 220자)로 그리고, 저장된 글도 같은 규칙(`web/lib/text-fit.ts`)으로 한 번 더 맞춘다 — 2026-12-15.
- **충돌 방지**: 건마다 반영 직전에 DB 를 다시 읽어 `content_hash` 가 그대로일 때만 쓴다. 원문이 그대로면 나중에 쓴 쪽이 덮어쓴다(같은 묶음을 피클과 Claude 가 함께 맡지 않는다),
  그사이 원문이 바뀐 글은 `stale` 로 건너뛴다.
- **규칙 가공(refine.py)의 자리**: AI 가 읽는 초안(`items[].draft`)이다. 규칙 경로(`apply-refined`)는 글을 공개로 올리지 못하고,
  AI 가 쓴 해설(`guide.refined_by == "ai"`)을 덮어쓰지 않는다(확인 시각 `refined_at` 과 금액·첨부 같은 기계 값만 갱신한다).
- **정정공고**: 정정공고가 AI 가공을 거쳐 공개되면 그 자리에서 같은 공고의 옛 글을 내린다(`ai_refine.apply` → `supersede_amendments`).
  그때까지는 원 공고가 그대로 공개돼 있다.
- **`--max-new`**: 새 글이 `pending` 으로 들어가므로 "오늘 만든 글 중 공개된 글 수"가 상한에 닿았을 때만 새 글 넣기를 멈춘다.
  하루에 공개되는 양은 AI 가 쓰는 양(`ai-export --limit 20 --budget-chars 300000`)이 정한다.
- **검색 알림·후기**: 공개 전 글의 주소는 IndexNow 로 보내지 않고, 블로그 후기도 공개 전 공고에는 붙이지 않는다
  (상세 페이지는 한 번 404 가 나면 다음 배포까지 캐시에 남을 수 있다 — docs/isr-cache.md).

## 피클 쪽 절차

```bash
tools/queue/queue.sh pull      # .queue/pending_refine.json
# rules·spec 을 따라 .queue/refined_ready.json 작성 — id·content_hash 는 받은 값 그대로
tools/queue/queue.sh push      # 올리고 ai-apply.yml 을 깨운다
tools/queue/queue.sh result    # 반영·반려·건너뜀 — 반영 뒤 다음 묶음이 바로 올라온다(다시 pull)
```

글은 **한 건씩** 쓴다. 한 건마다:

1. `source_parts` 를 1번부터 마지막까지 **전부** 읽는다. 조각마다 자격·제외·금액·일정·서류·절차·주의를 메모한다.
2. 다 읽은 뒤 메모를 합쳐 해설을 쓴다. 뒤 조각(별표·붙임·정정)이 앞과 다르면 뒤를 따른다.
   원문을 통째로 옮기지 않는다 — 해설 칸·길이 한도는 그대로다.
3. 읽은 조각의 `receipt` 를 **순서대로** `receipts` 에 넣는다. 하나라도 빠지면 그 글은 반려된다.
4. `source.files` 에 `ok: false` 인 파일이 있으면 그 파일 내용은 지어내지 않는다. `source.truncated` 가 true 면 원문 뒤가 잘린 글이다.

`refined_ready.json`:

```jsonc
{ "items":   [{ "id": "lh:2015122300021166", "content_hash": "…", "receipts": ["ab12…", "cd34…"], "summary": "(선택)",
                "guide": { "quick": { … }, "mistakes": [ … ], "pitfalls": [ … ] } }],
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
`refine_next` 는 글마다 원문 조각 번호를 주고 본문은 앞 2만 자만 싣는다 — 나머지 조각은 `refine_source(id, part)` 로 하나씩 받아
끝까지 읽고, 받은 확인표를 순서대로 `refine_save` 의 `receipts` 에 넣는다. 묶음이 크면 `refine_next(limit=2, budget_chars=100000)` 처럼 줄인다.

## 손으로 확인

```bash
cd pipeline
PYTHONPATH=src python -m home_data ai-export --limit 5 --out /tmp/q.json     # 키 필요
PYTHONPATH=src python -m home_data source-refill --dry-run                   # 키 필요 — 다시 채울 글만 본다
PYTHONPATH=src python -m home_data ai-apply --in refined_ready.json --dry-run   # 키 필요 — DB 를 읽어 검사만, 쓰지 않는다
PYTHONPATH=src python -m unittest tests.test_ai_refine
```
