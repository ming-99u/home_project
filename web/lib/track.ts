"use client";

/**
 * GA4 이벤트 — 페이지 유형별 세션 깊이·수익 분석에 쓰는 소수의 이벤트만.
 * NEXT_PUBLIC_GA_ID 가 없으면 아무것도 하지 않는다. 이벤트 이름·매개변수는 docs/measurement.md 와 같이 관리한다.
 *
 *  calc_submit     {calc}                 계산기에서 결과를 본 횟수 (시트의 계산기 KPI)
 *  official_click  {page_type, slug}      공식 신청 링크 클릭 (상세에서 나가는 지점)
 *  bookmark        {action: add|remove}
 *  alert_cta_click {topic}                알림 가입 안내 클릭
 *  ad_status       {slot, status}         광고 채움 여부 (filled|unfilled) — 지면별 채움률
 */
import { pageType } from "./page-type";

type Params = Record<string, string | number | boolean | undefined>;

export function track(name: string, params: Params = {}): void {
  if (typeof window === "undefined") return;
  const w = window as Window & { gtag?: (...args: unknown[]) => void };
  if (!w.gtag) return;
  try {
    w.gtag("event", name, { page_type: pageType(window.location.pathname), ...params });
  } catch {
    /* 측정 실패는 화면에 영향 주지 않는다 */
  }
}
