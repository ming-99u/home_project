import { fetchProgramStats, listProgramsForLlms } from "@/lib/db";
import { CATEGORY_PAGES, SITE_DESCRIPTION, SITE_NAME, SITE_URL, SIDO_LIST, plainText } from "@/lib/site";
import { isThinListing } from "@/lib/ad-policy";
import { normalizeSido } from "@/lib/regions";

// AI 검색(ChatGPT·Claude·Perplexity 등)이 사이트 구조를 빠르게 파악하도록 하는 안내문 (llmstxt.org 형식)
export const revalidate = 3600; // 1시간마다 새로 만듦

export async function GET() {
  const [programs, stats] = await Promise.all([
    listProgramsForLlms().catch(() => []),
    fetchProgramStats().catch(() => []),
  ]);
  const regionCounts = stats.reduce<Record<string, number>>((acc, row) => {
    const sido = row.region ? normalizeSido(row.region) : null;
    if (sido) acc[sido] = (acc[sido] ?? 0) + (Number(row.cnt) || 0);
    return acc;
  }, {});
  const lines: string[] = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    `${SITE_NAME}는 공사 공식 사이트가 아니며, LH·SH·GH가 공개한 모집공고를 모아 정리합니다.`,
    "공고마다 원문 주소와 공고문 첨부를 함께 제공하고, 보증금·자격·일정·준비서류는 공고문에서 확인한 값만 표시합니다.",
    "신청·문의는 각 페이지의 공고 원문에서 합니다.",
    `운영: 민간 개인 서비스 (소개: ${SITE_URL}/about, 문의: ${SITE_URL}/contact)`,
    "",
    "## 주요 페이지",
    "",
    `- [전체 공고](${SITE_URL}/): 지역·유형별 검색`,
    `- [새 공고·마감 임박](${SITE_URL}/latest): 최근 7일 새 공고와 접수 기한이 가까운 공고`,
    `- [청약 팁·경험](${SITE_URL}/community): 청약해 본 사람의 팁과 건의`,
    `- [계산기](${SITE_URL}/calculator): 보증금·월세 전환, 소득·자산 자격`,
    "",
    "## 공급 유형별",
    "",
    ...CATEGORY_PAGES.map((c) => `- [${c.label}](${SITE_URL}/category/${c.slug}): ${c.intro}`),
    "",
    "## 지역별",
    "",
    ...SIDO_LIST.filter((s) => !isThinListing(regionCounts[s] ?? 0)).map(
      (s) => `- [${s} 공고](${SITE_URL}/region/${encodeURIComponent(s)})`
    ),
    "",
    "## 공고",
    "",
    ...programs.map((p) => {
      const where = p.region && p.region !== "전국" ? p.region : "전국";
      const desc = plainText(p.summary) || `${p.category ?? ""} 공고`;
      const name = p.name.replace(/\[/g, "(").replace(/\]/g, ")");
      return `- [${name}](${SITE_URL}/post/${encodeURIComponent(p.slug)}): ${where} · ${desc}`;
    }),
    "",
    `사이트맵: ${SITE_URL}/sitemap.xml`,
  ];
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "s-maxage=3600, stale-while-revalidate=86400" },
  });
}
