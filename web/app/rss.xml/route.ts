import { NextResponse } from "next/server";
import { listRecentPrograms } from "@/lib/db";
import { SITE_DESCRIPTION, SITE_NAME, SITE_URL, plainText } from "@/lib/site";

// /rss.xml — 네이버 서치어드바이저 수집·구독기용. 최근 등록 30건.
// 배포 때 만든 XML 을 그대로 — 시간 갱신(ISR) 없음(docs/isr-cache.md)
export const revalidate = false;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function GET() {
  const items = await listRecentPrograms(30).catch(() => []);
  const now = new Date().toUTCString();
  const body = items
    .map((p) => {
      const f = p.fields;
      const link = `${SITE_URL}/post/${encodeURIComponent(f.슬러그 ?? "")}`;
      const desc = plainText(f.요약 || f.지원금액 || f.지원대상 || "").slice(0, 300);
      const date = p.createdAt ? new Date(p.createdAt).toUTCString() : now;
      return `    <item>
      <title>${esc(f.사업명)}</title>
      <link>${esc(link)}</link>
      <guid isPermaLink="true">${esc(link)}</guid>
      <description>${esc(desc)}</description>
      ${f.카테고리 ? `<category>${esc(f.카테고리)}</category>` : ""}
      <pubDate>${date}</pubDate>
    </item>`;
    })
    .join("\n");
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${esc(SITE_NAME)} — 새 공공임대 공고</title>
    <link>${SITE_URL}</link>
    <atom:link href="${SITE_URL}/rss.xml" rel="self" type="application/rss+xml" />
    <description>${esc(SITE_DESCRIPTION)}</description>
    <language>ko</language>
    <lastBuildDate>${now}</lastBuildDate>
${body}
  </channel>
</rss>`;
  return new NextResponse(xml, {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8", "Cache-Control": "s-maxage=3600, stale-while-revalidate=86400" },
  });
}
