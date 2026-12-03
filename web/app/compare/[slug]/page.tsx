import { Metadata } from "next";
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import Link from "next/link";
import { notFound } from "next/navigation";
import AdGate from "@/components/AdGate";
import { COMPARE_AS_OF, COMPARE_PAGES, comparePageBySlug } from "@/lib/compare-content";
import { listOpenProgramsByCategory } from "@/lib/db";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

export function generateStaticParams() {
  return COMPARE_PAGES.map((page) => ({ slug: page.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const page = comparePageBySlug((await params).slug);
  if (!page) return { title: "비교 글을 찾을 수 없어요", robots: { index: false, follow: true } };
  return {
    title: page.title,
    description: page.description,
    keywords: page.keywords,
    alternates: { canonical: `${SITE_URL}/compare/${page.slug}` },
    openGraph: { title: page.title, description: page.description, url: `${SITE_URL}/compare/${page.slug}` },
  };
}

export default async function ComparePage({ params }: { params: Promise<{ slug: string }> }) {
  const page = comparePageBySlug((await params).slug);
  if (!page) notFound();
  const url = `${SITE_URL}/compare/${page.slug}`;
  // 두 유형의 모집 중 공고 — 글을 다 읽은 사람이 바로 신청 후보로 갈 수 있게 서버 HTML 에 둔다
  const groups = await listOpenProgramsByCategory(page.categories, 3).catch(() => ({}));
  const open = Object.values(groups).flat().slice(0, 4);

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Article",
        "@id": `${url}#article`,
        headline: page.title,
        description: page.description,
        url,
        inLanguage: "ko-KR",
        dateModified: "2026-12-02",
        author: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
        publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
        about: page.categories.map((category) => ({ "@type": "Thing", name: category })),
      },
      {
        "@type": "FAQPage",
        mainEntity: page.faq.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "홈", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "유형 비교", item: `${SITE_URL}/compare` },
          { "@type": "ListItem", position: 3, name: page.shortTitle, item: url },
        ],
      },
    ],
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Breadcrumbs label="현재 위치" separator="›" variant="supporting">
        <BreadcrumbItem href="/">홈</BreadcrumbItem>
        <BreadcrumbItem href="/compare">유형 비교</BreadcrumbItem>
        <BreadcrumbItem isCurrent>{page.shortTitle}</BreadcrumbItem>
      </Breadcrumbs>

      <article className="mt-4">
        <Heading level={1}>{page.title}</Heading>
        <p className="mt-3 text-[15px] leading-[1.85] text-[var(--text-muted)]">{page.intro}</p>
        <p className="mt-2 text-[13px] text-[var(--text-subtle)]">{COMPARE_AS_OF} · 바뀐 기준은 공고문에서 다시 확인하세요.</p>

        {/* 비교표 — 처음 화면의 핵심. 휴대폰에서는 가로로 넘겨 본다 */}
        <Card elevation="low" className="mt-6 p-5">
          <Heading level={2} className="text-base">{page.a}와 {page.b}, 무엇이 다른가요</Heading>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[34rem] border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-left">
                  <th scope="col" className="w-[6.5rem] py-2 pr-3 font-medium text-[var(--text-subtle)]">구분</th>
                  <th scope="col" className="py-2 pr-3 font-semibold text-[var(--text)]">{page.a}</th>
                  <th scope="col" className="py-2 font-semibold text-[var(--text)]">{page.b}</th>
                </tr>
              </thead>
              <tbody>
                {page.table.map((row) => (
                  <tr key={row.label} className="border-b border-[var(--border)] align-top">
                    <th scope="row" className="py-2.5 pr-3 text-left font-medium text-[var(--text-subtle)]">{row.label}</th>
                    <td className="py-2.5 pr-3 leading-relaxed text-[var(--text)]">{row.a}</td>
                    <td className="py-2.5 leading-relaxed text-[var(--text)]">{row.b}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        {page.sections.map((section, index) => (
          <section key={section.heading} className="mt-8">
            <Heading level={2} className="text-lg">{section.heading}</Heading>
            {section.paragraphs.map((paragraph) => (
              <p key={paragraph.slice(0, 24)} className="mt-2 text-[15px] leading-[1.85] text-[var(--text-muted)]">
                {paragraph}
              </p>
            ))}
            {section.bullets && (
              <ul className="mt-3 space-y-2">
                {section.bullets.map((bullet) => (
                  <li key={bullet} className="flex gap-2 text-[14.5px] leading-relaxed text-[var(--text)]">
                    <span aria-hidden="true" className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--accent)]" />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
            )}
            {index === 1 && <AdGate surface="in-article" slot="post-mid" className="ad-banner-wrap my-8" />}
          </section>
        ))}

        {open.length > 0 && (
          <Card elevation="low" className="mt-8 p-5">
            <Heading level={2} className="text-base">지금 모집 중인 {page.a}·{page.b} 공고</Heading>
            <ul className="mt-3 divide-y divide-[var(--border)]">
              {open.map((program) => {
                const slug = program.fields.슬러그;
                if (!slug) return null;
                return (
                  <li key={slug} className="py-3">
                    <Link href={`/post/${encodeURIComponent(slug)}`} className="text-[14px] font-semibold text-[var(--text)] underline underline-offset-2">
                      {program.fields.사업명}
                    </Link>
                    <p className="mt-1 text-[13px] text-[var(--text-muted)]">
                      {[program.fields.시도, program.fields.시군구, program.fields.지원금액].filter(Boolean).join(" · ")}
                    </p>
                  </li>
                );
              })}
            </ul>
            <p className="mt-3 text-[13px]">
              <Link href="/latest" className="text-[var(--accent-dark)] underline underline-offset-2">새 공고 전체 보기 →</Link>
            </p>
          </Card>
        )}

        <Card elevation="low" className="mt-8 p-5">
          <Heading level={2} className="text-base">내 조건으로 확인하기</Heading>
          <p className="mt-2 text-[14px] leading-relaxed text-[var(--text-muted)]">
            비교표의 숫자가 내 소득·자산에 맞는지 계산기로 바로 확인할 수 있어요.
          </p>
          <ul className="mt-3 space-y-1.5 text-[14px]">
            <li>
              <Link href="/calculator/eligibility" className="text-[var(--accent-dark)] underline underline-offset-2">
                소득·자산 자격 체크기
              </Link>
              {" "}— {page.categories.join("·")} 자격 판정
            </li>
            <li>
              <Link href="/calculator/deposit" className="text-[var(--accent-dark)] underline underline-offset-2">
                보증금 ↔ 월세 전환 계산기
              </Link>
              {" "}— 보증금을 올렸을 때 월세 변화
            </li>
          </ul>
        </Card>

        <section className="mt-8">
          <Heading level={2} className="text-lg">자주 묻는 질문</Heading>
          <dl className="mt-3 divide-y divide-[var(--border)]">
            {page.faq.map((item) => (
              <div key={item.q} className="py-3">
                <dt className="text-[14.5px] font-semibold leading-snug text-[var(--text)]">{item.q}</dt>
                <dd className="mt-1 text-[14px] leading-relaxed text-[var(--text-muted)]">{item.a}</dd>
              </div>
            ))}
          </dl>
        </section>

        <div className="mt-8 rounded-[var(--r-md)] border border-[var(--border)] p-4">
          <p className="text-[13px] font-semibold text-[var(--text)]">근거 자료</p>
          <ul className="mt-2 space-y-1 text-[13px]">
            {page.sources.map((source) => (
              <li key={source.url}>
                <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--text)]">
                  {source.label}
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
            공공임대모아는 공사 공식 사이트가 아니에요. 임대료·기준은 해마다, 공고마다 달라지므로 신청 전에 해당
            공고문과 공사 안내를 확인하세요.
          </p>
        </div>

        <div className="mt-6">
          <Link href="/compare" className="text-[13.5px] text-[var(--text-subtle)] underline underline-offset-2">
            ← 다른 유형 비교 보기
          </Link>
        </div>
      </article>
    </div>
  );
}
