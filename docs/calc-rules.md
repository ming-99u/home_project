# 계산기 기준값 (home_calc_rules)

공공임대모아 계산기 두 개가 쓰는 **해마다·공고마다 바뀌는 숫자**를 코드에서 떼어 DB 로 옮겼다.
웹은 배포 없이, 파이프라인은 명령 한 번으로 갱신한다. 원본은 파일 하나다.

## 한눈에

| 계산기 | slug | 무엇이 바뀌나 |
|---|---|---|
| 보증금 ↔ 월세 전환 (`/calculator/deposit`) | `deposit` | 전환 이율(보증금→월세·월세→보증금), 기본값·공고별 프리셋 |
| 소득·자산 자격 (`/calculator/eligibility`) | `eligibility` | 도시근로자 가구원수별 월평균소득 표(1~6인 + 7인 이상 증가분), 유형별 소득 기준(%), 총자산·자동차가액 한도, 근거 공고 링크 |

- 원본 파일: `web/data/calc-rules.json`
- DB 표: `home_calc_rules` (`pipeline/sql/004_calc_rules.sql`)
- 웹 기본값: `web/lib/calc-rules.ts` — 위 JSON 을 그대로 읽는다(별도 사본 없음)
- 웹이 DB 를 읽는 곳: `web/lib/calc-config.ts` (서버 컴포넌트만, service_role)

## 동작 방식

1. 계산기 페이지(`revalidate = 300`)가 서버에서 `loadCalcRule(slug)` 를 부른다.
2. `home_calc_rules` 에 그 slug 가 있으면 **payload 의 칸만** 기본값 위에 덮어쓴다.
3. 표가 없거나(004 전)·DB 가 끊기거나·값 모양이 틀리면 **기본값 그대로** 계산한다. 계산기는 절대 멈추지 않는다.
4. 값이 바뀌면 화면은 5분(ISR), DB 읽기는 최대 30분(Data Cache) 뒤 새 숫자로 계산한다.

병합 규칙(`web/lib/calc-rules.ts` 의 `mergeShape`)

- 숫자·문자·불리언: 같은 타입일 때만 바꾼다(문자열 `"3.5"` 같은 값은 버린다).
- 객체: 기본값에 있는 키만 바꾼다(모르는 키는 무시).
- 배열: 항목에 `id` 가 있으면 **id 로 짝을 찾아** 그 칸만 바꾼다(순서·일부만 보내도 된다). id 가 없으면 같은 자리끼리.
- 배열 길이는 기본값을 넘지 않는다 — **새 유형을 추가하려면 코드 수정이 필요**하다(의도한 제약).

## 갱신하기

### 1) 파일을 고친다

`web/data/calc-rules.json` 의 숫자를 고치고 `verifiedAt`(확인일)·`asOf`(화면에 보이는 기준 문구)를 함께 고친다.
근거가 바뀌었으면 `sources` 에 공고 링크를 추가한다.

### 2) DB 에 넣는다 (둘 중 아무거나 — 결과는 같다)

```bash
# 피클(GitHub Actions)·클로드 데스크톱 모두 같은 명령
cd pipeline
PYTHONPATH=src python -m home_data rules --dry-run   # 무엇이 들어갈지만 본다
PYTHONPATH=src python -m home_data rules             # 반영(멱등 — 여러 번 실행해도 같다)
PYTHONPATH=src python -m home_data rules --slug eligibility   # 한 규칙만
PYTHONPATH=src python -m home_data rules --merge     # DB 에 있는 값 위에 칸 단위로 덮어쓰기
```

- `SUPABASE_URL` · `SUPABASE_SERVICE_ROLE_KEY` 가 필요하다(없으면 `--dry-run` 만).
- **매일 자동** — 06:30 `daily-collect.yml` 의 DB 반영(`apply-refined`)이 끝날 때 `rules` 를 같은 실행에서 한 번 더 돌려
  저장소 파일과 DB 를 맞춘다. 그래서 파일만 PR 로 고쳐 머지하면 다음 수집 때 DB 에 들어간다.
  (표가 없거나 파일이 깨졌으면 그 줄만 `계산기 기준값은 건너뜀` 으로 남기고 수집은 그대로 끝난다.
   `apply-refined ... --no-rules` 로 끌 수 있다.)

### 3) SQL 로 직접 넣고 싶다면

```sql
insert into public.home_calc_rules (slug, payload, effective_from, verified_at, note)
values (
  'eligibility',
  '{"urbanWorkerIncome": {"1": 3813363, "2": 5866270, "3": 8168429, "4": 8802202, "5": 9326985, "6": 9906263}}'::jsonb,
  '2026-01-01', '2026-11-30', '2026년 11월 공고 기준'
)
on conflict (slug) do update set payload = excluded.payload, verified_at = excluded.verified_at;
```

**바뀐 칸만** 넣어도 된다. 위 예시는 소득표만 바꾸고 나머지(자산·자동차 한도·규칙 목록)는 기본값을 쓴다.
단, 파일과 DB 가 어긋나면 다음 날 `rules` 단계가 파일 값으로 되돌린다 — 오래 남길 값은 파일에 넣는다.

## 처음 한 번 (표 만들기)

Supabase SQL Editor 에서 `pipeline/sql/004_calc_rules.sql` 을 실행한다(멱등). 그 뒤 `python -m home_data rules` 로 값을 넣는다.
표가 없어도 사이트는 기본값으로 정상 동작한다.

## 언제 손대나

- 새해 1월: 도시근로자 월평균소득 표가 새 통계로 바뀐다 → `eligibility.urbanWorkerIncome`·`extraPersonIncome`.
- 새 공고에서 자산·자동차 한도가 바뀌면 → `eligibility.rules[].assetLimit`·`vehicleLimit`(id 로 지정).
- 전환 이율이 다른 공고가 나오면 → `deposit.presets` 에 추가하고 기본값을 조정.
- 1년 넘게 확인하지 않은 값은 `verified_at` 이 낡는다 — `home-data rules` 로 넣은 날짜가 그대로 남으니, 대조한 날 갱신한다.

## 검증

- `pipeline/tests/test_calc_rules.py` — 파일 검증·병합·DB 반영·CLI 드라이런
- `web/tests/calc-rules.test.cjs` — 기본값·id 병합·모양이 틀린 값 무시·병합한 표로 계산
- `web/tests/rental-calc.test.cjs` — 전환 계산·자격 판정(소득표를 인자로 넘겼을 때 포함)
