import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import r2IncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/r2-incremental-cache";
import doQueue from "@opennextjs/cloudflare/overrides/queue/do-queue";

/**
 * ISR(시간 기반 재생성)은 **요청 밖에서** 한다.
 *
 * 큐를 붙이지 않으면 revalidate 시간이 지난 페이지의 첫 요청이 그 요청 안에서 다시 그려지고,
 * 그 렌더가 Workers 무료 플랜 CPU 10ms 를 넘기면 사용자에게 503(error code: 1102) 이 나간다
 * (2026-11-25 `/community`·`/post/[slug]` 간헐 503 의 원인).
 *
 * doQueue 는 재생성 요청을 Durable Object 로 넘겨 중복을 합치고, 방문자에게는 만들어 둔 (조금 낡은)
 * 페이지를 먼저 보낸다. 새로 그리기가 한도를 넘겨 실패해도 방문자는 오류를 보지 않고,
 * 큐가 지수 백오프로 다시 시도한다. 바인딩은 wrangler.jsonc 의 NEXT_CACHE_DO_QUEUE.
 */
export default defineCloudflareConfig({
  incrementalCache: r2IncrementalCache,
  queue: doQueue,
});
