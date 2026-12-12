import { NextResponse } from "next/server";
import { countVisibleProgramsByCategory, fetchProgramStats, listPublishedPosts, listSitemapPrograms } from "@/lib/db";
import { isThinListing } from "@/lib/ad-policy";
import { normalizeSido } from "@/lib/regions";
import { SITE_URL, SIDO_LIST, CATEGORY_PAGES, TRUST_PAGES } from "@/lib/site";
import { COMPARE_PAGES } from "@/lib/compare-content";
import { yearHub, yearHubHref } from "@/lib/year-hub";

// /sitemap.xml → 이 라우트 (next.config.js rewrites)
// 배포 때 만든 XML 을 그대로 보낸다 — 시간 갱신(ISR) 없음. 색인 목록은 재배포(매일 수집 뒤)에서 갱신된다.
// 경위·되돌리는 법: docs/isr-cache.md
export const revalidate = false;

type Entry = { url: string; priority: string; changefreq: string; lastmod?: string };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const isoDate = (s?: string | null) => (s ? s.slice(0, 10) : undefined);

export async function GET() {
  // 분류 건수는 분류 페이지(noindex 판단)와 똑같은 함수로 센다 — 사이트맵과 페이지의 기준이 어긋나면
  // 색인 요청과 noindex 가 서로 다른 말을 하게 된다.
  const [programs, posts, stats] = await Promise.all([
    listSitemapPrograms().catch(() => []),
    listPublishedPosts().catch(() => []),
    fetchProgramStats().catch(() => []),
  ]);
  const categoryCounts = Object.fromEntries(
    await Promise.all(
      CATEGORY_PAGES.map((c) =>
        countVisibleProgramsByCategory(c.category)
          .then((n) => [c.slug, n] as const)
          .catch(() => [c.slug, 0] as const)
      )
    )
  ) as Record<string, number>;
  // 지역별 건수 — 페이지(hubIsThin)와 같은 기준으로 얇은 지역은 넣지 않는다
  const regionCounts = stats.reduce<Record<string, number>>((acc, row) => {
    const sido = row.region ? normalizeSido(row.region) : null;
    if (sido) acc[sido] = (acc[sido] ?? 0) + (Number(row.cnt) || 0);
    return acc;
  }, {});
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 목록 페이지는 매일 바뀐다 (KST)

  const staticPages: Entry[] = [
    { url: SITE_URL, priority: "1.0", changefreq: "daily", lastmod: today },
    { url: `${SITE_URL}/latest`, priority: "0.7", changefreq: "daily", lastmod: today },
    // 지금 신청 가능한 공고 허브 — 상시 검색 유입 입구 (2026-12-03)
    { url: `${SITE_URL}/open`, priority: "0.9", changefreq: "daily", lastmod: today },
    // 후기·꿀팁 게시판 — 검색 유입 입구
    { url: `${SITE_URL}/community`, priority: "0.5", changefreq: "daily", lastmod: today },
    ...TRUST_PAGES.map((p) => ({ url: `${SITE_URL}${p.href}`, priority: "0.3", changefreq: "yearly" })),
    // 유형 비교 — 사람과 AI 답변이 인용하는 고정 글. 계산기 2종도 함께 넣는다.
    { url: `${SITE_URL}/compare`, priority: "0.7", changefreq: "monthly", lastmod: today },
    ...COMPARE_PAGES.map((page) => ({
      url: `${SITE_URL}/compare/${page.slug}`,
      priority: "0.7",
      changefreq: "monthly",
      lastmod: today,
    })),
    // 내년 대비 허브 — 11~2월에만 (lib/year-hub.ts)
    ...(yearHub().active
      ? [{ url: `${SITE_URL}${yearHubHref(yearHub().year)}`, priority: "0.7", changefreq: "weekly" as const, lastmod: today }]
      : []),
    { url: `${SITE_URL}/calculator`, priority: "0.6", changefreq: "monthly", lastmod: today },
    { url: `${SITE_URL}/calculator/deposit`, priority: "0.7", changefreq: "monthly", lastmod: today },
    { url: `${SITE_URL}/calculator/eligibility`, priority: "0.7", changefreq: "monthly", lastmod: today },
    // 유형·지역 페이지는 건수가 MIN_LISTING_ITEMS 미만이면 noindex 라 사이트맵에도 넣지 않는다
    ...CATEGORY_PAGES.filter((c) => !isThinListing(categoryCounts[c.slug] ?? 0)).map((c) => ({
      url: `${SITE_URL}/category/${c.slug}`,
      priority: "0.8",
      changefreq: "daily",
      lastmod: today,
    })),
    ...SIDO_LIST.filter((sido) => !isThinListing(regionCounts[sido] ?? 0)).map((sido) => ({
      url: `${SITE_URL}/region/${encodeURIComponent(sido)}`,
      priority: "0.7",
      changefreq: "daily",
      lastmod: today,
    })),
  ];

  // 자료 상세 — 검색 유입의 핵심
  const seen = new Set<string>();
  const detailPages: Entry[] = [];
  for (const p of [...programs, ...posts.map((b) => ({ slug: b.slug, lastmod: b.published_at }))]) {
    if (!p.slug || seen.has(p.slug)) continue;
    seen.add(p.slug);
    detailPages.push({
      url: `${SITE_URL}/post/${encodeURIComponent(p.slug)}`,
      priority: "0.8",
      changefreq: "weekly",
      lastmod: isoDate(p.lastmod),
    });
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${[...staticPages, ...detailPages]
  .map(
    (p) =>
      `  <url><loc>${esc(p.url)}</loc>${p.lastmod ? `<lastmod>${p.lastmod}</lastmod>` : ""}<changefreq>${p.changefreq}</changefreq><priority>${p.priority}</priority></url>`
  )
  .join("\n")}
</urlset>`;

  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // 2026-12-12 (전송량 절감) — 목록은 재배포(매일 수집 뒤)에서만 바뀐다. 15분(s-maxage=900)은
      // 크롤러가 같은 사이트맵을 하루에도 여러 번 다시 만들어 받게 했다(매번 DB 조회). 하루로 올린다.
      "Cache-Control": "public, max-age=0, s-maxage=86400, stale-while-revalidate=86400",
    },
  });
}
