/**
 * 페이지 유형 — 수익 측정 단위.
 * GA4 의 page_type 값과 애드센스 URL 채널(docs/measurement.md)이 같은 구분을 쓴다.
 */
export type PageType =
  | "home"
  | "detail"
  | "category"
  | "region"
  | "latest"
  | "community"
  | "trust"
  | "account"
  | "other";

export function pageType(pathname: string): PageType {
  if (pathname === "/") return "home";
  if (pathname.startsWith("/post/")) return "detail";
  if (pathname.startsWith("/category/")) return "category";
  if (pathname.startsWith("/region/")) return "region";
  if (pathname === "/latest") return "latest";
  if (pathname === "/community" || pathname.startsWith("/community/")) return "community";
  if (["/about", "/contact", "/terms", "/privacy"].includes(pathname)) return "trust";
  if (/^\/(mypage|auth|admin)(\/|$)/.test(pathname)) return "account";
  return "other";
}
