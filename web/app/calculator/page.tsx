import { Heading } from "@astryxdesign/core/Heading";
import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import { Metadata } from "next";
import { SITE_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "공공임대 계산기 2종 — 보증금·월세 전환, 소득·자산 자격",
  description:
    "공공임대 보증금을 월세로 바꾸면 얼마가 줄어드는지, 내 소득·자산으로 행복주택·국민임대·영구임대에 신청할 수 있는지 바로 계산해 보세요.",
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

export default function Page() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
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
      <Card elevation="low" className="mt-8 p-5">
        <Heading level={2} className="text-base">계산 전에 확인하세요</Heading>
        <ul className="mt-2 space-y-1 text-sm text-[var(--text-secondary)]">
          <li>· 전환 이율과 전환 한도는 공고마다 달라요. 공고문의 &lsquo;임대조건&rsquo; 표를 먼저 보세요.</li>
          <li>· 소득·자산 기준은 해마다 바뀌고, 같은 해에도 공고마다 세부 기준이 달라질 수 있어요.</li>
          <li>· 자격 판정은 사회보장정보시스템 조회 결과로 확정돼요. 계산 결과와 다를 수 있어요.</li>
        </ul>
      </Card>
    </div>
  );
}
