# 처음 설정 — 공공임대모아

빈 저장소에서 사이트·수집·배포까지 순서대로 이어집니다.

## 0. 준비물

| 무엇 | 어디서 |
|---|---|
| Supabase 프로젝트 | https://supabase.com (무료 플랜) |
| Cloudflare 계정 | Workers 무료 플랜 |
| GitHub 저장소 | `ming-99u/home_project` (이 저장소) |
| 도메인 (선택) | `home.mmooaa.com` 같은 서브도메인 |

## 1. Supabase 스키마

공공임대모아는 **복지모아·교원모아와 같은 Supabase 프로젝트**를 씁니다. 그래서 이 저장소의 테이블·함수·인덱스는
모두 `home_` 접두사를 붙입니다(`home_programs`, `home_members`, `home_program_stats()` …).
접두사가 없으면 복지모아의 `programs`·`members` 를 그대로 집어 와 두 사이트가 같은 행을 읽고 씁니다.
DB 객체를 새로 만들 때도 반드시 `home_` 을 붙이세요.

Supabase 대시보드 → **SQL Editor** 에서 순서대로 실행합니다(여러 번 실행해도 됩니다).

1. `pipeline/sql/001_home_schema.sql`
2. `pipeline/sql/002_community.sql`
3. `pipeline/sql/003_home_hide_non_residential.sql` — 이미 들어간 비주거(상가·주차장 등) 공고를 내리는 1회 정리(새로 만드는 DB 에는 없어도 된다)
4. `pipeline/sql/004_calc_rules.sql` — 계산기 기준값 표(없어도 사이트는 기본값으로 뜬다). 넣은 뒤 `python -m home_data rules` 로 값을 채웁니다 → `docs/calc-rules.md`
5. `pipeline/sql/005_program_reviews.sql` — 청약·입주 현장 후기 표(없어도 사이트는 빈 칸으로 뜬다). 넣은 뒤 파이프라인의 `reviews-apply` 가 채웁니다
6. `pipeline/sql/006_home_amendments.sql` — 정정공고가 오면 원 공고를 목록에서 내리는 함수(`home_supersede_program`)와,
   옛 유형 이름·두 번 붙은 정정 표시·후기 고정 문구의 1회 정리. 넣은 뒤 다음 수집·배포부터 반영됩니다
   (없어도 사이트는 그대로 돌고, 파이프라인의 정정공고 승계만 건너뜁니다)
7. `pipeline/sql/007_upsert_unchanged_fields.sql` — 006 의 `home_upsert_program` 을 대체합니다(반드시 006 뒤).
8. `pipeline/sql/008_upsert_skip_noop.sql` — 007 의 `home_upsert_program` 을 대체합니다(반드시 007 뒤). 바뀐 칸이 없으면 행을 다시 쓰지 않습니다.
   본문 지문이 같아도 파싱으로 정정된 기간(`apply_start`·`apply_end`·`deadline`)·분류·지역·첨부가 저장되게 합니다.
   함수 하나만 다시 만드는 파일이라 006 이후에 한 번 더 실행하면 됩니다

만든 뒤 **Project Settings → API** 에서 세 값을 확인합니다.

- `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_URL`
- `anon public` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `service_role` → `SUPABASE_SERVICE_ROLE_KEY` (**서버·파이프라인 전용, 브라우저에 넣지 않음**)

확인:

```sql
select count(*) from home_programs;                              -- 0
select * from home_refine_rules where is_current;                -- 초기 규칙 1행
select proname from pg_proc where proname like 'home_%';         -- home_upsert_program, home_apply_refined, home_close_expired …
select * from home_refine_queue limit 1;                         -- 뷰 생성 확인
select public.home_new_today_count();                            -- 오늘 새로 공개된 글 수(하루 상한 계산)
```

## 2. 첫 수집 (로컬)

```bash
cd pipeline
pip install pypdf olefile

# 1) 소스 하나, 공고 3건만 (첨부까지)
PYTHONPATH=src python -m home_data collect --source gh --limit 3 --out data/programs.json

# 2) DB 에 넣는다 (키는 셸 환경변수로만)
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... PYTHONPATH=src python -m home_data apply-refined --in data/programs.json
```

세 소스를 한 번에:

```bash
PYTHONPATH=src python -m home_data collect --source all --limit 10 --out data/programs.json
```

> LH는 반복 요청을 잠시 막습니다 — 어댑터가 요청 사이를 띄우므로 10건에 1분 안팎 걸립니다.

## 3. 웹 환경변수

`web/.env.local` (커밋 금지):

```env
NEXT_PUBLIC_URL=https://home.mmooaa.com
NEXT_PUBLIC_SUPABASE_URL=https://xxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=...
SUPABASE_SERVICE_ROLE_KEY=...          # 서버 API 전용
AUTH_SECRET=...                        # next-auth 세션 서명 (openssl rand -base64 32)
NEXT_PUBLIC_OPERATOR_NAME=...
NEXT_PUBLIC_CONTACT_EMAIL=...
# 소셜 로그인 (선택 — 키 쌍이 있어야 버튼이 켜진다. 구글은 공통 이름 우선, 기존 이름도 가능)
GOOGLE_OAUTH_CLIENT_ID=...             # 또는 GOOGLE_CLIENT_ID
GOOGLE_OAUTH_CLIENT_SECRET=...         # 또는 GOOGLE_CLIENT_SECRET
KAKAO_CLIENT_ID=...
KAKAO_CLIENT_SECRET=...
NAVER_CLIENT_ID=...
NAVER_CLIENT_SECRET=...
ADMIN_EMAILS=...                       # 운영자 이메일(쉼표 구분). 이미 가입한 주소만 넣는다
# 애드센스 (승인 뒤에)
NEXT_PUBLIC_ADSENSE_CLIENT=ca-pub-...
NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION=...
NEXT_PUBLIC_NAVER_SITE_VERIFICATION=...
```

