"use client";

/**
 * 페이지가 "이 화면엔 광고를 띄우지 마" 라고 알리는 작은 저장소.
 *
 * 왼쪽 사이드바·푸터 광고는 레이아웃에 있어서 페이지 내용(건수 0, 404 등)을 모른다.
 * 페이지가 <NoAds /> 를 그리면 그동안 모든 AdGate·LeftRailAd 가 광고를 거둔다.
 * 언제 끄는지는 lib/ad-policy.ts 가 정하고, 이 파일은 신호만 전달한다.
 */
import { useSyncExternalStore } from "react";

let holders = 0;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

export function suppressAds(): () => void {
  holders += 1;
  emit();
  return () => {
    holders = Math.max(0, holders - 1);
    emit();
  };
}

export function adsSuppressed(): boolean {
  return holders > 0;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

/** 지금 광고를 거둬야 하는지 — 서버에서는 항상 false */
export function useAdsSuppressed(): boolean {
  return useSyncExternalStore(subscribe, adsSuppressed, () => false);
}
