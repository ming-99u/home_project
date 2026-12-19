/**
 * 필터·검색 주소(`?cat=`·`?q=`·`?region=`…)는 **서버가 거르지 않고 같은 목록 HTML 을 준다** — 브라우저가
 * 주소를 읽어 카드를 가린다(app/useUrlParams.ts). 그래서 같은 내용이 여러 주소로 열린다.
 *
 * 왜 색인에서 빼나 (2026-12-19 이용자 점검)
 *  · `/open?q=신혼`·`/?cat=행복주택` 이 `/open`·`/` 와 같은 HTML 을 200 으로 돌려주고 canonical 만
 *    쿼리 없는 주소를 가리켰다. 크롤러가 canonical 을 무시하는 경우 중복 색인이 쌓이고, JS 를 돌리지 않는
 *    AI 에이전트는 **전체 목록**을 "행복주택만 걸러 낸 결과"로 읽는다.
 *  · 같은 문제를 복지모아는 2026-12-18 에 `X-Robots-Tag: noindex, follow` 로 정리했다(gov `edge-cache-rules.mjs`).
 *    공공임대모아도 같은 기준을 쓴다 — 색인에서만 빼고 링크는 따라가게 둔다.
 *
 * 대상이 아닌 것
 *  · 계산기 주소의 조건(`/calculator/deposit?deposit=…`)은 답이 달라지는 진짜 화면이라 엣지가 문단을
 *    채워 준다(worker.ts withCalcSummary) — 색인을 막지 않는다.
 *  · 상세(`/post/…`)의 `utm_*`·`_rsc` 같은 추적·내부 파라미터도 화면 내용을 바꾸지 않지만, 상세는
 *    쿼리와 무관하게 자기 canonical 을 쓰므로 여기서 건드리지 않는다.
 */

/** 목록을 브라우저에서 거르는 공개 목록 화면 */
const FILTER_PATHS: RegExp[] = [
  /^\/$/,
  /^\/open\/?$/,
  /^\/latest\/?$/,
  /^\/region\/[^/]+\/?$/,
  /^\/category\/[^/]+\/?$/,
];

/** RSC(프리페치)·엣지 내부 파라미터 — 화면 내용을 가르지 않으므로 조건으로 세지 않는다 */
const INTERNAL_PARAMS = new Set(["_rsc", "__edge", "__origin"]);

/**
 * 이 주소가 필터·검색 조건을 단 목록 주소인가 → 붙일 `X-Robots-Tag` 값(아니면 null).
 *
 * @param url 요청 주소
 */
export function noindexTag(url: URL): string | null {
  if (!FILTER_PATHS.some((pattern) => pattern.test(url.pathname))) return null;
  const hasCondition = [...url.searchParams.keys()].some((key) => !INTERNAL_PARAMS.has(key));
  if (!hasCondition) return null;
  return "noindex, follow";
}
