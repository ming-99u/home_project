/**
 * 계산기 화면의 고정 문구·기준표·구조화 데이터.
 *
 * 화면(서버 컴포넌트)과 테스트가 같이 쓴다. 기준값은 `web/data/calc-rules.json`(또는 DB 덮어쓰기)에서
 * 받아 계산하므로, 해마다 숫자가 바뀌어도 이 파일은 그대로 둔다.
 *
 *  - `depositReferenceTable`  보증금을 월세로 옮길 때의 환산표 (계산기 첫 화면 HTML 에 그린다)
 *  - `incomeReferenceTable`   가구원수별 도시근로자 월평균소득 기준표
 *  - `FAQ`                    화면에 보이는 질문·답 — FAQPage 구조화 데이터도 같은 배열을 쓴다
 */
import type { DepositRules, EligibilityRules } from "./calc-rules";
import { formatKrw, convertRent, incomeLimit } from "./rental-calc";
import { SITE_NAME, SITE_URL } from "./site";

export interface FaqItem {
  q: string;
  a: string;
}

const manwon = (won: number) => `${Math.round(won / 10_000).toLocaleString("ko-KR")}만원`;

/** 보증금 → 월세 환산표 — 기본 이율(공고 기준)로 계산한 참고값 */
export function depositReferenceTable(rules: DepositRules): {
  rate: number;
  rows: { deposit: string; monthly: string; yearly: string }[];
} {
  const rate = rules.defaultRateToMonthly;
  const steps = [5_000_000, 10_000_000, 20_000_000, 30_000_000, 50_000_000, 100_000_000];
  const rows = steps.map((move) => {
    const result = convertRent({
      deposit: 0,
      monthly: move,
      moveAmount: move,
      rate,
      mode: "toMonthly",
    });
    const cut = -result.monthlyDelta;
    return { deposit: manwon(move), monthly: formatKrw(cut), yearly: formatKrw(cut * 12) };
  });
  return { rate, rows };
}

/** 가구원수별 도시근로자 월평균소득 기준표 — 100%·70%·50% (1인·2인 가산 전 값) */
export function incomeReferenceTable(rules: EligibilityRules): {
  year: number;
  rows: { household: string; full: string; seventy: string; fifty: string }[];
} {
  const rows = [1, 2, 3, 4, 5, 6, 7].map((household) => ({
    household: household === 7 ? "7인 이상" : `${household}인`,
    full: formatKrw(incomeLimit(household, 100, rules)),
    seventy: formatKrw(incomeLimit(household, 70, rules)),
    fifty: formatKrw(incomeLimit(household, 50, rules)),
  }));
  return { year: rules.year, rows };
}

export const DEPOSIT_FAQ: FaqItem[] = [
  {
    q: "전환 이율은 어디에 적혀 있나요?",
    a: "공고문의 '임대조건' 표에 임대보증금을 월임대료로 바꿀 때의 이율과, 반대로 월임대료를 보증금으로 바꿀 때의 이율이 따로 적혀 있어요. 이 계산기의 기본값 3.5%·7%는 2026년 11월 GH 국민임대 공고에서 확인한 값이고, 공사와 연도에 따라 달라요. 공고문에 적힌 숫자를 직접 넣어 주세요.",
  },
  {
    q: "보증금을 올리면 월세가 얼마나 줄어드나요?",
    a: "옮긴 보증금 × 연 이율 ÷ 12가 매달 줄어드는 월세예요. 1,000만원을 3.5%로 옮기면 1,000만 × 3.5% ÷ 12 = 29,166원이라 1만원 단위로 반올림해 월 3만원 정도가 줄어요. 실제 고지서와는 몇 천원 차이가 날 수 있어요.",
  },
  {
    q: "전환 한도가 있으면 어떻게 되나요?",
    a: "공고문에 '전환 가능 보증금 한도'가 적혀 있으면 그 금액까지만 계산해요. 한도를 넘는 금액을 넣으면 '전환 한도 적용' 표시가 붙고, 실제로 옮겨지는 금액과 바뀐 보증금·월세를 보여 줘요.",
  },
  {
    q: "월세를 보증금으로 바꾸려면 얼마가 필요한가요?",
    a: "낮출 월세 × 12 ÷ 연 이율만큼 보증금이 올라가요. 월 15만원을 7%로 없애려면 15만 × 12 ÷ 7% ≈ 2,571만원이 필요해요. 지금 보증금으로 감당할 수 없으면 옮길 수 있는 만큼만 계산하고 그 이유를 알려 드려요.",
  },
  {
    q: "관리비도 계산에 들어가나요?",
    a: "아니요. 임대보증금과 월임대료만 계산해요. 관리비·공과금은 별도로 나가고, 공고문에 관리비 예상액이 적혀 있으면 함께 확인하는 편이 좋아요.",
  },
];

