"use client";

import { Button } from "@astryxdesign/core/Button";
import { useEffect, useRef, useState } from "react";

/**
 * 화면 오른쪽 아래에 붙어 따라오는 이동 버튼 2개 — 맨 위 · 맨 밑.
 *
 * - 상세처럼 위아래로 긴 화면에서 쓴다. 사이트 공통으로 붙는 것은 SiteFloatingNav 가 맡는다.
 * - 두 버튼을 세로로 붙인 반투명 알약 하나로 그린다(globals.css .page-float-nav).
 *   뒤로 가기는 넣지 않는다 — 화면 위쪽의 '뒤로' 링크/브라우저 뒤로 가기로 충분하고,
 *   스크롤 이동 버튼과 섞이면 무엇을 누르는지 헷갈린다.
 * - 휴대폰 하단 메뉴(.mobile-nav)를 가리지 않도록 그 위로 띄운다. 메뉴 높이를 재서 자리를 잡는다.
 *   (2026-11-30 상세 하단 고정 신청 바를 없애, 겹칠 것이 하단 메뉴 하나만 남았다.)
 * - 넓은 화면에서는 본문 바깥 오른쪽 여백에 붙는다 (globals.css .page-float-nav).
 *   contentWidth 는 그 화면 본문의 최대 폭 — 같은 여백 계산을 쓰므로, 홈(70rem)처럼
 *   다른 화면(64rem)보다 본문이 넓으면 값을 함께 넓혀 줘야 버튼이 본문 위로 올라오지 않는다.
 * - 붙을 여백이 없는 폭에서는 아예 그리지 않는다 (2026-11-30). 예전에는 오른쪽 10px 로 밀려나
 *   카드 우단·계산기 결과 숫자·찜 아이콘을 덮었다 — 1024px 화면(본문 64rem)처럼 여백이 0인 폭,
 *   그리고 휴대폰이 그랬다. 휴대폰은 globals.css 가 CSS 로 먼저 감추고(깜빡임 없이),
 *   그보다 넓지만 여백이 모자란 폭은 여기서 잰다.
 *   여백 = (화면 폭 - 본문 폭) / 2 이고, 알약은 그 여백 안쪽에 12px 쯤 띄워 놓는다.
 */
const PILL_WIDTH = 44;
/** 알약이 본문과 겹치지 않고 들어갈 최소 오른쪽 여백 — 알약 폭 + 오른쪽 10px + 4px 틈 */
const MIN_GUTTER = PILL_WIDTH + 14;

export default function FloatingNav({ contentWidth = "64rem" }: { contentWidth?: string }) {
  // 하단에서 띄울 높이(px). 0 이면 CSS 기본값을 쓴다(넓은 화면).
  const [lift, setLift] = useState(0);
  /** 본문 바깥 여백에 들어갈 자리가 있는지 — null 이면 아직 재기 전(일단 그린다) */
  const [fits, setFits] = useState<boolean | null>(null);
  const queued = useRef(false);

  useEffect(() => {
    // 요소의 위쪽 끝이 화면 아래에서 몇 px 떨어져 있는지 — fixed 요소라 화면 기준 그대로 계산된다
    const occupied = (selector: string) => {
      const el = document.querySelector<HTMLElement>(selector);
      if (!el || getComputedStyle(el).display === "none") return 0;
      const rect = el.getBoundingClientRect();
      return rect.height > 0 ? window.innerHeight - rect.top : 0;
    };
    // 본문 폭(rem)을 지금 글자 크기 기준 px 로 — 사용자가 브라우저 기본 글자 크기를 키웠으면 함께 커진다
    const contentPx = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const value = parseFloat(contentWidth) || 64;
      return contentWidth.trim().endsWith("rem") ? value * rem : value;
    };
    const measure = () => {
      setLift(Math.max(0, Math.ceil(occupied(".mobile-nav"))));
      setFits((window.innerWidth - contentPx()) / 2 >= MIN_GUTTER);
    };
    const schedule = () => {
      if (queued.current) return;
      queued.current = true;
      requestAnimationFrame(() => {
        queued.current = false;
        measure();
      });
    };
    measure();
    // 화면 구성이 바뀌면(하단 메뉴가 생기거나 사라질 때 등) 다시 잰다 (속성 변화는 보지 않는다 — 레이아웃 읽기를 줄이려고)
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { childList: true, subtree: true });
    window.addEventListener("resize", schedule);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [contentWidth]);

  // 설 자리가 없는 폭 — 그리지 않는다 (휴대폰은 CSS 가 먼저 감춘다)
  if (fits === false) return null;

  const scrollTo = (top: number) =>
    window.scrollTo({
      top,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    });

  const style = {
    "--float-content-w": contentWidth,
    ...(lift ? { bottom: `${lift + 8}px` } : {}),
  } as React.CSSProperties;

  return (
    <div className="page-float-nav" style={style} role="group" aria-label="페이지 이동">
      <Button
        isIconOnly
        variant="ghost"
        label="맨 위로 가기"
        tooltip="맨 위로"
        onClick={() => scrollTo(0)}
        icon={
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V5M5 12l7-7 7 7" />
          </svg>
        }
      />
      <Button
        isIconOnly
        variant="ghost"
        label="맨 밑으로 가기"
        tooltip="맨 밑으로"
        onClick={() => scrollTo(document.documentElement.scrollHeight)}
        icon={
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 5v14M5 12l7 7 7-7" />
          </svg>
        }
      />
    </div>
  );
}
