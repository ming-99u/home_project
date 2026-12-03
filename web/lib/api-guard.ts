/**
 * 공개 목록 API 방어 — CORS 출처 제한 + 잦은 순회(offset) 차단.
 *
 * 왜 필요한가
 *  - 예전에는 next.config.js 가 공개 읽기 API 에 `Access-Control-Allow-Origin: *` 를 붙여 두어서,
 *    어느 사이트든 브라우저에서 우리 목록 JSON 을 그대로 읽어 갈 수 있었다.
 *  - 목록 API 는 offset 만 바꾸면 전체를 끝까지 받을 수 있어서, 짧은 시간에 수백 건을 반복해
 *    긁는 요청이 Workers CPU·Supabase 비용과 정상 방문자의 응답 시간을 먹는다.
 *
 * 정한 선
 *  - CORS: 이 사이트 자체 출처(운영 도메인·Cloudflare 미리보기 Worker)와 개발 중 로컬 주소에서
 *    온 요청에만 `Access-Control-Allow-Origin` 을 요청한 값 그대로 돌려준다. 그 밖의 오리진에는
 *    헤더 자체를 붙이지 않으므로 브라우저가 응답을 읽지 못한다. 모든 응답에 `Vary: Origin` 을
 *    붙여 CDN·브라우저 캐시가 출처별로 갈리게 한다.
 *  - 순회: 같은 IP 가 1분에 offset>0 요청을 30번 넘게 하거나, 1분 동안 요청한 offset 의 합이
 *    6,000 을 넘으면 429(`Retry-After: 60`). 사람이 '더 보기'로 몇 장 넘기는 정도(1분에 30장
 *    이하)는 걸리지 않고, pageSize=100 으로 전체를 두 바퀴 이상 훑는 패턴이 걸린다.
 *  - 세는 곳: Worker 인스턴스 메모리(모듈 전역 Map). 무료 플랜의 CPU·저장소를 쓰지 않는다.
 *    인스턴스마다 따로 세므로 요청이 여러 인스턴스로 나뉘면 실제 허용량은 그만큼 커진다 —
 *    정확한 차단보다 값싼 완충이 목적이다.
 */

/** 헤더만 읽으면 되는 최소 타입 — NextRequest·Request 둘 다 그대로 들어온다 */
export type HeaderReader = { headers: { get(name: string): string | null } };

/**
 * 이 사이트 자체 출처 — 운영 도메인 + Cloudflare Worker 주소.
 * 도메인을 바꾸면 lib/site.ts 와 함께 이 목록도 고친다(배포 환경변수 NEXT_PUBLIC_URL 이
 * 설정돼 있으면 그 출처는 아래 allowedOrigins 가 자동으로 더한다).
 */
const SITE_ORIGINS = [
  "https://home.mmooaa.com",
  "https://home-project.bokji-alimi.workers.dev",
  "https://home-project-preview.bokji-alimi.workers.dev",
];

/** 1분에 허용하는 offset>0 요청 수 — '더 보기'로 30장까지는 사람이 쓸 수 있는 양 */
export const MAX_OFFSET_REQUESTS = 30;
/** 1분에 허용하는 offset 합 — pageSize=100 이면 1,100건 부근에서 걸린다 */
export const MAX_OFFSET_DEPTH = 6_000;
/** IP 버킷 상한 — 넘으면 통째로 비운다(메모리가 무한히 늘지 않게) */
const MAX_BUCKETS = 5_000;
const WINDOW_MS = 60_000;

export type RateLimitResult = { ok: true } | { ok: false; retryAfter: number };

type Bucket = { times: number[]; offsets: number[] };
const buckets = new Map<string, Bucket>();

let allowedCache: Set<string> | null = null;

function toOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    return new URL(raw).origin;
  } catch {
    return null; // 잘못된 값은 무시한다 — 설정 실수로 전부 막히지 않게
  }
}

function allowedOrigins(): Set<string> {
  if (!allowedCache) {
    const set = new Set(SITE_ORIGINS);
    for (const raw of [process.env.NEXT_PUBLIC_URL, process.env.NEXT_PUBLIC_SITE_URL]) {
      const origin = toOrigin(raw);
      if (origin) set.add(origin);
    }
    allowedCache = set;
  }
  return allowedCache;
}

