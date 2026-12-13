import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import type { Metadata } from "next";
import Link from "next/link";
import ProgramCard from "@/components/ProgramCard";
import AdGate from "@/components/AdGate";
import NoAds from "@/components/NoAds";
import { listOpenProgramsHub } from "@/lib/db";
import AudienceFilter from "@/components/AudienceFilter";
import { AUDIENCES, audiencesOf } from "@/lib/audience";
import { isThinListing } from "@/lib/ad-policy";
import { CATEGORY_PAGES, SITE_NAME, SITE_URL } from "@/lib/site";

/**
 * `/open` — 지금 신청 가능한 공공임대 공고 총정리 (2026-12-03, 두 사이트 공통 구조).
 *
 * 검색으로 "공공임대 지금 신청" 같은 말을 찾아 들어온 사람이 **한 화면에서 훑고 여러 글을 눌러** 나가게 한다.
 * 마감된 글(expired)과 마감일이 지난 글은 쿼리와 상태 두 번으로 걸러 여기에 나오지 않는다(lib/db.ts).
 *
 * 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음. 공고는 하루 한 번(07:30) 수집되고
 * 데이터 커밋마다 배포되므로 이 화면도 그때 다시 만들어진다. 카드가 많아 자주 그리면 Workers 무료 플랜
 * CPU 10ms 에 부담이 된다(docs/isr-cache.md).
 */
export const revalidate = false;

const TITLE = "지금 신청 가능한 공공임대 공고 총정리";
const DESCRIPTION =
  "지금 접수 중인 LH·SH·GH 공공임대 모집공고를 마감 가까운 순으로 모았습니다. 마감임박부터 상시 접수까지 한 화면에서 확인하고, 보증금·자격은 계산기로 이어서 확인하세요.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/open` },
  openGraph: { title: TITLE, description: DESCRIPTION, url: `${SITE_URL}/open`, siteName: SITE_NAME },
};

