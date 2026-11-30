"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import AdSlot from "./AdSlot";
import { isAllowed } from "@/lib/ad-policy";
import { useAdsSuppressed } from "@/lib/ad-suppress";

/**
 * 왼쪽 고정 사이드바 광고 (데스크탑 전용)
 *
 * - 본문 왼쪽 여백에 붙어 스크롤을 따라온다. 본문과 겹치면 안 되므로
 *   여백 폭을 재서 160px → 120px → 숨김 순으로 맞춘다.
 * - 숨길 때는 아예 렌더링하지 않는다 (display:none 광고는 정책 위반 + 폭 0 오류).
 * - 홈에서는 첫 화면에 광고를 두지 않는다. 접속하자마자 히어로("몰라서 놓치는 혜택")와
 *   검색창보다 광고가 먼저 보이던 문제 — 화면 아래로 한 번 내려간 뒤에만 레일을 그린다.
 *   (대부분 폭에서는 여백이 모자라 레일이 아예 안 그려지고, 1800px 이상에서만 보인다)
 */
const CONTENT_WIDTH: { test: (p: string) => boolean; width: number }[] = [
  { test: (p) => p === "/", width: 1120 },
  { test: (p) => p.startsWith("/calculator/"), width: 672 }, // max-w-2xl
  { test: (p) => p === "/guide" || p.startsWith("/guide/") || p === "/compare" || p.startsWith("/compare/"), width: 768 }, // max-w-3xl (허브는 5xl)
  { test: (p) => p === "/glossary" || p === "/latest", width: 768 }, // max-w-3xl (latest 는 5xl 이지만 레일 공간 넉넉)
  { test: () => true, width: 1024 }, // max-w-5xl 페이지들
];
const GAP = 20;
/** 홈 첫 화면(히어로·검색·상황 카드)이 끝나는 지점 — 이 아래로 내려가야 레일 광고를 그린다 */
const HOME_FIRST_SCREEN_PX = 640;
/** 거터 폭에 따라 고를 레일 폭 — 넓은 순. 160 은 반응형이 채울 규격이 거의 없어 300 만 쓴다
 *  (300×600 고정 요청은 2026-11 한 주 66회 중 0회 채워졌다 → 크기를 애드센스에 맡기는 반응형으로) */
const RAIL_WIDTHS = [300];

export default function LeftRailAd() {
  const pathname = usePathname() || "/";
  const [rail, setRail] = useState<{ width: number; left: number } | null>(null);
  /** 홈에서 첫 화면을 지났는지 — 다른 화면은 늘 그린다 */
  const [pastFirstScreen, setPastFirstScreen] = useState(false);
  const suppressed = useAdsSuppressed();
  const allowed = isAllowed(pathname, "side") && !suppressed;
  const contentWidth = CONTENT_WIDTH.find((c) => c.test(pathname))!.width;

  useEffect(() => {
    if (!allowed) { setPastFirstScreen(false); return; }
    if (pathname !== "/") { setPastFirstScreen(true); return; }
    const measure = () => setPastFirstScreen(window.scrollY > HOME_FIRST_SCREEN_PX);
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    return () => window.removeEventListener("scroll", measure);
  }, [allowed, pathname]);

  useEffect(() => {
    if (!allowed) { setRail(null); return; }
    const measure = () => {
      const gutter = (window.innerWidth - contentWidth) / 2;
      const width = RAIL_WIDTHS.find((w) => gutter >= w + GAP * 2) ?? 0;
      setRail(width ? { width, left: Math.max(GAP, gutter - width - GAP) } : null);
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [allowed, contentWidth]);

  if (!rail || !pastFirstScreen) return null;
  return (
    <div className="left-rail-ad" style={{ left: rail.left, width: rail.width }} aria-label="광고">
      <span className="left-rail-label">광고</span>
      {/* 경로가 바뀌면 새로 요청. 반응형 — 300px 폭 안에서 애드센스가 300×250·300×600 등 채울 수 있는 크기를 고른다 */}
      <AdSlot key={pathname} slot="sidebar-sticky" />
    </div>
  );
}
