import { Heading } from "@astryxdesign/core/Heading";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import { Metadata } from "next";
import { SITE_URL } from "@/lib/site";

/**
 * 계산기 허브 — 링크 2개와 주의 문구뿐이던 화면을 채웠다(2026-12-07 점검).
 * 검색으로 /calculator 에 들어온 사람이 바로 예시 계산을 눌러 보고, 결과를 공고·비교로 이어 갈 수 있게 한다.
 * 숫자는 계산기 입력칸에 그대로 들어가는 값이고, 결과는 참고값이다(최종 조건은 공고문·심사).
 */
export const metadata: Metadata = {
  title: "공공임대 계산기 2종 — 보증금·월세 전환, 소득·자산 자격",
  description:
    "공공임대 보증금을 월세로 바꾸면 얼마가 줄어드는지, 내 소득·자산으로 행복주택·국민임대·영구임대에 신청할 수 있는지 바로 계산해 보세요. 예시 계산과 자주 묻는 질문도 함께 정리했습니다.",
  keywords: ["보증금 월세 전환 계산기", "공공임대 자격 계산기", "행복주택 소득 기준", "국민임대 자산 기준", "임대보증금 전환"],
  alternates: { canonical: `${SITE_URL}/calculator` },
};

const CALCULATORS = [
  {
    href: "/calculator/deposit",
    title: "보증금 ↔ 월세 전환 계산기",
    desc: "보증금을 올려 월세를 낮추면 매달 얼마가 줄어드는지, 반대로 월세를 보증금으로 옮기면 얼마가 필요한지 계산해요.",
    tag: "전환 이율 직접 입력",
    color: "#2F6E5A",
  },
  {
    href: "/calculator/eligibility",
    title: "소득·자산 자격 체크기",
    desc: "가구원수·월평균소득·총자산·자동차가액으로 행복주택·국민임대·영구임대 중 신청할 수 있는 유형을 확인해요.",
    tag: "2026년 공고 기준",
    color: "#3B7392",
  },
];

/** 주소에 조건을 실어 바로 열리는 예시 — 눌러서 결과 화면을 보는 것이 가장 빠른 설명이다 */
const EXAMPLES = [
  {
    href: "/calculator/deposit?deposit=50000000&monthly=180000&move=30000000&rate=6.7",
    title: "보증금 5,000만원 · 월 18만원 → 보증금 3,000만원 더 내면?",
    desc: "전환 이율 6.7%로 계산한 예시예요. 보증금을 올린 만큼 월세가 얼마나 줄어드는지 확인해 보세요.",
  },
  {
    href: "/calculator/eligibility?household=3&income=3500000&asset=150000000&vehicle=0&cat=국민임대",
    title: "3인 가구 · 월 소득 350만원 · 총자산 1억 5,000만원이면?",
    desc: "국민임대와 행복주택 중 어느 쪽 기준에 들어가는지 나란히 보여 줘요.",
  },
  {
    href: "/calculator/eligibility?household=1&income=2500000&asset=50000000&cat=행복주택",
    title: "1인 가구 · 월 소득 250만원 · 자산 5,000만원이면?",
    desc: "청년 1인 가구 기준으로 행복주택 자격을 확인하는 예시예요.",
  },
];

const FAQ = [
  {
    q: "계산 결과가 실제 임대료와 다른데 왜 그런가요?",
    a: "계산기는 공고문에 적힌 전환 이율과 내가 넣은 금액으로 계산한 참고값이에요. 실제 임대료는 공고의 임대조건 표, 전환 한도, 관리비에 따라 달라지므로 최종 금액은 공고문과 공사 안내를 확인하세요.",
  },
  {
    q: "전환 이율은 어디에 적혀 있나요?",
    a: "공고문의 '임대조건' 표에 상호전환이율로 적혀 있어요. 공고마다 값이 다르고, 같은 공고에서도 유형별로 다를 수 있습니다.",
  },
  {
    q: "자격 체크기 결과가 맞나요?",
    a: "공고에 안내된 소득·자산 기준으로 가늠한 결과예요. 실제 자격은 사회보장정보시스템 조회 결과로 확정되고, 같은 해에도 공고마다 세부 기준이 달라질 수 있어요.",
  },
  {
    q: "계산한 조건으로 신청할 수 있는 공고는 어디서 보나요?",
    a: "계산 결과 아래에 지금 모집 중인 공고가 함께 나와요. 전체 목록은 '지금 신청 가능한 공고'(/open)에서 마감이 가까운 순으로 볼 수 있습니다.",
  },
];

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebPage",
      name: "공공임대 계산기 2종",
      url: `${SITE_URL}/calculator`,
      description: "보증금·월세 전환 계산기와 소득·자산 자격 체크기. 예시 계산과 자주 묻는 질문.",
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map((item) => ({
        "@type": "Question",
        name: item.q,
        acceptedAnswer: { "@type": "Answer", text: item.a },
      })),
    },
  ],
};

