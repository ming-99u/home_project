/**
 * 공개 목록 API 의 한 장 크기 — `limit`(또는 `pageSize`) 파싱.
 *
 * 왜 (2026-12-12 이용자 점검)
 *  `/api/programs?limit=100` 으로 불러도 **30건만** 왔고 응답에 총계가 없어, 에이전트가 전체 38건 중
 *  30건을 전부로 읽었다(`offset` 으로 37건까지는 긁히는데 1건은 API 로 닿지 않았다).
 *  예전에는 `pageSize` 만 받았고 상한이 100 이었다. 이제 `limit` 을 함께 받고 200건까지 허용한다.
 */

/** 한 번에 돌려줄 수 있는 최대 건수 — 공고가 수백 건이 되어도 한 요청이 DB·엣지를 붙잡지 않게 */
export const MAX_PROGRAM_PAGE_SIZE = 200;

/** 기본 한 장 — 예전과 같다(에이전트가 limit 을 주지 않을 때) */
export const DEFAULT_PROGRAM_PAGE_SIZE = 30;

/**
 * `limit`/`pageSize` 글자 → 한 장 건수. 숫자가 아니면 기본값, 상한을 넘으면 상한.
 * (모르는 값으로 500건을 달라고 해도 200건까지만 — offset 으로 이어 받게 한다)
 */
export function programPageSize(value: string | null | undefined): number {
  const parsed = parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return DEFAULT_PROGRAM_PAGE_SIZE;
  return Math.min(parsed, MAX_PROGRAM_PAGE_SIZE);
}
