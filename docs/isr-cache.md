# 화면 캐시 — 왜 시간 갱신(ISR)을 끄고 배포 때 HTML 을 만드는가

2026-12-03 복지모아(`gov_project`) 운영에서 `/` · `/latest` · `/category/*` · `/calculator/*` 가
**간헐 HTTP 500** 과 **503 (error code: 1102)** 으로 8번 중 3~5번 끊겼다. 원인은 ISR 이었고,
같은 구조(Next.js 16 + `@opennextjs/cloudflare`, Workers 무료 플랜 CPU 10ms)를 쓰는 공공임대모아도
같은 사고가 날 수 있어 **같은 방식으로 맞췄다**. 아래는 그 결정과 되돌리는 법이다.

## 증상 (복지모아 실측)

| 경로 | 응답 | 비고 |
| --- | --- | --- |
| `/`, `/latest`, `/category/*`, `/calculator/*`, `/post/*`, `/community` | 200 과 500/503 이 섞임 (40~50%) | `export const revalidate` 가 있던 화면 |
| `/about`, `/privacy`, `/terms` | 항상 200 | `revalidate` 가 없던 정적 화면 |
| `/api/stats`, `/api/sitemap`, `/rss.xml` | 500 섞임 | `revalidate` 가 있던 라우트 |

500 응답은 본문 `Internal Server Error`(21바이트)에 CPU 5ms — **CPU 초과가 아니라 렌더 도중 던져진
예외**였고, 503 은 `1102` = 무료 플랜 CPU 10ms 초과였다.

## 원인 — 요청이 끝난 뒤에 끝나야 하는 재생성

```
Error: This promise was created by a request that has since ended, so it can never settle.
With the handle_cross_request_promise_resolution compatibility flag, a promise can only settle
in the request that created it, and settling it after that request ends is dropped.
    at async rF.get (worker.js)        ← Next 16 ResponseCache.get
```

1. ISR 화면의 캐시가 `revalidate`(5분·30분) 만큼 지나 STALE 이 된다.
2. `ResponseCache.get()` 이 **먼저 낡은 HTML 로 응답을 끝낸다**.
3. 이어지는 재생성(다시 그리기 → R2 쓰기)은 그 요청 컨텍스트에 매달려 있다.
4. 응답이 끝나 컨텍스트가 사라지면 후속 작업은 **버려진다**.
5. 재생성 프로미스는 끝나지 않은 채 `ResponseCache.getBatcher.pending` 에 남는다(isolate 공유).
6. 다음 요청이 같은 화면을 부르면 그 죽은 프로미스를 기다린다 → 500.
7. isolate 가 살아 있는 동안 그 화면은 계속 500 → 8번 중 3~5번 실패처럼 보인다.

`handle_cross_request_promise_resolution` 은 `compatibility_date` 2024-10-14 부터 기본으로 켜지는
플래그다(우리는 2026-11-01). 설정 문제가 아니라 **Next 16 과 Workers 요청 수명이 맞지 않는 문제**다.

## 고친 방법 — 캐시가 STALE 이 되는 순간 자체를 없앤다

**1) 화면·라우트의 시간 갱신 끄기** — `export const revalidate = 300 | 1800 | 3600 | 86400` → **`false`**.
바뀐 곳: `/`, `/latest`, `/category/[slug]`, `/region/[sido]`, `/compare(/[slug])`,
`/calculator/{deposit,eligibility}` · `/post/[slug](/download)` · `/community(/[id])`,
`/api/stats`, `/api/sitemap`, `/rss.xml`, `/llms.txt`.

