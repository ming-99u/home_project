import { Metadata } from "next";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";
import { loadCalcRule } from "@/lib/calc-config";
import { parseDepositParams } from "@/lib/calc-params";
import { DEPOSIT_FAQ, calculatorJsonLd, depositReferenceTable } from "@/lib/calc-content";
import { listOpenProgramsByCategory } from "@/lib/db";
import { CATEGORIES } from "@/lib/constants";
import DepositClient from "./DepositClient";

// 전환이율 기본값은 Supabase home_calc_rules(slug='deposit')에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

export const metadata: Metadata = {
  title: "보증금 ↔ 월세 전환 계산기 — 공공임대",
  description:
    "공공임대 임대보증금을 월세로(또는 월세를 보증금으로) 전환할 때 달라지는 임대료를 계산합니다. 전환 이율·전환 한도를 직접 넣을 수 있어요.",
  keywords: ["보증금 월세 전환", "임대보증금 전환 계산기", "공공임대 전환이율", "최대전환 보증금", "월세 절감"],
  alternates: { canonical: `${SITE_URL}/calculator/deposit` },
};

type SearchParams = Record<string, string | string[] | undefined>;

export default async function Page({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const rules = await loadCalcRule("deposit");
  const initial = parseDepositParams(await searchParams);
  // 결과 아래 공고 — 유형을 골랐으면 그 유형만, 아니면 전체 유형의 모집 중 공고를 미리 받아 둔다
  const related = await listOpenProgramsByCategory(initial.category ? [initial.category] : [...CATEGORIES], 3).catch(
    () => ({})
  );
  const table = depositReferenceTable(rules);
  const jsonLd = calculatorJsonLd("deposit", {
    name: "보증금 ↔ 월세 전환 계산기",
    description:
      "공공임대 임대보증금을 월세로, 또는 월세를 보증금으로 전환할 때 달라지는 월 임대료를 계산합니다. 전환 이율과 전환 한도를 직접 넣을 수 있습니다.",
    path: "/calculator/deposit",
    faq: DEPOSIT_FAQ,
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <DepositClient rules={rules} initial={initial} related={related} />

      <div className="mx-auto max-w-2xl px-4 pb-12">
        {/* 정적 기준표 — 계산기를 쓰지 않고 들어와도 바로 읽고 인용할 수 있게 서버 HTML 에 그린다 */}
        <Card elevation="low" className="p-5">
          <Heading level={2} className="text-base">보증금을 월세로 옮길 때 (환산표)</Heading>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-subtle)]">
            {rules.asOf} 기준 전환이율 {table.rate}%로 계산한 참고값이에요. 1만원 단위로 반올림했고, 실제 임대조건은
            공고문의 이율·한도에 따라 달라집니다.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[22rem] border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-[var(--text-subtle)]">
                  <th scope="col" className="py-2 pr-3 font-medium">전환하는 보증금</th>
                  <th scope="col" className="py-2 pr-3 font-medium">월 임대료 감소</th>
                  <th scope="col" className="py-2 font-medium">연 감소</th>
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row.deposit} className="border-b border-[var(--border)]">
                    <th scope="row" className="py-2 pr-3 text-left font-semibold">{row.deposit}</th>
                    <td className="py-2 pr-3">{row.monthly}</td>
                    <td className="py-2">{row.yearly}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-[var(--text-subtle)]">
            반대로 월세를 보증금으로 옮기려면 <strong>낮출 월세 × 12 ÷ 전환이율</strong>만큼 보증금이 필요해요.
            예를 들어 월 15만원을 {rules.defaultRateToDeposit}%로 없애려면 약 2,571만원이에요. 위 계산기에서 내 조건으로
            바로 확인할 수 있어요.
          </p>
        </Card>

        <Card elevation="low" className="mt-4 p-5">
          <Heading level={2} className="text-base">자주 묻는 질문</Heading>
          <dl className="mt-3 divide-y divide-[var(--border)]">
            {DEPOSIT_FAQ.map((item) => (
              <div key={item.q} className="py-3">
                <dt className="text-[14px] font-semibold leading-snug text-[var(--text)]">{item.q}</dt>
                <dd className="mt-1 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{item.a}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[13px] text-[var(--text-subtle)]">
            내 조건에 맞는 공고를 찾으려면{" "}
            <Link href="/latest" className="underline underline-offset-2 hover:text-[var(--text)]">새 공고 목록</Link>
            이나{" "}
            <Link href="/calculator/eligibility" className="underline underline-offset-2 hover:text-[var(--text)]">
              소득·자산 자격 체크기
            </Link>
            를 함께 보세요.
          </p>
        </Card>
      </div>
    </>
  );
}
