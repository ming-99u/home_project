import { Metadata } from "next";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";
import { loadCalcRule } from "@/lib/calc-config";
import { DEPOSIT_FAQ, calculatorJsonLd, depositReferenceTable } from "@/lib/calc-content";
import { latestProgramCheckedAt, listOpenProgramsByCategory } from "@/lib/db";
import { CATEGORIES } from "@/lib/constants";
import DepositWithParams from "./DepositWithParams";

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

export default async function Page() {
  const rules = await loadCalcRule("deposit");
  // 결과 아래 공고 — 유형은 브라우저가 `?cat=` 으로 고르므로 전체 유형을 미리 받아 두고 화면이 걸러 낸다
  const related = await listOpenProgramsByCategory([...CATEGORIES], 3).catch(() => ({}));
  // 공고를 마지막으로 다시 확인한 날 — 기준값(이율)의 출처 날짜와 함께 적는다 (2026-12-06)
  const checkedAt = await latestProgramCheckedAt().catch(() => null);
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
      {/* 주소(?deposit=…) 조건의 계산 결과를 엣지가 이 자리에 채운다 — 크롤러·에이전트가 기본값을
          그 조건의 답으로 인용하지 않게(2026-12-12). 규칙 값도 여기 실어 두고 worker.ts 가 읽어 간다. */}
      <script
        type="application/json"
        id="calc-rules-data"
        dangerouslySetInnerHTML={{ __html: JSON.stringify({ slug: "deposit", rules }) }}
      />
      <div className="mx-auto max-w-2xl px-4 pt-10">
        <Button variant="ghost" size="sm" href="/calculator" label="← 계산기 목록" className="mb-4" />
        <Heading level={1}>보증금 ↔ 월세 전환 계산기</Heading>
        <Text as="p" color="secondary" className="mt-2">
          공고문의 전환 이율을 넣으면, 보증금을 올렸을 때 월세가 얼마나 줄어드는지 바로 나옵니다.
          (보증금 → 월세 {rules.defaultRateToMonthly}%, 월세 → 보증금 {rules.defaultRateToDeposit}% · {rules.asOf}
          {checkedAt ? ` · 최근 공고 확인일 ${checkedAt}` : ""})
        </Text>
      </div>
      {/* 엣지(web/worker.ts)가 주소 조건의 계산 요약을 이 자리에 넣는다. React 는 서버 HTML 에 없는
          그 문단을 모르므로 빈 <div> 로 두면 하이드레이션이 어긋나(오류 #418) 요약이 지워진다.
          dangerouslySetInnerHTML 로 '자식 없는 잎'을 선언해 하이드레이션이 안쪽을 건너뛰게 하고
          suppressHydrationWarning 으로 innerHTML 차이 경고를 끄면, 넣은 요약이 그대로 남는다(2026-12-23). */}
      <div
        id="calc-url-summary"
        className="mx-auto max-w-2xl px-4"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: "" }}
      />
      <DepositWithParams rules={rules} related={related} checkedAt={checkedAt} />

      <div className="mx-auto max-w-2xl px-4 pb-12">
        {/* 정적 기준표 — 계산기를 쓰지 않고 들어와도 바로 읽고 인용할 수 있게 서버 HTML 에 그린다 */}
        <Card elevation="low" className="p-5">
          <Heading level={2} className="text-base">보증금을 월세로 옮길 때 (환산표)</Heading>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-subtle)]">
            전환이율 {table.rate}% ({rules.asOf})로 계산한 참고값이에요.
            {checkedAt && ` 공고는 ${checkedAt}까지 다시 확인했어요.`} 1만원 단위로 반올림했고, 실제 임대조건은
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
