import type { Metadata } from "next";
import "./globals.css";
import AstryxProviders from "@/components/AstryxProviders";
import { Link as AxLink } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { Heading } from "@astryxdesign/core/Heading";
import { SessionProvider } from "next-auth/react";
import BookmarkProvider from "@/components/BookmarkProvider";
import RouteTracker from "@/components/RouteTracker";
import NavBar from "@/components/NavBar";
import LeftRailAd from "@/components/LeftRailAd";
import SiteFloatingNav from "@/components/SiteFloatingNav";
import NotOfficialNotice from "@/components/NotOfficialNotice";
import MoaSeries from "@/components/MoaSeries";
import Analytics from "@/components/Analytics";
import AdSenseScript from "@/components/AdSenseScript";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, CATEGORY_PAGES, TRUST_PAGES } from "@/lib/site";
import { footerRegionLinks } from "@/lib/regions";
import { yearHub, yearHubHref } from "@/lib/year-hub";
import { getProgramStats } from "@/lib/stats";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "공공임대모아 — 공공임대주택 모집공고 한곳에",
    template: "%s | 공공임대모아",
  },
  description: SITE_DESCRIPTION,
  keywords: ["공공임대", "행복주택", "국민임대", "영구임대", "매입임대", "전세임대", "장기전세", "LH 공고", "SH 공고", "GH 공고"],
  applicationName: SITE_NAME,
  // canonical 은 여기 두지 않는다 — 레이아웃 값은 자기 canonical 이 없는 모든 하위 페이지(404 포함)로 내려가
  // 그 페이지들이 "홈을 가리키는 대체 페이지"로 색인에서 빠졌다(2026-12-12 서치콘솔). 홈은 app/page.tsx 가 정한다.
  alternates: { types: { "application/rss+xml": [{ url: "/rss.xml", title: "공공임대모아 새 소식" }] } },
  openGraph: {
    type: "website",
    locale: "ko_KR",
    siteName: SITE_NAME,
    url: SITE_URL,
    images: [{ url: "/og-default.png", width: 1200, height: 630, alt: "공공임대모아" }],
  },
  twitter: { card: "summary_large_image" },
  icons: { icon: [{ url: "/icon.svg", type: "image/svg+xml" }, { url: "/favicon.ico", sizes: "32x32 16x16" }], shortcut: "/favicon.ico", apple: "/apple-icon.png" },
  // 검색엔진 소유 확인 — 값은 배포 환경변수 (네이버 서치어드바이저 / 구글 서치콘솔). DNS 로 인증했다면 비워 둬도 된다
  verification: {
    ...(process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION && { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }),
    // 네이버 값은 공개돼도 무해한 소유확인 토큰이라 기본값을 박아 둔다(배포 환경변수가 있으면 그 값이 우선)
    other: { "naver-site-verification": process.env.NEXT_PUBLIC_NAVER_SITE_VERIFICATION || "4ff85e2ffb31a3a228d0dbe6adaad326f986743e" },
  },
};