export const ELIGIBILITY_FAQ: FaqItem[] = [
  {
    q: "소득 기준은 어떤 금액인가요?",
    a: "전년도 도시근로자 가구원수별 가구당 월평균소득을 기준으로 해요. 2026년 공고에는 2025년 통계가 적용되어, 3인 가구 100%가 월 8,168,429원이에요. 공고마다 기준 연도와 비율이 다를 수 있어 신청하려는 공고문의 표를 다시 확인해 주세요.",
  },
  {
    q: "1인·2인 가구는 기준이 다른가요?",
    a: "네. 행복주택은 1인 가구에 20%포인트, 2인 가구에 10%포인트를 더해요. 국민임대·영구임대도 1인 가구는 90%, 2인 가구는 80%처럼 완화된 비율을 적용해요. 이 계산기도 가구원 수에 맞는 비율로 판정해요.",
  },
  {
    q: "자산에는 무엇이 들어가나요?",
    a: "부동산(토지·건물), 자동차, 금융자산, 임차보증금 같은 기타 자산을 모두 더하고 부채를 뺀 총자산이에요. 자동차는 총자산과 별도로 비영업용 승용차 가액 기준(2026년 4,542만원)을 따로 봐요.",
  },
  {
    q: "계산 결과가 '가능'이면 신청할 수 있나요?",
    a: "소득·자산 기준만 통과했다는 뜻이에요. 무주택세대구성원, 청약통장 가입·납입 횟수, 우선공급 순위 같은 요건이 더 있고, 당첨 뒤 사회보장정보시스템으로 소득·자산을 다시 확인해요. 신청 전에 공고문의 자격 요건을 함께 확인해 주세요.",
  },
  {
    q: "청년과 신혼부부는 왜 기준이 다른가요?",
    a: "행복주택은 계층마다 자산 한도와 소득 비율이 달라요. 청년은 총자산 2억 5,100만원, 신혼부부·한부모가족은 3억 4,500만원이 기준이에요. 이 계산기는 두 계층을 나눠서 각각 판정해요.",
  },
];

type CalculatorKind = "deposit" | "eligibility";

/** 계산기 페이지 구조화 데이터 — WebApplication + FAQPage + BreadcrumbList */
export function calculatorJsonLd(
  kind: CalculatorKind,
  meta: { name: string; description: string; path: string; faq: FaqItem[] }
) {
  const url = `${SITE_URL}${meta.path}`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        "@id": `${url}#app`,
        name: meta.name,
        description: meta.description,
        url,
        applicationCategory: "FinanceApplication",
        applicationSubCategory: "주거비 계산",
        operatingSystem: "Web",
        inLanguage: "ko-KR",
        isAccessibleForFree: true,
        offers: { "@type": "Offer", price: "0", priceCurrency: "KRW" },
        publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
        ...(kind === "deposit"
          ? { featureList: ["보증금을 월세로 전환했을 때의 월 임대료 변화", "월세를 보증금으로 전환할 때 필요한 금액", "공고 전환 한도 적용"] }
          : { featureList: ["가구원수별 소득 기준 판정", "총자산·자동차 한도 판정", "행복주택·국민임대·영구임대 유형별 자격"] }),
      },
      {
        "@type": "FAQPage",
        mainEntity: meta.faq.map((item) => ({
          "@type": "Question",
          name: item.q,
          acceptedAnswer: { "@type": "Answer", text: item.a },
        })),
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "홈", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "계산기", item: `${SITE_URL}/calculator` },
          { "@type": "ListItem", position: 3, name: meta.name, item: url },
        ],
      },
    ],
  };
}
