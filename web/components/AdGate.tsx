"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import AdSlot from "./AdSlot";
import { footerSlotFor, isAllowed, type AdSurface } from "@/lib/ad-policy";
import { useAdsSuppressed } from "@/lib/ad-suppress";

type SlotName = React.ComponentProps<typeof AdSlot>["slot"];

/**
 * 경로 정책을 통과할 때만 광고를 그린다.
 * 레이아웃처럼 전역에 놓이는 광고가 개별 페이지 사정을 모른 채 뜨는 것을 막기 위한 게이트.
 *
 * 서버 HTML 에는 <ins class="adsbygoogle"> 를 넣지 않고 같은 높이의 자리만 둔다.
 * 0건 목록·404 처럼 페이지가 <NoAds /> 로 광고를 거두는 경우, 예전엔 서버 응답에 광고 코드가 남았다가
 * 브라우저에서 지워졌다 — 이제 광고 코드는 브라우저에서 억제 여부를 확인한 뒤에만 붙는다.
 * 자리 높이는 .ad-banner-wrap 이 잡아 두므로(휴대폰 250px) 붙을 때 밀리지 않는다.
 */
export default function AdGate({
  surface,
  slot,
  className,
  byPath,
}: {
  surface: AdSurface;
  slot: SlotName;
  className?: string;
  /** "footer": 경로에 따라 단위를 고른다 (계산기 푸터 분리) */
  byPath?: "footer";
}) {
  const pathname = usePathname() || "/";
  const suppressed = useAdsSuppressed();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (suppressed || !isAllowed(pathname, surface)) return null;
  const chosen: SlotName = byPath === "footer" ? footerSlotFor(pathname) : slot;
  if (!mounted) return <div className={`ad-slot ${className || ""}`} aria-hidden="true" />;
  return <AdSlot slot={chosen} className={className} />;
}