**2) 데이터 fetch TTL 도 배포 주기보다 길게** — `PUBLIC_REVALIDATE` 1800 → 365일(`lib/supabase.ts`).
OpenNext 는 **페이지 캐시 TTL 을 그 페이지가 부른 fetch TTL 중 가장 짧은 값**으로 잡는다(PR #74 실측).
화면 revalidate 만 false 로 두면 fetch 1800초가 상한이 되어 30분마다 다시 STALE 이 된다.

후기·게시판은 예외다. **API**(`/api/community/posts`)는 회원이 방금 쓴 글이 바로 보여야 하므로
5분(`REVIEW_REVALIDATE`)을 유지한다. 다만 **화면 서버 렌더**가 그 값을 쓰면 페이지 TTL 이 5분으로
깎이므로 `viewer.revalidate = PUBLIC_REVALIDATE` 를 넘긴다(`lib/community.ts` `Viewer`).
새 글은 화면이 브라우저에서 API 로 받아 덮으므로 첫 그림이 배포 시점이어도 된다.

**3) 카드의 후기 수만 브라우저가 다시 받는다** — 화면이 배포 때 만들어지면 카드의
`후기·팁 N` 도 그때 값에 머문다. 숫자만은 새 글이 올라오면 바로 보여야 하므로
`/api/community/counts?ids=…`(최대 100개, `no-store`, 캐시 없이 집계)를 두고
`components/ReviewBadge.tsx` 가 마운트 때 한 번(카드 여러 장 → 요청 1번) 받아 배지를 덮어쓴다.
조회가 실패하면 서버가 그린 값을 그대로 둔다.

내용 갱신은 이렇게 이뤄진다.

- **자료·해설·사이트맵**: 매일 수집·가공 뒤 재배포에서 새로 만든다. 5분·30분 지연을 잃는 것이 아니라
  배포 주기만큼만 늦어진다.
- **목록·후기·통계**: 화면이 브라우저에서 `/api/programs` · `/api/stats` · 게시판 API 로 받아 덮는다.
- **계산기 기준값(`home_calc_rules`)·자료 데이터**: DB 수정은 **다음 배포부터** 반영된다
  (Data Cache 도 배포 전까지 유지된다).

## 배포 직후에 남는 것 — 옛 캐시 항목

OpenNext 의 R2 ISR 캐시 키에는 buildId 가 들어가지만, 복지모아에서는 배포를 넘겨 옛 항목이 남는 것을
확인했다. 대부분 경로는 배포 때 다시 채워져 `s-maxage=31536000`(시간 갱신 없음)이 되지만, 옛 300초
항목이 남은 경로는 한 번 더 STALE 이 될 수 있다. 그때 500 이 보이면 R2 버킷의 `incremental-cache/`
옛 앞머리를 비우면 다음 요청부터 새로 그린다.

## searchParams 로 요청마다 SSR 이던 두 화면 — 2026-12-03 정적화

`/region/[sido]`(=`?cat=`) 와 `/post/[slug]/download`(=`?i=`) 는 서버가 `searchParams` 를 읽어
`revalidate = false` 인데도 **요청마다 다시 그리는 화면**이었다(Workers 무료 CPU 10ms 초과 → 503/1102).
주소 조건을 브라우저가 읽게 바꿔 두 화면을 배포 때 한 번 그리는 정적으로 만들었다.

- `/region/[sido]`: 서버는 분야와 무관한 그 지역 전체(최대 50건)를 그리고, 분야 탭의 `?cat=` 은
  `components/RegionProgramList.tsx` 가 읽어 거른다. `generateStaticParams`(= `SIDO_LIST`)로 모든
  지역 허브를 배포 때 그려 첫 방문 요청에서 렌더하지 않는다.
- `/post/[slug]/download`: 글(slug)로 정해지는 내용은 서버가, 서식 번호(`?i=`)로 정해지는 조각
  (형식 배지·제목·다운로드 카드·서식 정보 두 줄·다른 서식 목록)은 `components/FormDownloadParts.tsx`
  가 브라우저에서 고른다. 범위 밖 `?i=` 는 404 대신 첫 서식을 연다(화면은 noindex, 들어오는 링크는
  모두 상세 페이지가 만드는 올바른 번호).
- 주소를 읽는 방식은 홈과 같다 — `next/navigation` 의 `useSearchParams` 가 아니라 `app/useUrlParams.ts`
  (정적 HTML 에서 목록을 떼어 내지 않으려고 브라우저에서 주소를 직접 읽는다).

## 게시판 글 상세(/community/[id]) — 구운 글과 배포 뒤 새 글

