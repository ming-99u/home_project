/**
 * Worker 진입점 — OpenNext Worker 앞에 **엣지 캐시**를 한 겹 둔다.
 *
 * 왜 (2026-12-04 사용자 지적: "홈 응답이 느리다")
 *  지금은 Cloudflare CDN 이 HTML 을 캐시하지 않는다(response 에 cf-cache-status 가 없다).
 *  모든 방문이 Worker 까지 올라와 R2 에서 HTML 을 읽고(OpenNext 캐시 HIT 라도) 라우팅을 거친다.
 *  그래서 한국에서 처음 여는 화면은 TTFB 가 1초를 넘기기도 한다.
 *  공고·금리는 하루 한 번(수집·재배포)만 바뀌므로, 같은 POP 에서 온 다음 방문은
 *  Cache API 에 담아 둔 HTML 을 바로 돌려주면 된다.
 *
 * 안전 규칙
 *  · GET 만, 아래 화이트리스트 경로만 캐시한다. `/admin`·`/api/*`·`/auth/*`·`/mypage`·`/me`
 *    처럼 세션·개인 조건이 걸린 경로는 **절대 캐시하지 않는다**(목록에 없으면 그냥 통과).
 *  · Set-Cookie 가 붙은 응답은 저장하지 않는다.
 *  · 캐시 키에 배포 판(build id)을 넣어, 재배포 뒤에는 새 HTML 을 쓴다 —
 *    "재배포까지 캐시"가 되고, 옛 화면이 계속 나가지 않는다.
 *  · 쿼리스트링은 키에서 뺀다 — 목록 화면은 조건을 브라우저가 읽으므로 같은 HTML 이다.
 */
import openNextWorker from "./.open-next/worker.js";
import { calcSummaryHtml } from "./lib/calc-summary";
import { queryRecord } from "./lib/calc-params";

// OpenNext 가 내보내는 Durable Object·큐 클래스도 그대로 넘긴다 (wrangler 가 찾는다)
export * from "./.open-next/worker.js";

/** 캐시해도 되는 공개 경로 — 세션과 무관한 정적 화면만 */
const CACHEABLE: RegExp[] = [
  /^\/$/,
  /^\/latest$/,
  /^\/open$/,
  /^\/post\/[^/]+$/,
  /^\/post\/[^/]+\/download$/,
  /^\/category\/[^/]+$/,
  /^\/region\/[^/]+$/,
  /^\/compare$/,
  /^\/compare\/[^/]+$/,
  /^\/community$/,
  /^\/prepare\/\d{4}$/,
  /^\/calculator$/,
  /^\/calculator\/(deposit|eligibility)$/,
  /^\/glossary$/,
  /^\/guide$/,
  /^\/about$/,
  /^\/contact$/,
  /^\/privacy$/,
  /^\/terms$/,
  /^\/sitemap\.xml$/,
  /^\/rss\.xml$/,
  /^\/llms\.txt$/,
];

/** 하루 — 데이터는 수집·재배포 때만 바뀐다 */
const EDGE_TTL_SECONDS = 86_400;

/**
 * 계산기 두 화면 — 주소에 조건이 실려 오면 그 조건으로 계산한 요약을 서버 HTML 에 넣는다.
 *
 * 왜 (2026-12-12 이용자 점검)
 *   `/calculator/deposit?deposit=…` 로 들어와도 서버 HTML 은 기본값만 담고 있었다(브라우저가 주소를 읽어 채우는 구조).
 *   크롤러·AI 에이전트는 JS 를 돌리지 않으므로 **기본값을 그 조건의 답으로 인용**했다.
 *   그렇다고 페이지에서 searchParams 를 읽으면 요청마다 SSR 이 되어 Workers 무료 플랜 CPU 10ms 를 넘긴다
 *   (2026-11~12 의 503, docs/isr-cache.md). 그래서 정적 HTML 은 그대로 두고,
 *   엣지에서 HTMLRewriter 로 `#calc-url-summary` 자리에만 문단을 넣는다 — 본문을 만들지 않고 흘려보낸다.
 *
 * 안전 규칙
 *   · 계산기 경로 + 조건 파라미터가 있을 때만, 200 · text/html · 압축되지 않은 본문일 때만 손댄다.
 *   · 계산에 실패하면(규칙 JSON 이 없거나 깨졌거나) **원본 응답을 그대로** 보낸다 — 화면은 지금과 같다.
 *   · 캐시에는 요약 없는 기본 HTML 이 들어간다. 조건마다 다른 문단은 매 요청 엣지에서 만든다.
 */
