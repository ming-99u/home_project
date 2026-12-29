"use client";

/**
 * GA4 — NEXT_PUBLIC_GA_ID 가 있을 때만 켠다 (layout.tsx).
 * 화면 이동마다 page_view 를 직접 보내고 page_type(lib/page-type.ts)을 붙여
 * 페이지 유형별 세션당 페이지뷰·체류를 나눠 볼 수 있게 한다.
 * GA4 관리 > 맞춤 정의 에서 page_type 을 '이벤트' 범위 맞춤 측정기준으로 등록해야 보고서에 보인다.
 * 검색 필터(?q=, ?cat=)만 바뀌는 건 같은 페이지로 보고 따로 세지 않는다.
 */
import Script from "next/script";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { pageType } from "@/lib/page-type";

type W = Window & { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };

/** 같은 경로를 두 번 세지 않게 (개발 모드 StrictMode 는 effect 를 두 번 실행한다) */
let lastSent: string | null = null;
/** config(send_page_view:false) 는 gtag 유무와 상관없이 한 번만 — 자동 page_view 가 page_type 없이 나가는 것을 막는다 */
let configuredGaId: string | null = null;

export default function Analytics({ gaId }: { gaId: string }) {
  const pathname = usePathname() || "/";

  useEffect(() => {
    const w = window as W;
    if (!w.gtag) {
      // gtag.js 가 아직 안 받아졌어도 dataLayer 에 쌓아 두면 받아진 뒤 순서대로 보낸다 (공식 설치 코드와 같은 방식)
      w.dataLayer = w.dataLayer || [];
      w.gtag = function gtag() {
        // eslint-disable-next-line prefer-rest-params
        w.dataLayer!.push(arguments);
      };
      w.gtag("js", new Date());
    }
    if (configuredGaId !== gaId) {
      // 2026-12-29: gtag.js 가 먼저 window.gtag 를 만들면 아래 가드에 들어가지 않아 config 가 한 번도 안 나갔고,
      //   자동 page_view 가 page_type 없이(not set) 잡혔다 — 가드 밖에서 한 번 보낸다.
      configuredGaId = gaId;
      w.gtag("config", gaId, { send_page_view: false });
    }
    if (lastSent === pathname) return;
    lastSent = pathname;
    w.gtag("event", "page_view", {
      page_path: pathname,
      page_location: window.location.href,
      page_title: document.title,
      page_type: pageType(pathname),
    });
  }, [pathname, gaId]);

  return <Script src={`https://www.googletagmanager.com/gtag/js?id=${gaId}`} strategy="afterInteractive" />;
}
