"use client";

import Script from "next/script";
import { usePathname } from "next/navigation";
import { loadsAdSense } from "@/lib/ad-policy";

/** 애드센스 스크립트 — 광고 지면이 있는 경로에서만 싣는다 (lib/ad-policy.ts loadsAdSense) */
export default function AdSenseScript({ clientId }: { clientId?: string }) {
  const pathname = usePathname() || "/";
  if (!clientId || !loadsAdSense(pathname)) return null;
  return (
    <Script
      async
      src={`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${clientId}`}
      crossOrigin="anonymous"
      strategy="afterInteractive"
    />
  );
}
