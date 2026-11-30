"use client";

import { useLayoutEffect } from "react";
import { suppressAds } from "@/lib/ad-suppress";

/**
 * 이 컴포넌트가 화면에 있는 동안 페이지 전체(레이아웃 광고 포함) 광고를 끈다.
 * 언제 넣을지는 lib/ad-policy.ts 의 규칙(결과 없음·건수 부족·404)을 따른다.
 *
 * useLayoutEffect 로 켜서 광고 요청(AdSlot 의 다음 프레임 push)보다 먼저 반영된다.
 */
export default function NoAds() {
  useLayoutEffect(() => suppressAds(), []);
  return null;
}
