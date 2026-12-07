/**
 * home_programs.status — 웹이 어느 글을 보여 주는지 한 곳에서 정한다.
 *
 * - published : 공개 글 (목록·검색·추천·비교·사이트맵에 나온다)
 * - draft     : 작성 중 — 운영자가 확인할 수 있게 같이 읽는다 (지금까지의 동작 그대로)
 * - expired   : 마감 정리가 내린 글 (소프트 딜리트 — pipeline 의 home_close_expired() / apply-refined)
 *               목록·검색·추천·비교·사이트맵에서 빠지고, 상세 주소만 "마감된 공고" 안내로 남는다.
 * - error     : 수집·발행 실패 — 화면에 내지 않는다
 * - pending   : AI 2차 가공 대기 — 새 글은 여기로 들어오고, AI 가 쓴 해설이 검사를 통과해야 published 가 된다 (docs/ai-refine.md)
 * - skipped   : AI 가 올리지 않기로 한 글 — 둘 다 아래 목록에 없어 목록·상세·사이트맵 어디에도 나오지 않는다
 *
 * 상태별 목록을 화면 코드에 흩어 쓰면 한 곳만 빠뜨려 마감된 글이 목록에 새어 나온다.
 * 그래서 문자열 배열은 여기서만 만든다 (lib/db.ts · lib/curated-programs.ts 가 같이 쓴다).
 */

/** 목록·검색·추천·비교·사이트맵이 읽는 상태 */
export const VISIBLE_STATUS: string[] = ["published", "draft"];

/** 마감 정리가 내린 글 (비노출) */
export const EXPIRED_STATUS = "expired";

/** 상세 페이지가 읽는 상태 — 마감된 글도 "마감" 안내를 보여 주려고 함께 읽는다 */
export const DETAIL_STATUS: string[] = [...VISIBLE_STATUS, EXPIRED_STATUS];

/** 마감으로 내려간 글인가 — 상세 페이지가 안내 배너·noindex 를 켜는 기준 */
export function isExpired(status?: string | null): boolean {
  return status === EXPIRED_STATUS;
}
