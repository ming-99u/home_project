"use client";

import { usePathname } from "next/navigation";
import FloatingNav from "./FloatingNav";

/**
 * 사이트 공통 오른쪽 아래 이동 버튼 (맨 위 · 맨 밑).
 *
 * - 위아래로 긴 화면(홈·목록·카테고리·지역·가이드·계산기 등)에서 스크롤을 오갈 때 쓴다.
 * - 상세(/post/…)는 페이지가 직접 그리므로 여기서는 빼 둔다 — 두 번 그려지면 버튼이 겹친다.
 * - 로그인·가입(/auth/…)과 관리자(/admin)는 폼·표가 짧고 이미 화면 위쪽에 '뒤로' 링크가 있어 두지 않는다.
 * - 홈은 본문이 70rem 으로 다른 화면(64rem)보다 넓다 — 버튼이 본문 위로 올라오지 않게 폭을 함께 넘긴다.
 */
const HIDDEN_ON = [/^\/post\//, /^\/auth\//, /^\/admin(\/|$)/];

export default function SiteFloatingNav() {
  const pathname = usePathname() || "/";
  if (HIDDEN_ON.some((re) => re.test(pathname))) return null;
  return <FloatingNav contentWidth={pathname === "/" ? "70rem" : "64rem"} />;
}
