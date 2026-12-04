"use client";

import { useEffect, useRef } from "react";
import { adsSuppressed } from "@/lib/ad-suppress";
import { track } from "@/lib/track";

/**
 * 지면별 슬롯 — 애드센스 단위와 1:1 (2026-11-06 생성, 전부 반응형 디스플레이).
 * 지면마다 단위가 달라 '광고 단위별' 보고서만으로 어느 자리가 벌고 어느 자리가 안 채워지는지 보인다.
 * 옛 단위 gov-post-mid(8093012621)·gov-grid(5304999507)는 더 쓰지 않는다 (대시보드에서 보관 처리해도 됨).
 * 상세는 2026-11-10 부터 본문 위·본문 중간·글 끝 3개만 — 휴대폰에서 광고 5개가 글 높이의 1/4 을 차지했다.
 * 글 끝은 멀티플렉스(7806392613)였는데 휴대폰에서 1,428~1,714px 까지 늘어나고 줄·칸 수 설정(data-matched-content-*)도
 * 먹지 않아, 해설 아래 자리에 쓰던 디스플레이 단위(1000105833)로 바꿨다. 7806392613·9458226537 은 더 쓰지 않는다.
 */
export type AdSlotName =
  | "post-top"        // 상세 '한눈에 보기' 아래 (gov-post-top, 2026-11-08 생성)
  | "post-bottom"     // 상세 글 맨 끝, 우리 글 추천 다음 (반응형 디스플레이)
  | "calc-footer"     // 계산기 하단 — 2026-12-04 부터 쓰지 않는다 (푸터 배너 광고 제거)
  | "post-mid"        // 상세 본문 중간
  | "calc-mid"        // 계산기 결과 ↔ 해설 사이
  | "calc-guide"      // 계산기 해설 중간 (사례 ↔ 달라진 점)
  | "list-feed"       // 홈·분야·지역·latest 목록 안
  | "glossary-mid"    // 용어 사전 중간
  | "footer-banner" // 2026-12-04 부터 쓰지 않는다 (푸터 배너 광고 제거)
  | "sidebar-sticky";

interface AdSlotProps {
  slot: AdSlotName;
  className?: string;
  /** 고정 크기 광고(예: 왼쪽 사이드바 160×600). 없으면 반응형 */
  size?: { width: number; height: number };
}

// ID 가 비어 있으면 그 자리는 아무것도 그리지 않는다 (가짜 ID 로 요청을 보내 unfilled 를 만들지 않기 위해).
const SLOT_IDS: Record<AdSlotName, string> = {
  "post-top":       "1719175963",
  "post-bottom":    "1000105833",
  "calc-footer":    "1779865302",
  "post-mid":       "2313187506",
  "calc-mid":       "8280876238",
  "calc-guide":     "6342922699",
  "list-feed":      "8440658335",
  "glossary-mid":   "5518981529",
  "footer-banner":  "5696015195",
  "sidebar-sticky": "2921678048",
};

// 전부 반응형 auto. (목록은 예전에 fluid 였는데 인피드 layout-key 가 없어 자주 unfilled 로 돌아왔다)

export default function AdSlot({ slot, className, size }: AdSlotProps) {
  const pushed = useRef(false);
  const insRef = useRef<HTMLModElement>(null);
  const adClientId = process.env.NEXT_PUBLIC_ADSENSE_ID;
  const slotId = SLOT_IDS[slot];

  // 애드센스가 data-ad-status 를 붙이면 지면별 채움률 이벤트를 보낸다 (클릭은 iframe 밖에서 볼 수 없다)
  useEffect(() => {
    const el = insRef.current;
    if (!el || !adClientId || !slotId) return;
    const report = () => {
      const status = el.getAttribute("data-ad-status");
      if (status === "filled" || status === "unfilled") {
        track("ad_status", { slot, status });
        return true;
      }
      return false;
    };
    if (report()) return;
    const mo = new MutationObserver(() => { if (report()) mo.disconnect(); });
    mo.observe(el, { attributes: true, attributeFilter: ["data-ad-status"] });
    return () => mo.disconnect();
  }, [adClientId, slot, slotId]);

  useEffect(() => {
    if (pushed.current || !adClientId || !slotId) return;
    // 한 프레임 미뤄서 요청한다 — 그 사이 페이지가 <NoAds /> 로 광고를 거두면
    // 이 슬롯은 사라지고(cleanup) 광고 요청도 나가지 않는다.
    const id = requestAnimationFrame(() => {
      if (pushed.current || adsSuppressed()) return;
      pushed.current = true;
      try {
        const w = window as unknown as { adsbygoogle?: unknown[] };
        (w.adsbygoogle = w.adsbygoogle || []).push({});
      } catch {
        // AdSense 미로드 환경에서는 무시
      }
    });
    return () => cancelAnimationFrame(id);
  }, [adClientId, slotId]);

  if (!adClientId || !slotId) return null;

  // 예전에는 "display:block;width:100%" 문자열을 display 값 하나로 넘겨
  // <ins> 가 inline(폭 0)으로 렌더링 → 광고가 채워지지 않았다. 스타일 객체로 명시한다.
  const style: React.CSSProperties = size
    ? { display: "inline-block", width: size.width, height: size.height }
    : { display: "block", width: "100%" };

  return (
    <div className={`ad-slot overflow-hidden ${className || ""}`}>
      <ins
        ref={insRef}
        className="adsbygoogle"
        style={style}
        data-ad-client={adClientId}
        data-ad-slot={slotId}
        {...(size
          ? {}
          : { "data-ad-format": "auto", "data-full-width-responsive": "true" })}
      />
    </div>
  );
}
