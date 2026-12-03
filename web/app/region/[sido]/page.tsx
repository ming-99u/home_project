import { Metadata } from "next";
import { notFound } from "next/navigation";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import RegionProgramList from "@/components/RegionProgramList";
import { isThinListing } from "@/lib/ad-policy";
import { listProgramsByRegion, countProgramsByCategoryInRegion } from "@/lib/db";
import { regionLabel, SIDO_LIST } from "@/lib/regions";
import { hubDescription, hubTitle } from "@/lib/seo";
import { SITE_URL } from "@/lib/site";

// 배포 때 만든 HTML 을 그대로 보낸다(시간 갱신 없음, docs/isr-cache.md).
// 분야 탭의 `?cat=` 은 서버가 읽지 않는다 — 그 목록만 브라우저가 고른다(components/RegionProgramList.tsx).
export const revalidate = false;

/**
 * 배포 때 지역 허브를 모두 그려 둔다 — 첫 방문 요청에서 렌더하지 않게(Workers CPU 절약).
 *
 * 빌드 때 DB 를 못 읽으면 미리 그리기를 건너뛴다 — 그러면 각 지역 허브는 첫 요청 때 그려진다(예전과 같다).
 * DB 가 잠깐 막혔다고 배포 자체가 실패하지 않게 하는 안전장치다(post/[slug] 의 generateStaticParams 와 같은 태도).
 */
export async function generateStaticParams() {
  const reachable = await listProgramsByRegion(SIDO_LIST[0], null, 1).then(() => true).catch(() => false);
  return reachable ? SIDO_LIST.map((sido) => ({ sido })) : [];
}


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

export default async function RegionPage({ params }: { params: Promise<{ sido: string }> }) {
  const { sido: sidoParam } = await params;
  const sido = decodeURIComponent(sidoParam);
  if (!SIDO_LIST.includes(sido)) notFound();

  // 분야와 무관한 그 지역 전체 — 걸러 내는 일은 브라우저가 `?cat=` 으로 한다
  const programs = await listProgramsByRegion(sido, null, 50);

  // 카테고리별 건수
  const counts = await countProgramsByCategoryInRegion(sido);

  const otherRegions = SIDO_LIST.filter((s) => s !== sido);

  return (
    <div className="min-h-screen bg-[var(--bg)]">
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

        {/* 분야 탭 · 결과 수 · 카드 그리드 — `?cat=` 으로 정해지는 부분은 브라우저가 고른다 */}
        <RegionProgramList
          sido={sido}
          programs={programs}
          counts={counts}
          emptyTitle="아직 이 조건에 맞는 자료가 없어요."
        />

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
