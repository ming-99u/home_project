# 워크플로 파일 — GitHub 에 올리는 방법

GitHub App 권한상 이 저장소의 `.github/workflows/*.yml` 로 바로 push 하면 403 이 납니다.
그래서 실제 파일은 여기(`docs/workflows/`)에 두고, **GitHub 웹에서** 옮겨 넣습니다.

| 파일 | 언제 | 하는 일 |
|---|---|---|
| `ci.yml` | push·PR | `tsc`, `eslint`, `npm test`, `pytest`, `ruff` |
| `daily-collect.yml` | 손으로(dispatch)만 — 예약 크론 없음(2026-12-26) | LH·SH·GH 수집 + 첨부 추출 + 규칙 가공(초안) + Supabase 반영(새 글은 비공개 `pending`, 마감 글 자동 내림) + 원문 다시 채우기(`source-refill`, 하루 10건) + AI 가공 대기열 내보내기 + 청약·입주 현장 후기 수집 |
| `ai-apply.yml` | 피클이 결과를 올리면(dispatch)·매일 09:20 KST 안전망·손으로 | 피클이 쓴 AI 2차 가공 결과를 검사·반영하고 **통과한 새 글을 공개**, 이어서 다음 묶음을 내보낸 뒤 공개·갱신분이 있으면 사이트를 다시 배포한다 — `docs/ai-refine.md` |
| `refine.yml` | 손으로 | 다시 수집(본문 생략) → `refined.json` artifact |
| `apply-refined.yml` | 손으로 | `refined.json` artifact → Supabase 반영 |
| `cloudflare-deploy.yml` | main push(web 변경) | Cloudflare Workers 배포 |

## 하루 한 번만 수집한다 (2026-12-06)

수집 명령(`collect`)은 **오늘(KST) 이미 정상 수집한 공사 소스를 건너뜁니다.** 수동 실행 뒤 예약 크론이 또 돌아
LH·SH·GH 를 두 번 두드리던 일을 막습니다. 수집 이력은 `pipeline/data/collect-state.json` 에 남고,
날짜는 UTC 로 적힌 값을 KST 로 바꿔 비교합니다. 실패만 한 소스는 막지 않고 다시 받습니다.
정말 한 번 더 받으려면 `collect --force`. 가드는 코드(`pipeline/src/home_data/collect_guard.py`) 안에 있습니다.

**GitHub Actions 실행 사이에도 이어지도록** `daily-collect.yml` 에 아래 스텝이 들어 있습니다 — `checkout` 다음, 수집 앞입니다.
이 스텝이 없으면 같은 작업 폴더에서 다시 도는 실행(데스크톱·로컬)에서만 이어집니다 — 상태가 없으면 그냥 수집합니다(막지 않음).

```yaml
      - uses: actions/cache@v4
        with:
          path: pipeline/data/collect-state.json
          key: home-collect-state-${{ github.run_id }}
          restore-keys: |
            home-collect-state-
```

## 옮기는 순서 (GitHub 웹)

1. 저장소 → **Add file → Create new file**
2. 파일 이름에 `.github/workflows/ci.yml` 을 그대로 입력한다 (`/` 를 치면 폴더가 만들어진다)
3. 이 폴더의 `ci.yml` 내용을 복사해 붙여 넣고 **Commit changes**
4. 같은 방법으로 나머지를 옮긴다 (`daily-collect.yml`, `ai-apply.yml`, `refine.yml`, `apply-refined.yml`, `cloudflare-deploy.yml`)
5. **Settings → Secrets and variables → Actions**
   - Secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `AUTH_SECRET`, `CLOUDFLARE_API_TOKEN`,
     `CLOUDFLARE_ACCOUNT_ID`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - 현장 후기 수집: `NAVER_SEARCH_CLIENT_ID`, `NAVER_SEARCH_CLIENT_SECRET` — 네이버클라우드 콘솔 →
     **NAVER API HUB → Application 등록(bokji-alimi) → 인증 정보**의 Client ID / Secret. 없으면 후기 수집 단계만 건너뛴다
   - 선택: `PII_ENC_KEY`, `PII_INDEX_KEY`(`openssl rand -base64 32`). 비워 두면 배포가 Worker 에만 한 번 만들어 넣는다.
     두 열쇠가 없으면 가입·로그인이 500 으로 막힌다 — 이미 넣은 값은 배포가 덮어쓰지 않는다
   - Variables: `NEXT_PUBLIC_URL=https://home.mmooaa.com`, `NEXT_PUBLIC_SUPABASE_URL`,
     `NEXT_PUBLIC_OPERATOR_NAME`, `NEXT_PUBLIC_CONTACT_EMAIL` (+ 애드센스·GA ID)
6. Actions 탭 → **매일 공공임대 수집** → **Run workflow** 로 한 번 손수 돌려 본다 (`limit=3` 으로 먼저)

## 처음 한 번 (로컬)

```bash
cd pipeline
PYTHONPATH=src python -m home_data collect --source gh --limit 2 --out data/programs.json
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... PYTHONPATH=src python -m home_data apply-refined --in data/programs.json
```

## 수집이 실패하면

- `daily-collect.yml` 은 **첨부 본문을 하나도 못 읽으면 실패**로 끝납니다 — 사이트 구조가 바뀐 신호입니다.
- 소스 하나만 확인: `PYTHONPATH=src python tools/verify_sources.py --source lh --limit 2`
- LH가 차단 메시지를 주면 몇 분 뒤 다시 실행하세요(어댑터가 재시도하지만, 같은 IP에서 연속 실행하면 오래 걸립니다).
