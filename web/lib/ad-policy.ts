/**
 * 광고 노출 정책 — 한 곳에서 정한다
 *
 * 광고는 수익원이지만, 광고 때문에 사이트를 꺼리면 노출 자체가 사라진다.
 * 그래서 "몇 개를 넣느냐"보다 "어디에 넣느냐"로 접근한다. 개수는 아래 '지면별 최대 개수'.
 *
 * 원칙
 *  1. 사용자가 과업 중일 때는 넣지 않는다.
 *     로그인·가입·조건 입력은 광고를 볼 상태가 아니다.
 *  2. 신뢰가 걸린 화면은 비운다.
 *     자격 판정 결과 옆의 광고는 결과 자체를 광고처럼 보이게 만든다.
 *  3. 첫 화면은 콘텐츠로 시작한다.
 *     검색으로 들어온 사람이 처음 보는 게 광고면 바로 나간다 → 본문 맨 위 광고 없음.
 *  4. 왼쪽 사이드바는 고정 지면 (데스크탑, 본문과 겹치지 않을 때만).
 *     오른쪽은 신청 정보·버튼 자리라 광고를 두지 않는다.
 *
 * 지면별 최대 개수
 *  - 상세: '한눈에 보기' 아래(post-top) + 본문 중간(post-mid) + 글 맨 끝(post-bottom) = 3
 *    + 왼쪽 사이드바. 2026-11-10 까지는 해설 아래·관련 사업 사이까지 5개였는데, 휴대폰에서 광고가 글 높이의 1/4 이라 뺐다.
 *    첫 광고는 제목·요약·한눈에 보기를 읽은 뒤에 나온다 — 첫 화면은 여전히 콘텐츠.
 *  - 목록(메인·지역·분야): 왼쪽 사이드바 + 목록 아래 + 푸터 = 3
 *  - 계산기: 왼쪽 사이드바 + 결과↔해설 사이 + 해설 중간 + 푸터 = 4 (휴대폰 3)
 *  - 상황별 가이드·제도 비교(상세): 왼쪽 사이드바 + 본문 중간 + 푸터 = 3
 *  - 목록: 3번째·12번째 카드 뒤 (LIST_AD_AFTER)
 *  - 서식 다운로드(/post/.../download): 왼쪽 사이드바 + 본문 위·중간 + 푸터 = 4
 *    파일 버튼만 있는 화면은 도어웨이 페이지가 되므로 사업 안내·준비 서류·주의할 점을 함께 둔다(2026-11-30)
 *
 * 내용이 얇은 화면 — 광고도, 검색 색인도 하지 않는다
 *  - 목록(분야·지역) 건수가 MIN_LISTING_ITEMS 미만 → 광고 없음 + noindex
 *  - 404 → 광고 없음
 *  페이지는 isThinListing() 으로 판단하고, 광고를 끌 때는 <NoAds /> 를 그린다.
 *  메인은 예외다 — 검색 결과가 0건이어도 히어로·계산기·지역 패널이 남아 얇은 화면이 아니다.
 *  0건일 때 거두는 건 목록 안의 인피드 광고뿐이고 푸터·레일은 그대로 둔다 (app/HomeClient.tsx).
 *
 * '공식 정부 사이트 아님' 고지 — 광고가 나오는 경로는 본문 위에 항상 보인다 (showsNotOfficialNotice).
 *  서브도메인이 gov. 로 시작해 공공기관으로 오인할 수 있기 때문.
 *
 * AdSense 대시보드의 자동 광고(인텐트 기반 형식·비네트·앵커)는 끈다 — 이 정책 밖에서 광고가 늘어난다.
 */

/** 목록 그리드에서 광고를 끼우는 위치 — 이 번호(0부터)의 카드 뒤. 3번째·12번째 뒤 = 휴대폰 1열·데스크톱 3열 모두 줄 사이 */
export const LIST_AD_AFTER = new Set([2, 11]);

/** 목록 페이지가 광고·색인 대상이 되는 최소 건수 */
export const MIN_LISTING_ITEMS = 5;

/** 목록이 얇아서 광고를 거두고 noindex 할지 */
export function isThinListing(count: number): boolean {
  return count < MIN_LISTING_ITEMS;
}

export type AdSurface =
  | "in-article"  // 본문 중간 — 읽기 흐름의 자연스러운 쉼표
  | "grid"        // 목록 카드 아래
  | "side"        // 데스크탑 왼쪽 고정 사이드바
  | "footer";     // 페이지 하단 배너

const NONE: AdSurface[] = [];