2026-12-04. 이 화면은 `revalidate = false` 지만 `generateStaticParams` 가 없어서, **배포 뒤 처음 열리는
주소는 늘 그 자리에서 서버 렌더**를 했다. 공고와 달리 글은 사용자가 배포 뒤에도 새로 올리므로, 새 글의
첫 방문이 Workers 무료 CPU 10ms 를 넘기면 503(1102) 이 날 수 있었다.

- **구운 글** — `scripts/community-ids.mjs` 가 `npm run build` 앞(prebuild)에서 공개 글 id 목록을
  `web/lib/community-static-ids.json` 에 적고, `generateStaticParams` 가 그 목록으로 HTML 을 미리 그린다.
  이 글은 정적 HTML 그대로 나가서 서버가 아무것도 그리지 않는다.
- **배포 뒤 새 글(목록에 없는 id)** — 서버는 DB 를 읽지 않고 `components/CommunityPostShell` 만 보낸다.
  껍데기는 브라우저에서 `/api/community/posts/[id]` 를 불러 글·댓글을 그린다. 404(없는 글)·403(건의·제보)도
  API 응답에 맞춰 안내한다. `dynamicParams` 는 기본값(true)이라 새 글이 404 가 되지 않는다.
- 껍데기 화면은 검색에 남길 내용이 없으므로 `noindex` 다. 다음 배포에서 그 글도 목록에 들어가 구워지면
  그때부터 진짜 제목·본문·JSON-LD 가 HTML 에 들어간다.
- 목록은 **한 파일**을 구울 때와 화면이 같이 본다 — 두 곳이 어긋나면 조용히 한쪽만 동작한다
  (`tests/community-static-ids.test.cjs` 가 규칙을 고정한다).
- 환경값이 없거나 DB 가 잠깐 막히면 스크립트는 지난 목록을 그대로 두고 빌드는 계속된다. 목록이 비면
  미리 굽는 글은 없고 모든 글이 껍데기로 열린다(기능은 그대로, 첫 그림만 브라우저가 채운다).
- 되돌리려면 `prebuild` 를 빼고 `generateStaticParams`·껍데기 분기를 지우면 예전처럼 첫 요청이 그린다.

## 되돌리는 법

- 화면 파일의 `export const revalidate = false;` 를 원래 초로 바꾸면 ISR 이 돌아온다.
- 다만 아래 둘 중 하나가 먼저 준비돼야 한다. 안 그러면 500 이 다시 시작된다.
  1. Workers 유료 플랜(월 $5, CPU 30초)으로 올려 재생성이 끝까지 돌게 한다.
  2. `@opennextjs/cloudflare` 가 재생성을 요청 컨텍스트 밖(`ctx.waitUntil`/DO 큐)에서 끝내도록 고쳐진 뒤
     되돌린다(2026-12-03 현재 1.20.19 에 이 수정이 없다 — opennextjs-cloudflare#1464).
- `PUBLIC_REVALIDATE` 를 짧게 되돌릴 때는 화면 revalidate 를 먼저 숫자로 되돌린 뒤에 줄인다.

## 엣지 캐시 — 2026-12-04 (홈 첫 응답 느림)

`x-nextjs-cache: HIT` 는 OpenNext 의 R2 캐시이고 Cloudflare CDN 캐시가 아니다(`cf-cache-status` 없음).
그래서 방문마다 Worker 가 R2 에서 HTML 을 읽고 라우팅을 거쳤다.

1. `next.config.js` — 공개 화면에 `public, max-age=0, s-maxage=86400, stale-while-revalidate=86400`.
   `/mypage`·`/admin`·개인 API 는 `private, no-store` 그대로.
2. `web/worker.ts` — OpenNext Worker 앞에 Cache API(`caches.default`) 한 겹.
   `GET` + 화이트리스트(홈·목록·상세·카테고리·지역·비교·계산기·정책 화면)만, `Set-Cookie` 응답 제외,
   캐시 키에 배포 판(`x-build-id`)을 넣어 재배포 때 새 HTML 로 바뀐다.
   `wrangler.jsonc` 의 `main` 이 `worker.ts` 다.

되돌리기: `main` 을 `.open-next/worker.js` 로 되돌리고 `worker.ts` 삭제.