로컬 실행:

```bash
cd web
npm ci
npm run dev          # http://localhost:3003
```

## 4. 화면 확인

| 주소 | 확인할 것 |
|---|---|
| `/` | 공사(LH/SH/GH)·유형·지역 필터, 카드의 임대조건·D-day |
| `/post/<slug>` | 임대조건·자격·일정 카드, 함정 TOP3, 서류 체크리스트, `공식 문서 다운받기 ↗` |
| `/post/<slug>/download?i=0` | 다운로드 안내 → 공사 파일 주소 |
| `/calculator/deposit` | 전환 이율 기본값 3.5%, 한도 적용 |
| `/calculator/eligibility` | 기준표·초과 금액·근거 공고 링크 |
| `/community` | 청약 팁·경험(공개) / 건의·제보(작성자·관리자만) |
| `/about` | 데이터 출처·수집 설명이 **없는지** |

## 5. 배포 (Cloudflare Workers)

`docs/workflows/cloudflare-deploy.yml` 을 GitHub Actions 에 옮긴 뒤(아래 6번), 저장소 Secrets 에
`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`,
`SUPABASE_SERVICE_ROLE_KEY`, `AUTH_SECRET` 을 넣습니다. Variables 에 `NEXT_PUBLIC_URL` 등 공개 값을 넣습니다.
Google 로그인을 켜려면 `GOOGLE_OAUTH_CLIENT_ID`·`GOOGLE_OAUTH_CLIENT_SECRET`(또는 기존 이름
`GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET`)도 Secrets 에 넣습니다 — 배포 워크플로가 Worker 에 넣어 줍니다.
Google Cloud 콘솔의 승인된 리디렉션 URI 는 `https://home.mmooaa.com/api/auth/callback/google` 입니다.
카카오·네이버 키와 `ADMIN_EMAILS` 도 같은 방식으로 Secrets 에 넣으면 Worker 에 반영됩니다.

배포 워크플로가 Worker 비밀값(`SUPABASE_URL`·`SUPABASE_SERVICE_KEY`·`AUTH_SECRET`)과
**개인정보 열쇠 `PII_ENC_KEY`·`PII_INDEX_KEY`** 를 배포 뒤에 넣어 줍니다 — 두 열쇠가 Worker 에 없으면
이메일 중복확인·회원가입·로그인이 전부 500 으로 막힙니다. 없으면 base64 32바이트 난수를 한 번 만들어 넣고,
**이미 있는 값은 절대 덮어쓰지 않습니다**(바뀌면 그 열쇠로 암호화된 값을 풀 수 없습니다).
GitHub Secret 으로 미리 정해 두려면 `openssl rand -base64 32` 로 만든 값을 넣으세요.

도메인을 붙이려면 Cloudflare → Workers → 해당 Worker → **Custom Domains** 에서 `home.mmooaa.com` 을 추가합니다.

## 6. 워크플로 파일 옮기기

GitHub App 권한 때문에 `.github/workflows/*.yml` 로 바로 push 하면 403 이 납니다.
`docs/workflows/` 에 있는 파일을 **GitHub 웹에서** `.github/workflows/` 로 옮겨 넣습니다(순서는 `docs/workflows/README.md`).

## 7. 매일 자동 수집

`daily-collect.yml` 은 매일 06:15 KST(21:15 UTC)에 돕니다. 한 번 손으로 돌려 확인하세요:
**Actions → 매일 공공임대 수집 → Run workflow** (`limit=3` 으로 먼저).

반영(`apply-refined`)이 하는 일:

- **하루 새 글 최대 30건** — `--max-new 30` 이 기본값입니다. 이미 있는 글의 갱신(가격·마감일 변경)은 건수 제한이 없습니다.
  상한을 넘은 새 글은 다음 날 수집에서 다시 시도됩니다(멱등이라 중복되지 않습니다).
- **마감일 지난 글 자동 내림** — 반영이 끝나면 `home_close_expired()` 가 접수 마감일(`apply_end`, 없으면 `deadline`)이
  지난 글을 `status='expired'` 로 내립니다. 수집이 매일 30건뿐이라 수집에서 밀려난 글도 목록에서 빠집니다.
  상시 모집(마감일이 "상시" 같은 글)은 내리지 않습니다. 끄려면 `--no-close`.

## 8. 기준표 갱신 (해마다)

- `web/lib/rental-standards.ts` — 유형별 소득%·총자산·자동차 한도, `STANDARDS_AS_OF`
- `web/lib/rental-calc.ts` — 도시근로자 월평균소득 표
- 새해 공고문에서 확인한 값으로 바꾸고, 근거 공고 링크도 함께 고칩니다.