export default function Page() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Heading level={1}>공공임대 계산기</Heading>
      <Text as="p" color="secondary" className="mt-2">
        공고문에 적힌 숫자를 그대로 넣어 보세요. 계산 결과는 참고용이고, 최종 조건은 공고문과 공사 심사로 정해져요.
      </Text>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        {CALCULATORS.map((c) => (
          <Link key={c.href} href={c.href} className="block">
            <Card elevation="low" className="card-hover h-full p-5">
              <span aria-hidden="true" className="mb-3 block h-1 w-10 rounded-full" style={{ background: c.color }} />
              <Heading level={2} className="text-lg">{c.title}</Heading>
              <Text as="p" size="sm" color="secondary" className="mt-2">{c.desc}</Text>
              <div className="mt-4"><Badge label={c.tag} /></div>
            </Card>
          </Link>
        ))}
      </div>

      <section className="mt-10">
        <Heading level={2} className="text-base">예시로 바로 계산해 보기</Heading>
        <Text as="p" size="sm" color="secondary" className="mt-1">
          내 숫자가 아니어도 결과 화면을 보면 계산기가 무엇을 알려 주는지 바로 알 수 있어요.
        </Text>
        <ul className="mt-3 divide-y divide-[var(--border)] border-y border-[var(--border)]">
          {EXAMPLES.map((ex) => (
            <li key={ex.href} className="py-3">
              <Link href={ex.href} className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
                {ex.title}
              </Link>
              <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">{ex.desc}</p>
            </li>
          ))}
        </ul>
      </section>

      <Card elevation="low" className="mt-8 p-5">
        <Heading level={2} className="text-base">계산 전에 확인하세요</Heading>
        <ul className="mt-2 space-y-1 text-sm text-[var(--text-secondary)]">
          <li>· 전환 이율과 전환 한도는 공고마다 달라요. 공고문의 &lsquo;임대조건&rsquo; 표를 먼저 보세요.</li>
          <li>· 소득·자산 기준은 해마다 바뀌고, 같은 해에도 공고마다 세부 기준이 달라질 수 있어요.</li>
          <li>· 자격 판정은 사회보장정보시스템 조회 결과로 확정돼요. 계산 결과와 다를 수 있어요.</li>
        </ul>
      </Card>

      <section className="mt-8">
        <Heading level={2} className="text-base">자주 묻는 질문</Heading>
        <dl className="mt-3 space-y-4">
          {FAQ.map((item) => (
            <div key={item.q}>
              <dt className="text-sm font-semibold text-[var(--text)]">{item.q}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-[var(--text-muted)]">{item.a}</dd>
            </div>
          ))}
        </dl>
      </section>

      <Card elevation="low" className="mt-8 p-5">
        <Heading level={2} className="text-base">계산한 뒤에 볼 것</Heading>
        <ul className="mt-2 space-y-1.5 text-sm">
          <li>
            <Link href="/open" className="text-[var(--accent-dark)] underline underline-offset-2">지금 신청 가능한 공고</Link>
            <span className="text-[var(--text-muted)]"> — 마감이 가까운 순으로 모았어요.</span>
          </li>
          <li>
            <Link href="/compare" className="text-[var(--accent-dark)] underline underline-offset-2">유형 비교</Link>
            <span className="text-[var(--text-muted)]"> — 행복주택·국민임대·영구임대·전세임대·매입임대를 나란히.</span>
          </li>
        </ul>
      </Card>
    </div>
  );
}
