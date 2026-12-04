"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import AdSlot from "./AdSlot";
import { isAllowed } from "@/lib/ad-policy";
import { useAdsSuppressed } from "@/lib/ad-suppress";
import {
  MEASURE_LIMIT,
  REVEAL_SCROLL_Y,
  fitRail,
  leftmostContentLeft,
  type RailPlacement,
} from "@/lib/rail-ad";

/**
 * 왼쪽 고정 사이드바 광고 (데스크탑 전용)
 *
 * - 자리는 경로별 표가 아니라 **실제 DOM** 에서 잰다. `main` 안에서 화면을 꽉 채운 띠를 뺀
 *   가장 왼쪽 칸의 `getBoundingClientRect().left` 가 본문 왼쪽 끝이고, 거기서 최소 GAP(20px)
 *   만큼 떨어진 곳에 레일을 놓는다. 300px 이 안 들어가면 160px, 그것도 안 들어가면 그리지 않는다
 *   (lib/rail-ad.ts). 창 크기·본문 폭(ResizeObserver)·경로가 바뀔 때마다 다시 잰다.
 * - 모든 페이지에서 화면을 조금(240px) 내린 뒤에만 그린다. 첫 화면은 콘텐츠로 시작한다.
 * - 숨길 때는 아예 렌더링하지 않는다 (display:none 광고는 정책 위반 + 폭 0 오류).
 * - 애드센스 클라이언트 ID(NEXT_PUBLIC_ADSENSE_ID)가 없는 빌드에서는 광고 단위를 부르지 않는다.
 */
export default function LeftRailAd() {
  const pathname = usePathname() || "/";
  const suppressed = useAdsSuppressed();
  // 애드센스 클라이언트 ID 가 없으면 그리지 않는다 — 승인 전 화면에 빈 자리나 '광고' 라벨만 남지 않게
  const configured = Boolean(process.env.NEXT_PUBLIC_ADSENSE_ID);
  const allowed = isAllowed(pathname, "side") && !suppressed && configured;
  const [rail, setRail] = useState<RailPlacement | null>(null);
  /** 화면을 조금 내렸는지 — 모든 페이지 공통 */
  const [revealed, setRevealed] = useState(false);

  // 1) 자리 — 본문 왼쪽 끝을 실제로 잰다
  useEffect(() => {
    setRail(null); // 경로가 바뀌면 이전 화면 좌표를 그대로 쓰지 않는다
    if (!allowed) return;
    let frame = 0;
    let timer = 0;
    const measure = () => {
      frame = 0;
      const main = document.querySelector("main");
      if (!main) {
        setRail(null);
        return;
      }
      const nodes = main.querySelectorAll("*");
      const rects: { left: number; width: number }[] = [];
      for (let i = 0; i < nodes.length && i < MEASURE_LIMIT; i += 1) {
        const r = nodes[i].getBoundingClientRect();
        rects.push({ left: r.left, width: r.width });
      }
      // clientWidth 는 스크롤바 폭을 뺀 값 — 전체 폭 띠를 판별하는 기준으로 window.innerWidth 를 쓰면
      // 스크롤바가 있는 화면에서 띠가 "본문 칸"으로 잘못 잡힌다(왼쪽 끝 0 → 레일이 늘 사라짐)
      const viewportWidth = document.documentElement.clientWidth || window.innerWidth;
      const actualLeft = leftmostContentLeft(rects, viewportWidth);
      setRail(actualLeft === null ? null : fitRail(actualLeft));
    };
    const schedule = () => {
      if (frame) return;
      frame = requestAnimationFrame(measure);
    };
    schedule();
    window.addEventListener("resize", schedule);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    const mainEl = document.querySelector("main");
    if (observer && mainEl) observer.observe(mainEl);
    // 글꼴·이미지·후기 수 갱신으로 폭이 늦게 바뀌는 경우 — 한 번 더 잰다
    timer = window.setTimeout(schedule, 600);
    return () => {
      window.removeEventListener("resize", schedule);
      if (observer) observer.disconnect();
      window.clearTimeout(timer);
      if (frame) cancelAnimationFrame(frame);
    };
  }, [allowed, pathname]);

  // 2) 노출 — 모든 페이지에서 조금 내린 뒤에만
  useEffect(() => {
    setRevealed(false);
    if (!allowed) return;
    const measure = () => setRevealed(window.scrollY > REVEAL_SCROLL_Y);
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    return () => window.removeEventListener("scroll", measure);
  }, [allowed, pathname]);

  if (!allowed || !rail || !revealed) return null;
  return (
    <div className="left-rail-ad" style={{ left: rail.left, width: rail.width }} aria-label="광고">
      <span className="left-rail-label">광고</span>
      {/* 경로가 바뀌면 새로 요청. 반응형 — 레일 폭 안에서 애드센스가 채울 수 있는 크기를 고른다 */}
      <AdSlot key={pathname} slot="sidebar-sticky" />
    </div>
  );
}