async function withCalcSummary(request: Request, response: Response): Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname !== "/calculator/deposit" && url.pathname !== "/calculator/eligibility") return response;
  if (!url.search) return response;
  if (response.status !== 200) return response;
  if (!(response.headers.get("content-type") ?? "").includes("text/html")) return response;
  // 압축된 본문은 HTMLRewriter 가 읽지 못한다 — 손대지 않고 그대로 보낸다(화면은 지금과 같다)
  if (response.headers.has("content-encoding")) return response;
  try {
    let rulesJson = "";
    const params = queryRecord(url.searchParams);
    const transformed = new HTMLRewriter()
      .on("#calc-rules-data", {
        text(chunk) {
          rulesJson += chunk.text;
        },
      })
      .on("#calc-url-summary", {
        element(element) {
          // 핸들러에서 던지면 스트림이 끊겨 화면이 깨진다 — 어떤 실패도 조용히 넘긴다
          try {
            const html = calcSummaryHtml(url.pathname, params, rulesJson);
            if (html) element.setInnerContent(html, { html: true });
          } catch {
            /* 요약 없이 보낸다 */
          }
        },
      })
      .transform(response);
    return withHeader(transformed, "x-calc-summary", "1");
  } catch {
    return response;
  }
}

let buildId: string | null = null;

function isCacheable(request: Request): boolean {
  if (request.method !== "GET") return false;
  const url = new URL(request.url);
  // 개인·운영 경로는 어떤 경우에도 캐시하지 않는다
  if (/^\/(api|admin|auth|mypage|me)(\/|$)/.test(url.pathname)) return false;
  return CACHEABLE.some((pattern) => pattern.test(url.pathname));
}

function withHeader(response: Response, name: string, value: string): Response {
  const copy = new Response(response.body, response);
  copy.headers.set(name, value);
  return copy;
}

const edgeCacheWorker = {
  async fetch(request: Request, env: unknown, ctx: ExecutionContext): Promise<Response> {
    if (!isCacheable(request)) {
      return openNextWorker.fetch(request, env, ctx);
    }

    const cache = caches.default;
    const url = new URL(request.url);
    const key = new Request(`${url.origin}${url.pathname}?__edge=${buildId ?? "0"}`, { method: "GET" });

    if (buildId) {
      const hit = await cache.match(key);
      if (hit) return withHeader(await withCalcSummary(request, hit), "x-edge-cache", "HIT");
    }

    const response = await openNextWorker.fetch(request, env, ctx);
    const deployed = response.headers.get("x-build-id");
    if (deployed) buildId = deployed;

    const type = response.headers.get("content-type") ?? "";
    const cacheable = response.status === 200 && type.includes("text/html") && !response.headers.has("set-cookie");
    if (!cacheable) return response;

    const stored = new Response(response.body, response);
    stored.headers.set("Cache-Control", `public, max-age=0, s-maxage=${EDGE_TTL_SECONDS}, stale-while-revalidate=${EDGE_TTL_SECONDS}`);
    stored.headers.delete("set-cookie");
    // 캐시에는 요약 없는 기본 HTML 을 넣고, 조건이 실린 주소는 매 요청 엣지에서 문단을 채운다
    ctx.waitUntil(cache.put(key, stored.clone()));
    return withHeader(await withCalcSummary(request, stored), "x-edge-cache", "MISS");
  },
};

export default edgeCacheWorker;
