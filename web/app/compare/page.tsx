import { Metadata } from "next";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import Link from "next/link";
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { COMPARE_PAGES } from "@/lib/compare-content";

export const metadata: Metadata = {
  title: "공공임대 유형 비교 — 행복주택·국민임대·영구임대·전세임대",
  description:
    "이름이 비슷해 헷갈리는 공공임대를 나란히 비교합니다. 행복주택 vs 국민임대, 국민임대 vs 영구임대, 전세임대 vs 매입임대의 대상·소득 기준·임대료·거주기간 차이를 정리했어요.",
  keywords: ["공공임대 비교", "행복주택 국민임대 차이", "국민임대 영구임대 차이", "전세임대 매입임대 차이", "공공임대 종류"],
  alternates: { canonical: `${SITE_URL}/compare` },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "CollectionPage",
      "@id": `${SITE_URL}/compare#page`,
      name: "공공임대 유형 비교",
      description: "행복주택·국민임대·영구임대·전세임대·매입임대를 나란히 비교한 글 모음",
      url: `${SITE_URL}/compare`,
      isPartOf: { "@type": "WebSite", name: SITE_NAME, url: SITE_URL },
      mainEntity: {
        "@type": "ItemList",
        itemListElement: COMPARE_PAGES.map((page, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: page.shortTitle,
          url: `${SITE_URL}/compare/${page.slug}`,
        })),
      },
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "홈", item: SITE_URL },
        { "@type": "ListItem", position: 2, name: "유형 비교", item: `${SITE_URL}/compare` },
      ],
    },
  ],
};

export default function CompareIndexPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Breadcrumbs label="현재 위치" separator="›" variant="supporting">
        <BreadcrumbItem href="/">홈</BreadcrumbItem>
        <BreadcrumbItem isCurrent>유형 비교</BreadcrumbItem>
      </Breadcrumbs>
      <Heading level={1} className="mt-4">공공임대 유형 비교</Heading>
      <p className="mt-2 max-w-2xl text-[15px] leading-[1.8] text-[var(--text-muted)]">
        공공임대는 이름이 비슷해도 신청 대상과 소득 기준, 임대료, 거주기간이 모두 달라요. 두 유형을 나란히 놓고
        &lsquo;내가 어디에 신청할 수 있는지&rsquo;부터 확인해 보세요. 숫자는 2026년 공고 기준이고, 신청 전에는
        해당 공고문에서 다시 확인해야 해요.
      </p>

      <div className="mt-8 space-y-4">
        {COMPARE_PAGES.map((page) => (
          <Link key={page.slug} href={`/compare/${page.slug}`} className="block">
            <Card elevation="low" className="card-hover p-5">
              <Heading level={2} className="text-lg">{page.shortTitle}</Heading>
              <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-muted)]">{page.description}</p>
              <p className="mt-3 text-[13px] text-[var(--accent-dark)]">{page.a} · {page.b} 비교표 보기 →</p>
            </Card>
          </Link>
        ))}
      </div>

      <Card elevation="low" className="mt-8 p-5">
        <Heading level={2} className="text-base">내 조건으로 바로 확인하기</Heading>
        <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-muted)]">
          비교표를 읽어도 내 소득·자산이 기준 안에 들어오는지는 숫자로 확인해야 해요.
        </p>
        <ul className="mt-3 space-y-1.5 text-[14px]">
          <li>
            <Link href="/calculator/eligibility" className="text-[var(--accent-dark)] underline underline-offset-2">
              소득·자산 자격 체크기
            </Link>{" "}
            — 행복주택·국민임대·영구임대 중 신청 가능한 유형
          </li>
          <li>
            <Link href="/calculator/deposit" className="text-[var(--accent-dark)] underline underline-offset-2">
              보증금 ↔ 월세 전환 계산기
            </Link>{" "}
            — 보증금을 올렸을 때 월세가 얼마나 줄어드는지
          </li>
          <li>
            <Link href="/latest" className="text-[var(--accent-dark)] underline underline-offset-2">
              지금 모집 중인 공고
            </Link>{" "}
            — 마감이 가까운 순
          </li>
        </ul>
      </Card>
    </div>
  );
}
