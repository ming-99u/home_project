import { Fragment } from "react";
import { Metadata } from "next";
import { notFound } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import ProgramCard from "@/components/ProgramCard";
import AdGate from "@/components/AdGate";
import { LIST_AD_AFTER } from "@/lib/ad-policy";
import NoAds from "@/components/NoAds";
import { isThinListing } from "@/lib/ad-policy";
import RegionCategoryTabs from "@/components/RegionCategoryTabs";
import { listProgramsByRegion, countProgramsByCategoryInRegion } from "@/lib/db";
import { regionLabel, SIDO_LIST } from "@/lib/regions";
import { hubDescription, hubTitle } from "@/lib/seo";
import { CATEGORIES } from "@/lib/constants";
import { SITE_URL } from "@/lib/site";

// ?cat= 을 읽어서 요청마다 그리지만, DB 조회는 배포 전까지 캐시(publicDb)를 쓴다.
// 시간 갱신(ISR)은 끈다 — 이 화면은 요청마다 SSR 이라 화면 캐시 주기가 의미 없다(docs/isr-cache.md).
export const revalidate = false;


export async function generateMetadata({
  params,
}: {
  params: Promise<{ sido: string }>;
}): Promise<Metadata> {
  const { sido: sidoParam } = await params;
  const sido = decodeURIComponent(sidoParam);
  if (!SIDO_LIST.includes(sido)) return { title: "페이지를 찾을 수 없어요" };
  const siteUrl = SITE_URL;
  // ?cat= 과 무관하게 시도 전체로 판정·설명 (쿼리별로 noindex·설명이 바뀌지 않게). 5건 미만이면 얇은 페이지라 색인에서 뺀다
  const [count, byCategory] = await Promise.all([
    listProgramsByRegion(sido, null, 500).then((r) => r.length).catch(() => null),
    countProgramsByCategoryInRegion(sido).catch(() => ({} as Record<string, number>)),
  ]);
  const thin = count !== null && isThinListing(count);
  const title = hubTitle(sido, count);
  const description = hubDescription({
    name: sido,
    count,
    byCategory,
  });
  return {
    ...(thin ? { robots: { index: false, follow: true } } : {}),
    title,
    description,
    keywords: [`${regionLabel(sido)} 공공임대`, `${sido} 행복주택`, `${sido} 국민임대`, `${sido} 영구임대`, `${sido} LH ${sido} 공고`],
    openGraph: {
      title,
      description,
      url: `${siteUrl}/region/${sido}`,
      siteName: "공공임대모아",
      images: [{ url: `${siteUrl}/og-default.png`, width: 1200, height: 630 }],
    },
    alternates: { canonical: `${siteUrl}/region/${sido}` },
  };
}

export default async function RegionPage({
  params,
  searchParams,
}: {
  params: Promise<{ sido: string }>;
  searchParams: Promise<{ cat?: string }>;
}) {
  const [{ sido: sidoParam }, sp] = await Promise.all([params, searchParams]);
  const sido = decodeURIComponent(sidoParam);
  if (!SIDO_LIST.includes(sido)) notFound();

  const activeCat = sp.cat && (CATEGORIES as readonly string[]).includes(sp.cat)
    ? sp.cat
    : "전체";

  const programs = await listProgramsByRegion(
    sido,
    activeCat === "전체" ? null : activeCat,
    50
  );

  // 카테고리별 건수
  const counts = await countProgramsByCategoryInRegion(sido);

  const otherRegions = SIDO_LIST.filter((s) => s !== sido);

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      {/* 보이는 목록이 얇으면 광고를 거둔다 (lib/ad-policy.ts) */}
      {isThinListing(programs.length) && <NoAds />}
      <div className="max-w-5xl mx-auto px-4 py-8">
        {/* 헤더 */}
        <div className="mb-6">
          <div className="flex items-center gap-2 mb-2">
            <Link href="/" className="text-sm text-[var(--text-subtle)] hover:text-[var(--text)] transition-colors">
              ← 전체 자료
            </Link>
          </div>
          <Heading level={1}>
            {regionLabel(sido)} 공공임대 공고
          </Heading>
          <Text as="p" display="block" color="secondary" className="mt-1">
            이 지역 공공임대 공고를 보증금·자격과 함께 한눈에 확인하세요
          </Text>
        </div>

        {/* 카테고리 탭 */}
        <div className="mb-6">
          <RegionCategoryTabs activeCat={activeCat} counts={counts} />
        </div>

        {/* 결과 수 */}
        <Text as="p" display="block" color="secondary" className="mb-4">
          {activeCat === "전체" ? `${sido} 전체` : `${sido} · ${activeCat}`} {programs.length}건
        </Text>

        {/* 카드 그리드 */}
        {programs.length === 0 ? (
          <EmptyState
            headingLevel={2}
            title="아직 이 조건에 맞는 자료가 없어요."
            actions={<Button href={`/region/${encodeURIComponent(sido)}`} label="전체 보기" />}
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {programs.map((rec, i) => (
              <Fragment key={rec.id}>
                <ProgramCard data={rec as Parameters<typeof ProgramCard>[0]["data"]} />
                {/* 모바일: 4번째마다, 데스크탑: 9번째마다 광고 */}
                {LIST_AD_AFTER.has(i) && (
                  <div className="col-span-full">
                    <AdGate surface="grid" slot="list-feed" className="ad-banner-wrap ad-infeed" />
                  </div>
                )}
              </Fragment>
            ))}
          </div>
        )}

        {/* 다른 지역 링크 */}
        <div className="mt-12 pt-8 border-t border-[var(--border)]">
          <Heading level={2} className="mb-3">다른 지역 공고 보기</Heading>
          <div className="flex flex-wrap gap-2">
            {otherRegions.map((region) => (
              <Button key={region} href={`/region/${encodeURIComponent(region)}`} label={regionLabel(region)} className="shrink-0" />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
