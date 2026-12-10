/**
 * 이번 주 새 공고·마감 임박 — 올 때마다 달라지는 페이지 (재방문 이유).
 * 최근 7일 새로 올라온 공고 + 7일 안에 신청이 끝나는 공고. 둘 다 적으면 광고·색인을 거둔다.
 */
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import type { Metadata } from "next";
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import ProgramCard from "@/components/ProgramCard";
import AdGate from "@/components/AdGate";
import NoAds from "@/components/NoAds";
import { listLatestAndClosing } from "@/lib/db";
import { isThinListing } from "@/lib/ad-policy";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

const TITLE = "이번 주 새 공공임대 공고·접수 마감 임박";
const DESCRIPTION =
  "최근 7일 동안 LH·SH·GH에 새로 올라온 공공임대 공고와 7일 안에 접수가 끝나는 공고를 한곳에 모았어요. 매일 새로 확인하니 놓치기 쉬운 기한을 먼저 챙겨 보세요.";

export async function generateMetadata(): Promise<Metadata> {
  const data = await listLatestAndClosing(7).catch(() => null);
  const thin = data !== null && isThinListing(data.fresh.length + data.closing.length);
  return {
    ...(thin ? { robots: { index: false, follow: true } } : {}),
    title: TITLE,
    description: DESCRIPTION,
    alternates: { canonical: `${SITE_URL}/latest` },
    openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/latest`, siteName: SITE_NAME },
  };
}

export default async function LatestPage() {
  const { fresh, closing, freshTotal, closingTotal } = await listLatestAndClosing(7).catch(() => ({ fresh: [], closing: [], freshTotal: 0, closingTotal: 0 }));
  const total = fresh.length + closing.length;
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      {isThinListing(total) && <NoAds />}
      <div className="mb-4">
        <Breadcrumbs label="경로" separator="›" variant="supporting">
        <BreadcrumbItem href="/">홈</BreadcrumbItem>
<BreadcrumbItem isCurrent>새로 올라온 공고</BreadcrumbItem>
      </Breadcrumbs>
      </div>

      <header className="mb-8">
        <Heading level={1}>{TITLE}</Heading>
        <Text as="p" display="block" color="secondary" className="mt-2 max-w-2xl text-[15px] leading-[1.75]">{DESCRIPTION}</Text>
        <Text as="p" display="block" color="secondary" className="mt-2">
          {today} 기준 · 지금 신청할 수 있는 공고만 보려면{" "}
          <Link href="/open" className="text-[var(--accent-dark)] underline underline-offset-2">지금 신청 가능한 공고 총정리</Link>
        </Text>
      </header>

      <section className="mb-10" aria-labelledby="closing">
        <Heading level={2} id="closing" className="mb-1">
          마감 임박 <span className="text-[var(--danger)]">{closingTotal}</span>
        </Heading>
        <Text as="p" display="block" color="secondary" className="mb-3">
          7일 안에 접수가 끝나는 공고 {closingTotal}건 중 {closing.length}건을 보여 드려요.
          {closingTotal > closing.length && (
            <>
              {" "}
              <Link href="/open" className="text-[var(--accent-dark)] underline underline-offset-2">신청 가능한 공고 전체 보기</Link>
            </>
          )}
        </Text>
        {closing.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {closing.map((p) => (
              <ProgramCard key={p.id} data={p} /> /* D-day 는 카드가 이미 보여 준다 */
            ))}
          </div>
        ) : (
          <Card elevation="low" padding={6}>
            <Text as="p" display="block" justify="center" color="secondary">7일 안에 신청이 끝나는 공고가 없어요.</Text>
          </Card>
        )}
      </section>

      {closing.length > 0 && fresh.length > 0 && <AdGate surface="grid" slot="list-feed" className="ad-banner-wrap ad-infeed mb-10" />}

      <section className="mb-10" aria-labelledby="fresh">
        <Heading level={2} id="fresh" className="mb-1">
          이번 주 새 소식 <span className="text-[var(--accent)]">{freshTotal}</span>
          {freshTotal > fresh.length && (
            <Text color="secondary" weight="normal" className="ml-2">
              {freshTotal}건 중 {fresh.length}건 표시 ·{" "}
              <Link href="/?sort=latest" className="text-[var(--accent-dark)] underline underline-offset-2">최신순 전체 보기</Link>
            </Text>
          )}
        </Heading>
        <Text as="p" display="block" color="secondary" className="mb-3">
          <strong className="text-[var(--accent)]">새 공고</strong>는 최근 7일 안에 게시된 글,{" "}
          <strong>새로 정리</strong>는 원문은 전부터 있었지만 이번 주에 내용을 정리해 올린 공고예요.
        </Text>
        {fresh.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {fresh.map((p) => (
              <div key={p.id} className="relative">
                <span className="absolute -top-2 right-3 z-10">
                  <Badge variant={p.kind === "new" ? "info" : "neutral"} label={p.kind === "new" ? "새 공고" : "새로 정리"} />
                </span>
                <ProgramCard data={p} />
              </div>
            ))}
          </div>
        ) : (
          <Card elevation="low" padding={6}>
            <Text as="p" display="block" justify="center" color="secondary">
              이번 주에 새로 올라온 공고가 아직 없어요. <Link href="/" className="underline">전체 공고 보기</Link>
            </Text>
          </Card>
        )}
      </section>
    </div>
  );
}