/** 사이트 전체 구조화 데이터 — 검색·AI 검색이 사이트 정체를 파악하도록 */
const SITE_JSON_LD = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}#org`,
      name: SITE_NAME,
      url: SITE_URL,
      logo: `${SITE_URL}/apple-icon.png`,
      description: SITE_DESCRIPTION,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}#website`,
      name: SITE_NAME,
      url: SITE_URL,
      inLanguage: "ko-KR",
      publisher: { "@id": `${SITE_URL}#org` },
      potentialAction: {
        "@type": "SearchAction",
        target: `${SITE_URL}/?q={search_term_string}`,
        "query-input": "required name=search_term_string",
      },
    },
  ],
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const adsenseId = process.env.NEXT_PUBLIC_ADSENSE_ID;
  // 바닥글 지역 링크 — 글이 있는 시도만 (글 많은 순, 최대 8곳). "전국"은 지역 페이지가 없어 뺀다 (lib/regions.ts footerRegionLinks)
  const stats = await getProgramStats().catch(() => null);
  const footerRegions = footerRegionLinks(stats?.byRegion, 8);
  // GA 는 운영 배포에서만 — 미리보기·로컬 방문이 통계에 섞이지 않게 (로컬 확인: web/.env.local 에 GA_DEBUG=1)
  // Vercel: 운영 배포만. Cloudflare: VERCEL_ENV 가 없고, GA ID 는 운영 빌드에만 넣는다(make env-cf PROD=1). next dev 는 끔
  const vercelEnv = process.env.VERCEL_ENV;
  const gaOn = vercelEnv ? vercelEnv === "production" : process.env.NODE_ENV === "production";
  const gaId = gaOn || process.env.GA_DEBUG === "1" ? process.env.NEXT_PUBLIC_GA_ID : undefined;

  return (
    <html lang="ko" suppressHydrationWarning>
      <head suppressHydrationWarning>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(SITE_JSON_LD) }} />
        {/* Pretendard — 가변 글꼴(동적 서브셋). CSS @import 대신 link 로 싣는다 */}
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
      </head>
      <body className="bg-[var(--bg)] text-[var(--text)] antialiased" suppressHydrationWarning>
        {/* 로그인 정보는 페이지가 열린 뒤 브라우저가 받는다 — 서버에서 auth() 를 부르면 모든 페이지가 캐시 불가가 된다 */}
        <AstryxProviders>
        <SessionProvider>
          {/* Google AdSense — 광고 지면이 있는 경로에서만 (로그인·가입·/me·/mypage·소개·404 는 싣지 않는다) */}
          <AdSenseScript clientId={adsenseId} />
          <RouteTracker />
          {/* 페이지 유형별 측정 (GA4 ID 가 있을 때만) */}
          {gaId && <Analytics gaId={gaId} />}
        <BookmarkProvider>
          {/* 내비게이션 */}
          <NavBar />

          {/* 광고가 나오는 화면은 본문 위에 '공식 정부 사이트 아님' 고지 */}
          <NotOfficialNotice />

          {/* 왼쪽 고정 사이드바 광고 (데스크탑, 본문과 겹치지 않을 때만) */}
          <LeftRailAd />

          {/* 오른쪽 아래 이동 버튼 (맨 위·맨 밑) — 상세는 페이지가 직접 그린다 */}
          <SiteFloatingNav />

          {/* 본문 */}
          {/* 화면마다 따로 두지 않는다 — 여기 하나가 모든 화면의 main 이다 */}
          <main id="main-content">{children}</main>

          {/* 푸터 */}
          {/* 푸터 배너 광고는 2026-12-04 에 걷었다 — 스크롤을 다 내려야 보이는 자리라 채움률이 낮았다.
              광고 자리는 왼쪽 레일·본문 중간·목록 인피드가 맡는다(lib/ad-policy.ts) */}
          <footer className="site-footer border-t border-[var(--border)] bg-[var(--bg)] mt-16">
            {/* 푸터 링크 그리드 */}
            <div className="max-w-[1120px] mx-auto px-4 py-10">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-8 mb-10">

                {/* 브랜드 */}
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <Text weight="bold">공공임대모아</Text>
                  </div>
                  <Text as="p" display="block" size="sm" color="secondary">
                    LH·SH·GH 공공임대주택 모집공고를 한눈에 확인하세요.
                  </Text>
                  <Text as="p" display="block" size="sm" color="secondary">
                    © {new Date().getFullYear()} 공공임대모아 · 공사 공식 사이트가 아닙니다
                  </Text>
                </div>

                {/* 카테고리 링크 */}
                <div>
                  <Heading level={3} className="eyebrow mb-3.5">카테고리</Heading>
                  <ul className="space-y-2">
                    <li>
                      <AxLink href="/open" size="sm" color="secondary" weight="semibold">지금 신청 가능한 공고</AxLink>
                    </li>
                    <li>
                      <AxLink href="/latest" size="sm" color="secondary" weight="semibold">새로 올라온 공고</AxLink>
                    </li>
                    <li>
                      <AxLink href="/calculator" size="sm" color="secondary" weight="semibold">보증금·월세 계산기</AxLink>
                    </li>
                    <li>
                      <AxLink href="/community" size="sm" color="secondary" weight="semibold">청약 팁·경험 &amp; 건의</AxLink>
                    </li>
                    {/* 11~2월에만 — 내년 대비 허브 (lib/year-hub.ts) */}
                    {yearHub().active ? (
                      <li>
                        <AxLink href={yearHubHref(yearHub().year)} size="sm" color="secondary" weight="semibold">
                          {yearHub().year}년 청약 준비
                        </AxLink>
                      </li>
                    ) : null}
                    {CATEGORY_PAGES.map((c) => (
                      <li key={c.slug}>
                        <AxLink href={`/category/${c.slug}`} size="sm" color="secondary">{c.label}</AxLink>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* 지역 링크 */}
                <div>
                  <Heading level={3} className="eyebrow mb-3.5">지역별</Heading>
                  <ul className="grid grid-cols-2 gap-x-4 gap-y-2">
                    {footerRegions.map((item) => (
                      <li key={item.key}>
                        <AxLink href={`/region/${encodeURIComponent(item.key)}`} size="sm" color="secondary">{item.name}</AxLink>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="border-t border-[var(--border)] pt-6 text-center">
                {/* 신뢰 페이지 — 모든 페이지 푸터에 노출 */}
                <nav aria-label="사이트 정보" className="mb-3">
                  <ul className="flex flex-wrap justify-center gap-x-4 gap-y-2">
                    {TRUST_PAGES.map((p) => (
                      <li key={p.href}>
                        <AxLink href={p.href} size="sm" color="secondary" weight={p.href === "/privacy" ? "semibold" : "normal"}>{p.label}</AxLink>
                      </li>
                    ))}
                  </ul>
                </nav>
                <Text as="p" display="block" size="sm" color="secondary">
                  본 사이트는 각 공사가 공개한 공고를 정리한 곳이며 공사 공식 사이트가 아닙니다
                </Text>

                {/* 모아 시리즈 — 네 사이트를 서로 잇는다 (2026-12-04) */}
                <div className="mx-auto max-w-[1120px] text-left">
                  <MoaSeries current="home" />
                </div>
              </div>
            </div>
          </footer>
        </BookmarkProvider>
        </SessionProvider>
        </AstryxProviders>
      </body>
    </html>
  );
}
