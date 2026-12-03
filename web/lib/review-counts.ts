/**
 * 목록 카드의 후기 수 배지 — 브라우저가 **숫자만** 다시 물어보는 경량 조회(`/api/community/counts`)의 규칙.
 *
 * 왜 필요한가
 *  2026-12-03 부터 화면 HTML 은 배포 때 한 번 만들고 시간 갱신(ISR)을 하지 않는다(docs/isr-cache.md).
 *  그래서 카드에 박힌 `후기·팁 N` 도 배포 시점 값에 머문다. 후기 수만은 새 글이 올라오면 바로 보여야
 *  하므로, 화면이 브라우저에서 이 API 로 그 숫자만 받아 배지를 덮어쓴다(components/ReviewBadge.tsx).
 *  조회가 실패하면 서버가 그린 값을 그대로 둔다 — 배지 하나 때문에 카드가 깨지지 않는다.
 *
 * 정한 선
 *  - 한 번에 100개(목록 한 장의 카드 수)까지. 넘으면 400 — 긴 id 목록으로 DB 를 계속 긁지 않는다.
 *  - 응답은 `Cache-Control: no-store`. 방금 센 값이어야 하고, CDN 에 남으면 의미가 없다.
 *  - id 는 화면이 이미 들고 있는 카드의 것만 받는다(새 검색·열람 통로가 아니다). 없는 id 는 0 이다.
 */
export const MAX_COUNT_IDS = 100;

/**
 * 공고 id 모양 — uuid(hex·하이픈). 이 값이 PostgREST 필터 문자열에 그대로 들어가므로
 * 이 모양만 통과시킨다(따옴표·괄호·쉼표로 필터를 흔들지 못하게).
 */
const ID_PATTERN = /^[0-9a-f-]{8,64}$/i;

/**
 * `?ids=a,b,c` → 중복 없는 id 목록.
 * 모양이 맞지 않는 값은 조용히 버리고, 100개를 넘으면 `ok: false`(라우트가 400 으로 답한다).
 */
export function parseCountIds(raw: string | null | undefined): { ok: boolean; ids: string[] } {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const part of (raw ?? "").split(",")) {
    const id = part.trim();
    if (!ID_PATTERN.test(id) || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return { ok: ids.length <= MAX_COUNT_IDS, ids: ids.slice(0, MAX_COUNT_IDS) };
}
