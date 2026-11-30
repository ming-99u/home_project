/**
 * 화면 이동 도우미 — 탭·페이지를 옮길 때 "위에서 시작"하게 하는 한 곳.
 *
 * 예전에는 globals.css 의 `html { scroll-behavior: smooth; }` 하나에 기대었는데,
 * 이 전역 설정은 Next.js 가 라우트를 바꿀 때 하는 즉시 스크롤(0, 0)까지 부드럽게 만들어
 * 모바일에서 화면 전환이 천천히 미끄러지거나 중간에 걸렸다. 그래서 전역은 걷어내고,
 * 부드럽게 움직여야 하는 곳(이 파일)에서만 명시적으로 요청한다.
 *
 * 모션 줄이기를 켠 사용자에게는 움직이지 않고 바로 옮긴다.
 */
export function scrollBehavior(): ScrollBehavior {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "auto";
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
}

/** 페이지 맨 위로 (하단 독바에서 보고 있는 탭을 다시 눌렀을 때 등) */
export function scrollToTop() {
  window.scrollTo({ top: 0, behavior: scrollBehavior() });
}

/** 요소의 위쪽 끝으로 — 목록의 제목·툴바가 화면 맨 위에 오게 (scroll-margin-top 만큼 띄움) */
export function scrollToElementTop(el: HTMLElement | null | undefined) {
  el?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
}
