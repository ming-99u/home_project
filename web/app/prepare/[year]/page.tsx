import type { Metadata } from "next";
import Link from "next/link";
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import AdGate from "@/components/AdGate";
import TrustBox from "@/components/TrustBox";
import { loadCalcRules } from "@/lib/calc-config";
import { SITE_NAME, SITE_URL } from "@/lib/site";
import { yearHub, yearHubHref } from "@/lib/year-hub";

/**
 * 내년(연도별) 공공임대 대비 허브 — /prepare/2027.
 *
 * 11~12월과 1~2월에만 열린다(lib/year-hub.ts). 3~10월에는 "공고는 수시" 안내만 보여 준다.
 * 소득·자산 기준은 해마다 1월경 고시가 바뀌므로, **확정(올해 공고에서 확인)** 과 **예정(새 고시·공고)**
 * 을 표에서 나눠 표시한다. 2027년 숫자를 지어내지 않는다.
 */
export const revalidate = false;

type PageProps = { params: Promise<{ year: string }> };

function parseYear(raw: string): number | null {
  const year = Number(raw);
  if (!Number.isInteger(year) || year < 2026 || year > 2100) return null;
  return year;
}

export function generateStaticParams() {
  const state = yearHub();
  return [{ year: String(state.year) }, { year: String(state.year + 1) }];
}

export const dynamicParams = true;

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { year: raw } = await params;
  const year = parseYear(raw);
  if (!year) return { title: "준비 가이드를 찾을 수 없습니다" };
  const title = `${year}년 공공임대 청약 — 지금 준비할 것`;
  const description = `${year}년 LH·SH·GH 공공임대 청약을 준비하는 사람이 미리 확인할 소득·자산 기준, 무주택 요건, 준비서류를 정리했습니다. 확정된 기준과 새로 고시될 기준을 나눠 표시합니다.`;
  return {
    title,
    description,
    alternates: { canonical: yearHubHref(year) },
    openGraph: { title, description, url: `${SITE_URL}${yearHubHref(year)}`, siteName: SITE_NAME, locale: "ko_KR" },
  };
}