function isLocalOrigin(origin: string): boolean {
  try {
    const { protocol, hostname } = new URL(origin);
    if (protocol !== "http:") return false;
    return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
  } catch {
    return false;
  }
}

/** 이 출처에서 온 요청에 응답을 읽게 해 줄 것인가 */
export function isAllowedOrigin(origin: string | null | undefined): boolean {
  if (!origin || origin === "null") return false; // file://·샌드박스 iframe
  if (allowedOrigins().has(origin)) return true;
  // 개발(npm run dev)에서만 로컬 주소 허용 — 배포 빌드는 NODE_ENV=production 이다
  return process.env.NODE_ENV !== "production" && isLocalOrigin(origin);
}

/**
 * 공개 API 응답에 붙일 CORS 헤더.
 * 허용 출처일 때만 `Access-Control-Allow-Origin` 이 들어가고, 늘 `Vary: Origin` 이 붙는다.
 */
export function corsHeaders(req: HeaderReader): Record<string, string> {
  const origin = req.headers.get("origin");
  const headers: Record<string, string> = { Vary: "Origin" };
  if (origin && isAllowedOrigin(origin)) headers["Access-Control-Allow-Origin"] = origin;
  return headers;
}

/** 요청자 IP — Cloudflare 가 붙여 주는 값을 먼저 본다(프록시 뒤에서도 실제 방문자) */
export function clientIp(req: HeaderReader): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf && cf.trim()) return cf.trim();
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const real = req.headers.get("x-real-ip");
  if (real && real.trim()) return real.trim();
  return "unknown";
}

function prune(bucket: Bucket, now: number): void {
  while (bucket.times.length > 0 && now - bucket.times[0] >= WINDOW_MS) {
    bucket.times.shift();
    bucket.offsets.shift();
  }
}

function retryAfterSeconds(bucket: Bucket, now: number): number {
  if (bucket.times.length === 0) return 60;
  const remaining = WINDOW_MS - (now - bucket.times[0]);
  return Math.min(60, Math.max(1, Math.ceil(remaining / 1000)));
}

/** 창 안의 기록을 보고 한도를 넘으면 막고, 아니면 이번 요청을 기록한다 */
function take(
  key: string,
  offset: number,
  now: number,
  maxRequests: number,
  maxDepth: number
): RateLimitResult {
  if (buckets.size > MAX_BUCKETS) buckets.clear();
  const bucket = buckets.get(key) ?? { times: [], offsets: [] };
  buckets.set(key, bucket);
  prune(bucket, now);
  const depth = bucket.offsets.reduce((sum, value) => sum + value, 0);
  if (bucket.times.length >= maxRequests || (maxDepth > 0 && depth + offset > maxDepth)) {
    return { ok: false, retryAfter: retryAfterSeconds(bucket, now) };
  }
  bucket.times.push(now);
  bucket.offsets.push(offset);
  return { ok: true };
}

/**
 * 목록 API 의 offset 순회 가드.
 * offset 이 0 이면(첫 장·필터 변경) 세지 않는다 — 정상 탐색을 막지 않기 위해서다.
 */
export function guardOffsetTraversal(
  req: HeaderReader,
  offset: number,
  now: number = Date.now()
): RateLimitResult {
  if (!Number.isFinite(offset) || offset <= 0) return { ok: true };
  return take(clientIp(req), offset, now, MAX_OFFSET_REQUESTS, MAX_OFFSET_DEPTH);
}

/** offset 없이 q 로만 찾는 목록 API(비즈모아 검색)용 — 같은 IP 의 1분 요청 수만 센다 */
export function guardRequestBurst(
  req: HeaderReader,
  maxPerMinute: number,
  now: number = Date.now()
): RateLimitResult {
  return take(clientIp(req), 0, now, maxPerMinute, 0);
}

/** 테스트용 — 모아 둔 카운터와 출처 캐시를 비운다 */
export function resetApiGuardForTests(): void {
  buckets.clear();
  allowedCache = null;
}
