/**
 * 메인 — 서버에서 첫 목록(12건)과 통계를 미리 조회해 HTML 에 카드를 담아 보낸다.
 * 검색엔진·AI 크롤러가 자바스크립트 없이도 공공임대 공고 목록을 읽을 수 있게 하기 위함.
 * 필터·검색·페이지 이동은 HomeClient 가 브라우저에서 처리한다(?cat=·?q= 는 클라이언트가 읽는다).
 */
import type { Metadata } from "next";
import HomeClient, { type HomeInitial } from "./HomeClient";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { listPrograms, listLatestAndClosing } from "@/lib/db";
import { getProgramStats } from "@/lib/stats";
import { homeFilterKey, HOME_PAGE_SIZE } from "@/lib/home-filter";

/**
 * 배포 때 만든 HTML 을 그대로 보낸다 (ISR 시간 갱신 없음).
 *
 * 2026-11-25 이전에는 `force-dynamic` 이라 방문자마다 서버가 이 화면 전체(카드 12개 + 통계 + 주소
 * 조건)를 다시 그렸다. 그 렌더가 Workers 무료 플랜 CPU 10ms 를 넘겨 `/` 가 503(error code: 1102)로
 * 끊겼다. 그 뒤 5분 ISR 을 거쳐, 2026-12-03 에 시간 갱신까지 껐다 — 캐시가 지난 뒤의 재생성이
 * 요청 밖에서 끝나지 못해 간헐 500 이 났기 때문이다(경위·되돌리는 법: docs/isr-cache.md).
 * 조건별 목록은 HomeClient 가 /api/programs 로 받아 덮는다.
 */
export const revalidate = false;

export const metadata: Metadata = {
  // 홈은 레이아웃 기본 제목·설명을 그대로 쓴다 — canonical·공유 미리보기 주소만 이 화면 것으로 못박는다
  alternates: { canonical: "/" },
  openGraph: { url: SITE_URL, siteName: SITE_NAME, locale: "ko_KR" },
};

/** 조건 없는 첫 목록 — 주소 조건은 브라우저가 붙은 뒤 HomeClient 가 읽어 다시 불러온다 */
async function loadInitial(): Promise<HomeInitial | undefined> {
  const [list, stats, week] = await Promise.all([
    listPrograms({
      includeCommon: true,
      cat: null,
      q: "",
      region: null,
      sort: "deadline",
      pageSize: HOME_PAGE_SIZE,
      offset: "0",
    }).catch((err) => {
      console.error("[home] 첫 목록 조회 실패", err);
      return null;
    }),
    getProgramStats().catch(() => null),
    listLatestAndClosing(7).then((w) => ({ fresh: w.freshTotal, closing: w.closingTotal })).catch(() => null),
  ]);
  if (!list) return undefined; // 실패하면 브라우저가 다시 시도한다

  return {
    key: homeFilterKey({ category: "전체", query: "", sort: "deadline", region: "", offset: "0" }),
    records: list.records,
    next: list.offset,
    stats,
    week,
  };
}

export default async function HomePage() {
  const initial = await loadInitial();
  return <HomeClient initial={initial} />;
}