export default async function PrepareYearPage({ params }: PageProps) {
  const { year: raw } = await params;
  const year = parseYear(raw);
  if (!year) return null;

  const state = yearHub();
  const open = state.active && state.year === year;
  const rules = await loadCalcRules();
  const income = rules.eligibility.urbanWorkerIncome;
  const four = income["4"];

  const rows: { item: string; value: string; status: "확정" | "예정" }[] = [
    {
      item: "소득 기준(도시근로자 월평균소득)",
      value: `${year - 1}년 공고 기준 4인 가구 월 ${four.toLocaleString("ko-KR")}원 — ${year}년 1월경 새 고시로 바뀔 수 있음`,
      status: "예정",
    },
    { item: "자산·자동차 기준", value: "행복주택 청년 총자산 2억 5,100만원·자동차 4,542만원(2026년 공고 기준)", status: "확정" },
    { item: "무주택 요건", value: "신청자와 세대구성원 전원이 무주택이어야 함(분양권 포함)", status: "확정" },
    { item: "모집 시기", value: "LH·SH·GH가 수시로 공고 — 정해진 한 날짜가 없음. 매일 아침 수집해 목록에 반영", status: "확정" },
    { item: "모집 물량·단지", value: `${year}년 공급 계획은 각 공사가 따로 발표`, status: "예정" },
    { item: "보증금↔월세 전환 이율", value: `공고마다 다름 — 2026년 국민임대 예시 월세 전환 3.5% / 보증금 전환 7%`, status: "확정" },
  ];

  const checklist = [
    "무주택세대구성원 확인 — 세대원 전원 주택·분양권 없음",
    "가구원수별 소득 확인 — 도시근로자 월평균소득 기준표와 비교",
    "총자산·자동차 가액 확인 — 행복주택·국민임대 기준이 다름",
    "청약통장 — 국민임대는 순위(납입 횟수)로 당첨자를 정함",
    "주민등록등본·가족관계증명서 — 공고일 이후 발급분",
    "거주 지역 확인 — 지역 제한 공고가 많음(해당 시·군 거주자)",
  ];

  const faq = [
    {
      q: `${year}년 공공임대 공고는 언제 나오나요?`,
      a: "LH·SH·GH가 수시로 냅니다. 정해진 한 날짜가 없어서, 이 사이트는 매일 아침 새 공고를 모아 목록에 반영합니다. 새 공고·마감 임박은 /latest에서 확인하세요.",
    },
    {
      q: "소득 기준은 언제 바뀌나요?",
      a: `도시근로자 월평균소득 표는 해마다 새로 고시되고, 보통 1월 이후 공고부터 적용됩니다. 지금 비교표는 ${rules.eligibility.year}년 기준이므로, 새 고시가 나오면 이 사이트도 그 값으로 갱신합니다.`,
    },
    {
      q: "지금 준비하면 유리한 게 있나요?",
      a: "무주택 요건과 소득·자산은 신청 시점 기준으로 확인합니다. 청약통장 납입 횟수를 쌓아 두고, 서류(등본·가족관계증명서)를 미리 준비해 두면 공고가 뜬 뒤 며칠 안에 끝낼 수 있습니다.",
    },
  ];

  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "홈", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "지금 신청 가능한 공고", item: `${SITE_URL}/open` },
          { "@type": "ListItem", position: 3, name: `${year}년 대비`, item: `${SITE_URL}${yearHubHref(year)}` },
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: faq.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
    ],
  };

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="mb-4">
        <Breadcrumbs label="경로" separator="›" variant="supporting">
          <BreadcrumbItem href="/">홈</BreadcrumbItem>
          <BreadcrumbItem href="/open">신청 가능한 공고</BreadcrumbItem>
          <BreadcrumbItem isCurrent>{year}년 대비</BreadcrumbItem>
        </Breadcrumbs>
      </div>

      <header className="mb-6">
        <Text as="p" display="block" size="sm" color="secondary" weight="semibold">{year}년 대비</Text>
        <Heading level={1}>{year}년 공공임대 청약, 지금 준비할 것</Heading>
        <Text as="p" display="block" color="secondary" className="mt-2 text-[15px] leading-[1.75]">
          공공임대 공고는 수시로 나오지만, 소득·자산 기준과 무주택 요건은 해마다 조금씩 바뀝니다.
          아래 표에서 <strong>확정</strong>과 <strong>발표 예정</strong>을 나눠 확인하세요.
        </Text>
        {!open ? (
          <Card elevation="low" padding={5} className="mt-4">
            <Text as="p" display="block" color="secondary">
              지금은 {year}년 준비 기간(11~2월)이 아닙니다. 새 고시·공고가 나오는 12월 말~1월에 이 페이지가 다시 열립니다.
              그동안은 <Link href="/open" className="underline underline-offset-2">지금 신청 가능한 공고</Link>를 보세요.
            </Text>
          </Card>
        ) : null}
      </header>

      <section className="mb-8" aria-labelledby="years">
        <Heading level={2} id="years" className="mb-2">확정된 기준과 발표 예정 사항</Heading>
        <div className="overflow-x-auto rounded-[12px] border border-[var(--border)]">
          <table className="w-full border-collapse text-[13.5px] [&_td]:border-t [&_td]:border-[var(--border)] [&_td]:px-3 [&_td]:py-2.5 [&_th]:bg-[var(--surface-subtle)] [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:text-[12.5px]">
            <caption className="sr-only">{year}년 준비 — 확정과 예정</caption>
            <thead>
              <tr>
                <th scope="col">항목</th>
                <th scope="col">내용</th>
                <th scope="col">구분</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.item}>
                  <td className="font-semibold">{row.item}</td>
                  <td className="text-[var(--text-muted)]">{row.value}</td>
                  <td>
                    <Badge variant={row.status === "확정" ? "info" : "neutral"} label={row.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="mb-8" aria-labelledby="prep">
        <Heading level={2} id="prep" className="mb-2">지금 준비할 서류·조건</Heading>
        <ul className="grid gap-2 sm:grid-cols-2">
          {checklist.map((item) => (
            <li key={item} className="flex items-start gap-2 rounded-[12px] border border-[var(--border)] px-3 py-2 text-[13px] leading-snug">
              <span aria-hidden="true" className="mt-[1px] text-[12px] text-[var(--accent-dark)]">□</span>
              <span>{item}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="mb-8" aria-labelledby="faq">
        <Heading level={2} id="faq" className="mb-2">자주 묻는 질문</Heading>
        <dl className="space-y-2">
          {faq.map((item) => (
            <div key={item.q} className="card border border-[var(--border)] p-4">
              <dt className="text-[14px] font-bold">{item.q}</dt>
              <dd className="mt-1.5 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <div className="mb-8 flex flex-wrap gap-2">
        <Link href="/calculator/eligibility" className="btn btn-primary h-10 text-[13.5px]">내가 신청할 수 있는 유형 확인</Link>
        <Link href="/open" className="btn btn-ghost h-10 text-[13.5px]">지금 신청 가능한 공고</Link>
      </div>

      <AdGate surface="in-article" slot="post-bottom" />

      <TrustBox
        source="LH·SH·GH 공고 게시판, 국토교통부 도시근로자 월평균소득 고시"
        checkedAt={rules.eligibility.asOf}
        note={`${year}년 고시·공고는 아직 나오지 않았습니다. 이 페이지는 ${year - 1}년 기준 공고로 확인한 사실만 담았습니다.`}
      />
    </div>
  );
}
