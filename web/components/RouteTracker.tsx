"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** 직전에 본 사이트 안 경로를 sessionStorage 에 남긴다 — "뒤로" 버튼이 사이트 밖·로그인 화면으로 가지 않게 판단용 */
export const PREV_PATH_KEY = "gyowon.nav.prev";
const CUR_PATH_KEY = "gyowon.nav.cur";

export default function RouteTracker() {
  const pathname = usePathname();
  useEffect(() => {
    try {
      const cur = sessionStorage.getItem(CUR_PATH_KEY);
      if (cur && cur !== pathname) sessionStorage.setItem(PREV_PATH_KEY, cur);
      sessionStorage.setItem(CUR_PATH_KEY, pathname);
    } catch { /* 저장소를 못 쓰면 뒤로 버튼은 홈으로 */ }
  }, [pathname]);
  return null;
}

/** 직전 경로가 사이트 안의 일반 화면이면 그 경로, 아니면 null */
export function prevInAppPath(): string | null {
  try {
    const prev = sessionStorage.getItem(PREV_PATH_KEY);
    return prev && !prev.startsWith("/auth") ? prev : null;
  } catch {
    return null;
  }
}