const TRUST_PATHS = new Set(["/about", "/contact", "/terms", "/privacy"]);

/** 경로에 허용되는 광고 지면 */
export function allowedSurfaces(pathname: string): AdSurface[] {
  // ── 광고 없음 ──────────────────────────────────────────
  if (pathname.startsWith("/auth")) return NONE;                       // 가입 마찰
  if (pathname.startsWith("/mypage")) return NONE;                      // 계정 설정
  if (TRUST_PATHS.has(pathname)) return NONE;                           // 소개·약관·방침 — 운영 주체를 확인하는 화면
  if (pathname.startsWith("/admin")) return NONE;                       // 운영자 화면
  // 회원 게시판 — 글도 댓글도 회원이 쓴 내용이라, 사이트가 책임질 편집 콘텐츠가 아니다.
  // 얇은 글·댓글만 있는 화면에 광고를 붙이지 않는다는 원칙(AdSense 정책)에 맞춰 비운다.
  if (pathname === "/community" || pathname.startsWith("/community/")) return NONE;

  // ── 서식 다운로드 안내 — 같은 글의 서식 파일을 받으러 한 번 거치는 화면 ──
  //    상세(`/post/`)보다는 가벼운 화면이라 지면을 셋 다 허용한다(본문 위·중간 + 왼쪽 레일 + 푸터).
  //    파일 버튼과 광고는 my-8 로 떨어뜨리고, 사업 안내·준비 서류·주의할 점을 함께 두어 도어웨이 페이지가 되지 않게 한다
  //    (app/post/[slug]/download/page.tsx). 이 규칙은 아래 `/post/` 규칙보다 먼저 걸려야 한다
  //    — `/post/` 는 footer 를 빼기 때문.
  if (/^\/post\/[^/]+\/download\/?$/.test(pathname)) return ["in-article", "side", "footer"];

  // ── 읽기 화면 — 주력 지면 (푸터 배너는 빼서 3개로 제한) ──
  if (pathname.startsWith("/post/")) return ["in-article", "side"];

  // ── 계산기: 입력 칸 사이에는 넣지 않고, 결과↔해설 사이 1개 + 해설 중간 1개 ──
  if (pathname === "/calculator") return ["side", "footer"];
  if (pathname.startsWith("/calculator/")) return ["in-article", "side", "footer"];

  // ── 상황별 가이드·제도 비교 (2026-11-18 추가) ──────────
  //    읽기 화면이므로 계산기와 같은 지면을 쓴다. 첫 화면은 콘텐츠로 시작하고(맨 위 광고 없음),
  //    단계·비교표를 읽은 중간에 1개만. 외부 공식 사이트 링크·계산기 버튼과는 떨어뜨렸다.
  //    인피드 단위는 쓰지 않고 상세와 같은 디스플레이 단위(post-mid)를 쓴다 — 전용 단위를 만들기 전까지.
  if (pathname === "/guide" || pathname === "/compare") return ["side", "footer"];
  if (pathname.startsWith("/guide/") || pathname.startsWith("/compare/")) return ["in-article", "side", "footer"];

  // ── 용어 사전: 근거 있는 정의 15개 — 중간에 1개 ──
  if (pathname === "/glossary") return ["in-article", "side", "footer"];

  // ── 목록 ──────────────────────────────────────────────
  if (pathname === "/" || pathname === "/latest" || pathname.startsWith("/region/") || pathname.startsWith("/category/")) return ["grid", "side", "footer"];

  return ["footer"];
}

export function isAllowed(pathname: string, surface: AdSurface): boolean {
  return allowedSurfaces(pathname).includes(surface);
}

/** 본문 위에 '공식 정부 사이트 아님' 고지를 보일지 — 광고 지면이 하나라도 있는 경로 */
export function showsNotOfficialNotice(pathname: string): boolean {
  return allowedSurfaces(pathname).length > 0;
}

/**
 * 애드센스 스크립트 자체를 넣을지 — 광고 지면이 없는 경로(로그인·가입·조건 입력·마이페이지·소개·404)에는
 * 스크립트도 싣지 않는다. 대시보드에서 자동 광고(앵커·전면)를 켜더라도 그 화면엔 나올 수 없게.
 */
export function loadsAdSense(pathname: string): boolean {
  return allowedSurfaces(pathname).length > 0;
}

/** 푸터 배너 단위 — 계산기는 홈과 단위를 나눠 위치별 성과를 본다 */
export function footerSlotFor(pathname: string): "footer-banner" | "calc-footer" {
  return pathname.startsWith("/calculator") ? "calc-footer" : "footer-banner";
}