export default async function OpenProgramsPage() {
  const records = await listOpenProgramsHub(90).catch(() => []);
  const soon = records.filter((r) => r.dday !== null && r.dday >= 0 && r.dday <= 7);
  const open = records.filter((r) => r.dday !== null && r.dday > 7);
  const always = records.filter((r) => r.dday === null);
  // 2026-12-13: '지금 신청'을 마감일이 확인된 글만 세어 35 로 보여 주고, 같은 화면의 홈·API 는 38/37/36
  //  이었다. 이제 `/open` 도 **목록 전체(정정공고 병합 후)** 를 총수로 쓰고, 일정 확인 글은 그 안에
  //  포함된다는 것을 괄호로 밝힌다 — 네 숫자가 한 기준으로 맞는다.
  const total = records.length;
  // 얇은 목록이면 광고·색인을 거둔다 (다른 목록 화면과 같은 규칙)
  const thin = isThinListing(total);
  // 대상 계층 칩 — 제목·지원대상 낱말로 센다 (lib/audience.ts)
  const audienceOf = new Map(records.map((record) => [record.id, audiencesOf(record.fields.사업명, record.fields.지원대상)]));
  const audienceCounts: Record<string, number> = {};
  for (const audience of AUDIENCES) {
    audienceCounts[audience.id] = records.filter((record) => audienceOf.get(record.id)?.includes(audience.id)).length;
  }

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: TITLE,
    description: DESCRIPTION,
    url: `${SITE_URL}/open`,
    isPartOf: { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: total,
      itemListElement: records.slice(0, 20).map((record, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: record.fields.사업명,
        url: `${SITE_URL}/post/${encodeURIComponent(record.fields.슬러그 || "")}`,
      })),
    },
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      {thin && <NoAds />}

      <div className="mb-4">
        <Breadcrumbs label="경로" separator="›" variant="supporting">
          <BreadcrumbItem href="/">홈</BreadcrumbItem>
          <BreadcrumbItem isCurrent>지금 신청 가능한 공고</BreadcrumbItem>
        </Breadcrumbs>
      </div>

      <header className="mb-8">
        <Heading level={1}>{TITLE}</Heading>
        <Text as="p" display="block" color="secondary" className="mt-2 max-w-2xl text-[15px] leading-[1.75]">
          {DESCRIPTION}
        </Text>
        <Text as="p" display="block" color="secondary" className="mt-2">
          지금 신청할 수 있는 공고 <strong>{total}</strong>건 · 마감임박 <strong className="text-[var(--danger)]">{soon.length}</strong>건
          {always.length > 0 && (
            <>
              {" · "}일정 확인 <strong>{always.length}</strong>건 포함{" "}
              <span className="text-[var(--text-subtle)]">(아래 &lsquo;상시·기간 확인&rsquo;)</span>
            </>
          )}
        </Text>
        <div className="mt-4">
          <AudienceFilter counts={audienceCounts} />
        </div>
        {/* 유형 칩 — 휴대폰에서는 한 줄 가로 스크롤(2026-12-10: 필터 13줄이 첫 화면을 먹었다) */}
        <div className="mt-3 -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
          {CATEGORY_PAGES.map((c) => (
            <Link key={c.slug} href={`/category/${c.slug}`} className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-[13px] text-[var(--text-muted)] hover:border-[var(--accent-border)] hover:text-[var(--accent-dark)]">
              {c.label}
            </Link>
          ))}
        </div>
      </header>

      <section className="mb-10" aria-labelledby="open-soon">
        <Heading level={2} id="open-soon" className="mb-1">
          마감임박 <span className="text-[var(--danger)]">{soon.length}</span>
        </Heading>
        <Text as="p" display="block" color="secondary" className="mb-3">
          7일 안에 접수가 끝나는 공고예요. 서류 준비에 며칠 걸리니 가장 먼저 확인하세요.
        </Text>
        {soon.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {soon.map((record) => (
              <div key={record.id} className="h-full" data-audience={(audienceOf.get(record.id) ?? []).join(",")}>
                <ProgramCard data={record} /* D-day 는 카드가 보여 준다 */ />
              </div>
            ))}
          </div>
        ) : (
          <Card elevation="low" padding={6}>
            <Text as="p" display="block" justify="center" color="secondary">
              7일 안에 끝나는 공고가 없어요. 아래 접수 중 공고를 보세요.
            </Text>
          </Card>
        )}
      </section>

      {!thin && soon.length > 0 && open.length > 0 && <AdGate surface="grid" slot="list-feed" className="ad-banner-wrap ad-infeed mb-10" />}

      <section className="mb-10" aria-labelledby="open-now">
        <Heading level={2} id="open-now" className="mb-1">
          접수 중 <span className="text-[var(--accent)]">{open.length}</span>
        </Heading>
        <Text as="p" display="block" color="secondary" className="mb-3">
          지금 접수하고 있는 공고예요. 마감이 가까운 순으로 놓았어요.
        </Text>
        {open.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {open.map((record) => (
              <div key={record.id} className="h-full" data-audience={(audienceOf.get(record.id) ?? []).join(",")}>
                <ProgramCard data={record} />
              </div>
            ))}
          </div>
        ) : (
          <Card elevation="low" padding={6}>
            <Text as="p" display="block" justify="center" color="secondary">
              접수 중인 공고가 아직 없어요. <Link href="/" className="underline">전체 공고 보기</Link>
            </Text>
          </Card>
        )}
      </section>

      <section className="mb-10" aria-labelledby="open-always">
        <Heading level={2} id="open-always" className="mb-1">
          상시·기간 확인 <span className="text-[var(--text-subtle)]">{always.length}</span>
        </Heading>
        <Text as="p" display="block" color="secondary" className="mb-3">
          상시 접수이거나 공고문의 기간 표기가 분명하지 않은 자료예요. 원문에서 접수 여부를 확인하세요.
        </Text>
        {always.length ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {always.map((record) => (
              <div key={record.id} className="h-full" data-audience={(audienceOf.get(record.id) ?? []).join(",")}>
                <ProgramCard data={record} />
              </div>
            ))}
          </div>
        ) : (
          <Card elevation="low" padding={6}>
            <Text as="p" display="block" justify="center" color="secondary">
              상시 접수 자료가 없어요.
            </Text>
          </Card>
        )}
      </section>

      <Card elevation="low" padding={5}>
        <Heading level={2} className="text-base">이어서 확인하기</Heading>
        <ul className="mt-2 space-y-1.5 text-[14px]">
          <li><Link href="/calculator/eligibility" className="text-[var(--accent-dark)] underline underline-offset-2">내가 신청할 수 있는 유형 확인 →</Link></li>
          <li><Link href="/calculator/deposit" className="text-[var(--accent-dark)] underline underline-offset-2">보증금 ↔ 월세 전환 계산 →</Link></li>
          <li><Link href="/latest" className="text-[var(--accent-dark)] underline underline-offset-2">이번 주 새 공고·마감 임박 →</Link></li>
          <li><Link href="/" className="text-[var(--accent-dark)] underline underline-offset-2">지역·유형으로 찾기 →</Link></li>
        </ul>
      </Card>
    </div>
  );
}
