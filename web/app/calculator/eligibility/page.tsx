import { Metadata } from "next";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import { SITE_URL } from "@/lib/site";
import { loadCalcRule } from "@/lib/calc-config";
import { ELIGIBILITY_FAQ, calculatorJsonLd, incomeReferenceTable } from "@/lib/calc-content";
import { listOpenProgramsByCategory } from "@/lib/db";
import { CATEGORIES } from "@/lib/constants";
import EligibilityWithParams from "./EligibilityWithParams";

// 소득·자산 기준은 Supabase home_calc_rules(slug='eligibility')에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
export const revalidate = false;

export const metadata: Metadata = {
  title: "공공임대 소득·자산 자격 체크기 — 행복주택·국민임대·영구임대",
  description:
    "가구원수·월평균소득·총자산·자동차가액을 넣으면 2026년 기준으로 행복주택·국민임대·영구임대 중 신청 가능한 유형을 알려 줍니다.",
  keywords: ["공공임대 자격", "행복주택 소득 기준", "국민임대 자산 기준", "영구임대 자격", "도시근로자 월평균소득"],
  alternates: { canonical: `${SITE_URL}/calculator/eligibility` },
};

export default async function Page() {
  const rules = await loadCalcRule("eligibility");
  // 결과 아래 공고 — 유형은 브라우저가 `?cat=` 으로 고르므로 전체 유형을 미리 받아 두고 화면이 걸러 낸다.
  // 지금 통과한 유형은 화면에서 골라 보여 준다 (입력을 바꾸면 목록도 따라 바뀐다).
  const related = await listOpenProgramsByCategory([...CATEGORIES], 3).catch(() => ({}));
  const table = incomeReferenceTable(rules);
  const jsonLd = calculatorJsonLd("eligibility", {
    name: "공공임대 소득·자산 자격 체크기",
    description:
      "가구원수·월평균소득·총자산·자동차가액으로 행복주택·국민임대·영구임대 중 신청 가능한 유형을 판정합니다.",
    path: "/calculator/eligibility",
    faq: ELIGIBILITY_FAQ,
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      {/* 주소(?household=…) 조건의 판정 결과를 엣지가 이 자리에 채운다 — 크롤러·에이전트가 기본값을
          그 조건의 답으로 인용하지 않게(2026-12-12). 규칙 값도 여기 실어 두고 worker.ts 가 읽어 간다. */}
      <script
        type="application/json"
        id="calc-rules-data"
        dangerouslySetInnerHTML={{ __html: JSON.stringify({ slug: "eligibility", rules }) }}
      />
      <div className="mx-auto max-w-2xl px-4 pt-10">
        <Button variant="ghost" size="sm" href="/calculator" label="← 계산기 목록" className="mb-4" />
        <Heading level={1}>소득·자산 자격 체크기</Heading>
        <Text as="p" color="secondary" className="mt-2">
          {rules.asOf} · 가구원수와 소득·자산·자동차를 넣으면 신청할 수 있는 공공임대 유형을 알려 드려요.
          공고마다 세부 기준이 다르니 마지막에는 공고문으로 확인하세요.
        </Text>
      </div>
      {/* 엣지(web/worker.ts)가 주소 조건의 계산 요약을 이 자리에 넣는다 — 하이드레이션이 지우지 않게
          deposit 계산기와 같은 잎 선언(2026-12-23, React #418). */}
      <div
        id="calc-url-summary"
        className="mx-auto max-w-2xl px-4"
        suppressHydrationWarning
        dangerouslySetInnerHTML={{ __html: "" }}
      />
      <EligibilityWithParams rules={rules} related={related} />

      <div className="mx-auto max-w-2xl px-4 pb-12">
        {/* 정적 기준표 — 계산기를 쓰지 않고 들어와도 바로 읽고 인용할 수 있게 서버 HTML 에 그린다 */}
        <Card elevation="low" className="p-5">
          <Heading level={2} className="text-base">
            가구원수별 도시근로자 월평균소득 기준 ({table.year}년 공고)
          </Heading>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-subtle)]">
            전년도 도시근로자 가구원수별 가구당 월평균소득이에요. 1인·2인 가구는 유형에 따라 20%포인트·10%포인트
            완화된 비율을 적용하니, 아래 100%·70%·50% 금액에 비율을 곱해 보세요. 7인 이상은 6인 기준에 1인당
            579,278원을 더해 계산해요.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[24rem] border-collapse text-[14px]">
              <thead>
                <tr className="border-b border-[var(--border)] text-left text-[var(--text-subtle)]">
                  <th scope="col" className="py-2 pr-3 font-medium">가구원 수</th>
                  <th scope="col" className="py-2 pr-3 font-medium">100%</th>
                  <th scope="col" className="py-2 pr-3 font-medium">70%</th>
                  <th scope="col" className="py-2 font-medium">50%</th>
                </tr>
              </thead>
              <tbody>
                {table.rows.map((row) => (
                  <tr key={row.household} className="border-b border-[var(--border)]">
                    <th scope="row" className="py-2 pr-3 text-left font-semibold">{row.household}</th>
                    <td className="py-2 pr-3">{row.full}</td>
                    <td className="py-2 pr-3">{row.seventy}</td>
                    <td className="py-2">{row.fifty}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-[var(--text-subtle)]">
            자산 기준은 2026년 공고 기준 총자산 3억 4,500만원(청년 2억 5,100만원)·자동차 4,542만원 이하예요.
            기준은 해마다, 공고마다 달라지니 신청하려는 공고문의 표로 다시 확인해 주세요.
          </p>
        </Card>

        <Card elevation="low" className="mt-4 p-5">
          <Heading level={2} className="text-base">자주 묻는 질문</Heading>
          <dl className="mt-3 divide-y divide-[var(--border)]">
            {ELIGIBILITY_FAQ.map((item) => (
              <div key={item.q} className="py-3">
                <dt className="text-[14px] font-semibold leading-snug text-[var(--text)]">{item.q}</dt>
                <dd className="mt-1 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{item.a}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-[13px] text-[var(--text-subtle)]">
            소득은 통과했는데 보증금이 고민이라면{" "}
            <Link href="/calculator/deposit" className="underline underline-offset-2 hover:text-[var(--text)]">
              보증금 ↔ 월세 전환 계산기
            </Link>
            로 월 임대료를 먼저 확인해 보세요.
          </p>
        </Card>
      </div>
    </>
  );
}
