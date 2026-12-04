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
import openNextWorker from "../.open-next/worker.js";

// OpenNext 가 내보내는 Durable Object·큐 클래스도 그대로 넘긴다 (wrangler 가 찾는다)
export * from "../.open-next/worker.js";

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
      if (hit) return withHeader(hit, "x-edge-cache", "HIT");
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
    ctx.waitUntil(cache.put(key, stored.clone()));
    return withHeader(stored, "x-edge-cache", "MISS");
  },
};

export default edgeCacheWorker;
