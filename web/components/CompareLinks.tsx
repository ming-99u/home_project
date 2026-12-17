import Link from "next/link";
import { Card } from "@astryxdesign/core/Card";
import { calculatorHref, depositPlanHref, type RentalTerms } from "@/lib/rental-terms";

/**
 * 공고 상세 → 계산기·유형 비교 동선.
 *
 * 공고는 마감되면 검색에서 사라지지만 "내 소득으로 가능한가", "보증금을 월세로 바꾸면 얼마인가"는
 * 계속 찾는다. 공급 유형에 맞는 계산기와 비교 글을 상세 안에서 이어 줘, 공고문 숫자를
 * 바로 내 조건으로 넣어 보게 한다.
 *
 * 2026-12-17: 계산기 링크가 `?cat=` 만 넘겨, 공고문에 있는 보증금·월세·전환이율을 사용자가
 * 다시 입력해야 했다. 이제 상세의 임대조건(DB 칸)과 해설의 이율을 주소에 실어 연다.
 * 월세가 없는 장기전세는 '보증금 마련' 링크(보증금만 프리필)로 보낸다.
 */

interface GuideLink {
  href: string;
  label: string;
  note: string;
  /** 보증금 계산기 링크 — 임대조건으로 주소를 채운다 */
  deposit?: boolean;
}

function calculatorLinks(category: string): GuideLink[] {
  const cat = encodeURIComponent(category);
  return [
    { href: `/calculator/eligibility?cat=${cat}`, label: `${category} 자격 체크`, note: "가구원수·소득·자산을 넣으면 신청 가능한 유형을 판정해요." },
    { href: `/calculator/deposit?cat=${cat}`, label: "보증금 ↔ 월세 전환 계산", note: "공고문의 전환 이율로 월 임대료가 얼마나 달라지는지 계산해요.", deposit: true },
  ];
}

const BY_CATEGORY: Record<string, GuideLink[]> = {
  행복주택: [
    { href: "/compare/happy-vs-national", label: "행복주택 vs 국민임대 비교", note: "대상·소득 기준·거주기간이 어떻게 다른지 표로 봐요." },
    ...calculatorLinks("행복주택"),
  ],
  국민임대: [
    { href: "/compare/national-vs-permanent", label: "국민임대 vs 영구임대 비교", note: "임대료 수준과 대상·거주기간 차이를 정리했어요." },
    ...calculatorLinks("국민임대"),
  ],
  영구임대: [
    { href: "/compare/national-vs-permanent", label: "국민임대 vs 영구임대 비교", note: "영구임대 대상과 임대료 수준을 국민임대와 견줘 봐요." },
    ...calculatorLinks("영구임대"),
  ],
  "매입·전세임대": [
    { href: "/compare/jeonse-vs-purchase", label: "전세임대 vs 매입임대 비교", note: "집을 고르는 방식과 임대료 차이를 비교해요." },
    ...calculatorLinks("매입·전세임대"),
  ],
  "장기전세·안심주택": [
    { href: `/calculator/deposit?cat=${encodeURIComponent("장기전세·안심주택")}`, label: "보증금 ↔ 월세 전환 계산", note: "보증금을 월세로 돌릴 때 달라지는 금액을 계산해요.", deposit: true },
    { href: "/calculator/eligibility", label: "소득·자산 자격 체크", note: "내 소득·자산으로 신청할 수 있는지 확인해요." },
    { href: "/compare", label: "공공임대 유형 비교", note: "행복주택·국민임대·영구임대·전세임대를 나란히 봐요." },
  ],
  신혼희망타운: [
    { href: "/calculator/eligibility", label: "소득·자산 자격 체크", note: "신혼부부 소득 기준에 내가 들어가는지 확인해요." },
    { href: "/compare/happy-vs-national", label: "행복주택 vs 국민임대 비교", note: "신혼부부가 신청할 수 있는 유형을 비교해요." },
  ],
};

const FALLBACK: GuideLink[] = [
  { href: "/calculator/eligibility", label: "소득·자산 자격 체크", note: "가구원수·소득·자산으로 신청 가능한 유형을 판정해요." },
  { href: "/calculator/deposit", label: "보증금 ↔ 월세 전환 계산", note: "보증금을 월세로 바꾸면 매달 얼마가 달라지는지 계산해요.", deposit: true },
  { href: "/compare", label: "공공임대 유형 비교", note: "행복주택·국민임대·영구임대·전세임대를 나란히 비교했어요." },
];

/** 보증금 계산기 링크를 공고 숫자로 채운다 — 값을 모르면 지금처럼 `?cat=` 만 넘긴다 */
function withPrefill(
  link: GuideLink,
  category: string | undefined,
  terms: RentalTerms | null | undefined,
  rate: number | null | undefined,
): GuideLink {
  if (!link.deposit) return link;
  const filled = calculatorHref(terms, category, rate);
  if (filled) return { ...link, href: filled };
  // 월세가 없는 공고(장기전세) — 전환 계산 대신 보증금 준비 금액을 보러 간다
  const goal = depositPlanHref(terms, category, rate);
  if (goal) {
    return {
      ...link,
      href: goal,
      label: "보증금 마련 계산",
      note: "월세 없이 보증금만 내는 공고예요. 보증금이 얼마인지, 얼마를 준비해야 하는지 확인해 보세요.",
    };
  }
  return link;
}

export default function CompareLinks({
  category,
  terms,
  rate,
}: {
  category?: string;
  /** 상세의 임대조건(DB 칸 + 해설) — 계산기 주소에 싣는다 */
  terms?: RentalTerms | null;
  /** 공고문의 전환 이율(%) — 없으면 계산기 기본값 */
  rate?: number | null;
}) {
  const links = ((category && BY_CATEGORY[category]) || FALLBACK)
    .map((link) => withPrefill(link, category, terms, rate))
    .slice(0, 3);
  return (
    <Card elevation="low" padding={4}>
      <p className="text-[14px] font-bold text-[var(--text)]">내 조건으로 먼저 확인해 보세요</p>
      <p className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
        공고문의 숫자를 그대로 넣어 계산하고, 다른 유형과 비교해 두면 신청할 때 헛걸음이 줄어요.
      </p>
      <ul className="mt-3 divide-y divide-[var(--border)]">
        {links.map((link) => (
          <li key={link.href} className="py-2 first:pt-0 last:pb-0">
            <Link href={link.href} className="text-[13.5px] font-semibold text-[var(--accent-dark)] underline underline-offset-2">
              {link.label} →
            </Link>
            <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-subtle)]">{link.note}</p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
