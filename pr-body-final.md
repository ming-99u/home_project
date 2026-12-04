## 무엇을 바꿨나

2026-12-04 이용자 검토에서 나온 **공공임대모아 핵심 개선**을 한 PR 로 묶었습니다. 가장 큰 비중은 "공고문 PDF 를 열지 않아도 보증금·월세를 알 수 있게" 입니다.

### 1. 주택형별 임대조건 표 + 단지 위치 — 파이프라인·웹
- `pipeline/src/home_data/units.py` 신설 — 공고문(PDF·HWP) 표를 글자로 풀어 **전용면적·세대수·임대보증금·월임대료(가군/나군)** 를 읽고, `건설위치·소재지` 에서 **단지 주소**를 뽑습니다.
  - 실제 LH 공고문(구미황상3)으로 검증: `26.34㎡ · 600호 · 가군 2,469,000원/49,120원 · 나군 3,449,000원/76,720원`
  - 상식 밖 값은 버립니다(보증금 100만원 미만, 월세가 보증금의 0.2~12% 밖, 주소에 표 머리글자가 섞인 줄).
- `refine.refine_program` → `guide.units`·`guide.location`. 보증금 범위가 비었으면 표의 최소~최대를 범위로 사용.
- 웹: `guide` 파싱(`lib/program-guide.ts`) + `components/UnitTable.tsx` — 상세 '임대조건' 바로 아래에 표로 표시.
- **기존 데이터도 재추출 가능**: `python -m home_data refine --in <스냅샷> --out refined.json` → `apply-refined` (새 명령·DB 변경 없음, 저장된 `attachment_text` 로 다시 읽음)

### 2. 목록 카드 상투 문구 제거
- `lib/card-summary.ts` — `'19.9.27일 이후…'`, `'본 공고는 공공 마이데이터…'`, `'청약자격 미숙지…'` 같은 첫머리 안내문이면 **지원 대상**으로 바꿔 카드에 표시
- 파이프라인도 같은 규칙(`normalize.is_boilerplate_summary`)으로 요약을 다시 잡음 — 옛 데이터는 웹에서 즉시 교정

### 3. 정정공고 합치기 — 배지·안내
- `lib/amendments.ts` — `[정정공고]·재공고·변경공고` 를 떼고 같은 단지·지역 글을 한 장으로. 목록(`listPrograms`·`/latest`·`/open`)에서 중복 카드 제거, `정정 N회` 배지
- 상세 상단에 "정정·재공고입니다" 배너 + 같은 단지 공고를 목록에서 함께 보는 링크

### 4. 대상 계층 필터 — 청년·신혼·고령자…
- `lib/audience.ts` + `components/AudienceFilter.tsx` — 홈과 `/open` 상단 칩. 정적 HTML 은 그대로 두고 브라우저에서 카드만 숨김(검색엔진은 모든 카드를 읽음)

### 5. 캘린더 저장에 접수 시작일 옵션
- `AddToCalendar` 가 **마감일 / 접수 시작일** 두 일정을 각각 저장(구글 캘린더·.ics). 접수 시작일은 `apply_start` 에서 옴

### 6. `/latest` 숫자·기준 맞추기
- 정정공고를 합친 뒤의 수로 총건수를 세고, 표시 건수와 다르면 `N건 중 M건 표시` + 더 보기 링크
- 게시판에 글이 0건이면 분류 탭을 그리지 않음(`CommunityBoard`)

### 7. 데이터 이상값 정제
- `normalize.ymd` — `9999.01.01` 같은 자리표시 날짜 거부
- `pipeline.fix_money_order` — 보증금·월세 범위의 앞뒤가 뒤집힌 값(큰 값→작은 값)을 바로잡음

### 8. 신뢰 박스 (상세 하단)
- `TrustBox` — 정보 제공 기관(공사)·최종 확인일·민간 서비스 고지·오류 신고. 자료 상세·다운로드 페이지에 고정 배치

### 9. 모아 시리즈 연결
- 푸터에 4개 사이트 링크(현재 사이트 표시) + 상세 하단에 **복지모아 주거 지원금** 문맥 링크

### 10. 2027년 대비 허브 — 해마다 자동
- `lib/year-hub.ts` — 11~12월·1~2월에만 열리고 대상 연도를 스스로 계산 (2026-12 → 2027)
- `/prepare/[year]` 신설 — 소득·자산 기준·무주택 요건·모집 시기를 **확정 / 발표 예정** 으로 나눠 표시, 사이트맵·푸터에 기간에만 노출

### 11. 홈 응답 속도 (TTFB·LCP)
- `next.config.js`: 공개 화면 `Cache-Control: public, max-age=0, s-maxage=86400, stale-while-revalidate=86400`, `/mypage`·`/admin`·개인 API 는 `private, no-store` 유지. `generateBuildId = GITHUB_SHA` + 모든 응답 `x-build-id`
- `web/worker.ts` (신설): OpenNext Worker 앞에 **Cache API 엣지 캐시**. 공개 화이트리스트 + GET 만, `Set-Cookie` 응답 제외, 캐시 키에 배포 판 → **재배포 전까지 유지**
- `wrangler.jsonc` `main` → `worker.ts`
- 홈 HTML 은 191KB 로 큰 편이라, 엣지 캐시로 R2 왕복·Worker 라우팅을 없애는 것이 가장 큰 개선

## 검증
- `tsc --noEmit` · `eslint` · `npm test` 통과 (새 테스트 `tests/amendments.test.cjs`: 정정 합치기·카드 요약)
- 파이프라인 `pytest` 126개 통과 · 새 `tests/test_units.py` 5개(실제 공고문 글자) · `ruff` 통과

## 배포 뒤 확인할 것
- `worker.ts` 엣지 캐시는 **로컬에서 wrangler 번들을 돌릴 수 없어** 실제 배포로만 검증됩니다. 배포가 실패하면 이전 배포가 유지되니, 머지 뒤 `cloudflare-deploy.yml` 결과와 `curl -I https://home.mmooaa.com/` 의 `x-edge-cache`·`Cache-Control` 을 확인해 주세요. 문제가 있으면 `wrangler.jsonc` 의 `main` 을 `.open-next/worker.js` 로 되돌리면 원상복구됩니다.
- 주택형별 표는 **다음 수집·가공부터** 새 공고에 채워집니다. 기존 글은 `refine` → `apply-refined` 를 한 번 돌리면 같은 값이 붙습니다.
