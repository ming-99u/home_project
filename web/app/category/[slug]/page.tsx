/**
 * 분야별 고정 주소 페이지 — /category/welfare 등 6개
 * 검색엔진·AI 가 "행복주택 신청자격", "국민임대 보증금" 같은 검색어로 찾을 수 있는 목록 페이지.
 */
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { Fragment } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import ProgramCard from "@/components/ProgramCard";
import CategoryIcon from "@/components/CategoryIcon";
import AdGate from "@/components/AdGate";
import { LIST_AD_AFTER } from "@/lib/ad-policy";
import NoAds from "@/components/NoAds";
import { isThinListing } from "@/lib/ad-policy";
import { hubDescription, hubTitle } from "@/lib/seo";
import { listProgramsByCategory } from "@/lib/db";
import { CATEGORY_PAGES, categoryPageBySlug, SIDO_LIST, SITE_NAME, SITE_URL } from "@/lib/site";
import { regionLabel } from "@/lib/regions";
import { normalizeSido } from "@/lib/regions";

// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음. 목록 갱신은 재배포(매일 수집 뒤)에서.
// 경위·되돌리는 법: docs/isr-cache.md
export const revalidate = false;

// 6개 분야는 빌드 때 미리 만든다 (없으면 Next 14 가 매 요청 새로 그리는 페이지로 취급)
export function generateStaticParams() {
  return CATEGORY_PAGES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const page = categoryPageBySlug(slug);
  if (!page) return { title: "페이지를 찾을 수 없어요" };
  const url = `${SITE_URL}/category/${page.slug}`;
  // 사업이 MIN_LISTING_ITEMS 건 미만인 분야는 얇은 페이지라 검색 색인에서 뺀다 (채워지면 자동으로 다시 색인)
  // 조회 실패 때는 색인을 그대로 둔다. 본문과 같은 조회라 캐시를 같이 쓴다.
  const count = await listProgramsByCategory(page.category, 100).then((r) => r.length).catch(() => null);
  const thin = count !== null && isThinListing(count);
  const title = hubTitle(page.label, count);
  const description = hubDescription({ name: `${page.label} 분야`, count, intro: page.intro });
  return {
    ...(thin ? { robots: { index: false, follow: true } } : {}),
    title,
    description,
    keywords: page.keywords,
    openGraph: {
      title,
      description,
      url,
      siteName: SITE_NAME,
      images: [{ url: `${SITE_URL}/og-default.png`, width: 1200, height: 630 }],
    },
    alternates: { canonical: url },
  };
}

export default async function CategoryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = categoryPageBySlug(slug);
  if (!page) notFound();

  const programs = await listProgramsByCategory(page.category, 100);
  const url = `${SITE_URL}/category/${page.slug}`;

  // 이 분야 사업이 있는 지역 (전국 공통은 따로 센다)
  const regionCount: Record<string, number> = {};
  let nationwide = 0;
  for (const p of programs) {
    const sido = p.fields.시도 ? normalizeSido(p.fields.시도) : null;
    if (sido && SIDO_LIST.includes(sido)) regionCount[sido] = (regionCount[sido] ?? 0) + 1;
    else nationwide += 1;
  }

  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: `${page.label} 공공임대 공고 모음`,
      description: page.intro,
      url,
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: programs.length,
        itemListElement: programs
          .filter((p) => p.fields.슬러그)
          .slice(0, 50)
          .map((p, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: p.fields.사업명,
            url: `${SITE_URL}/post/${encodeURIComponent(p.fields.슬러그!)}`,
          })),
      },
    },
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "홈", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: page.label, item: url },
      ],
    },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      {/* 건수가 적은 분야는 광고를 거둔다 (lib/ad-policy.ts) */}
      {isThinListing(programs.length) && <NoAds />}

      <div className="mb-4">
        <Breadcrumbs label="경로" separator="›" variant="supporting">
        <BreadcrumbItem href="/">홈</BreadcrumbItem>
<BreadcrumbItem isCurrent>{page.label}</BreadcrumbItem>
      </Breadcrumbs>
      </div>

      <header className="mb-6">
        <Heading level={1} className="flex items-center gap-2">
          <CategoryIcon name={page.category} className="h-6 w-6" />
          {page.label} 공공임대 공고
        </Heading>
        <Text as="p" display="block" color="secondary" className="mt-2 max-w-2xl text-[15px] leading-[1.75]">{page.intro}</Text>
        <Text as="p" display="block" color="secondary" className="mt-3">
          지금 볼 수 있는 {page.label} 공고는 <strong className="text-[var(--text)]">{programs.length}건</strong>이에요
          {nationwide > 0 && <> (전국 공통 {nationwide}건 포함)</>}.
        </Text>
      </header>

      {/* 다른 분야 */}
      <nav aria-label="다른 분야" className="mb-6 flex flex-wrap gap-2">
        {CATEGORY_PAGES.map((c) => (
          <Button
            key={c.slug}
            href={`/category/${c.slug}`}
            aria-current={c.slug === page.slug ? "page" : undefined}
            variant={c.slug === page.slug ? "primary" : "secondary"}
            label={c.label}
            className="min-h-[44px] shrink-0"
          />
        ))}
      </nav>

      {programs.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title={`아직 모아둔 ${page.label} 자료가 없어요. 곧 채워 넣을게요.`}
          actions={<Button href="/" label="전체 자료 보기" />}
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {programs.map((rec, i) => (
            <Fragment key={rec.id}>
              <ProgramCard data={rec} />
              {LIST_AD_AFTER.has(i) && i + 1 < programs.length && (
                <div className="col-span-full">
                  <AdGate surface="grid" slot="list-feed" className="ad-banner-wrap ad-infeed" />
                </div>
              )}
            </Fragment>
          ))}
        </div>
      )}

      {/* 지역별로 보기 — 이 분야 글이 있는 시도만 (없는 곳은 빈 화면으로 보내게 된다) */}
      {SIDO_LIST.some((s) => regionCount[s]) && <section className="mt-12 border-t border-[var(--border)] pt-8">
        <Heading level={2} className="mb-3">지역별로 보기</Heading>
        <div className="flex flex-wrap gap-2">
          {SIDO_LIST.filter((s) => regionCount[s]).map((sido) => (
            <Button
              key={sido}
              href={`/region/${encodeURIComponent(sido)}?cat=${encodeURIComponent(page.category)}`}
              label={regionLabel(sido)}
              endContent={<Badge variant="info" label={regionCount[sido]} />}
              className="min-h-[44px] shrink-0"
            />
          ))}
        </div>
      </section>}
    </div>
  );
}
