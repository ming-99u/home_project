import { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import { loadCalcRule } from "@/lib/calc-config";
import EligibilityClient from "./EligibilityClient";

// 소득·자산 기준은 Supabase home_calc_rules(slug='eligibility')에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "공공임대 소득·자산 자격 체크기 — 행복주택·국민임대·영구임대",
  description:
    "가구원수·월평균소득·총자산·자동차가액을 넣으면 2026년 기준으로 행복주택·국민임대·영구임대 중 신청 가능한 유형을 알려 줍니다.",
  keywords: ["공공임대 자격", "행복주택 소득 기준", "국민임대 자산 기준", "영구임대 자격", "도시근로자 월평균소득"],
  alternates: { canonical: `${SITE_URL}/calculator/eligibility` },
};

export default async function Page() {
  const rules = await loadCalcRule("eligibility");
  return <EligibilityClient rules={rules} />;
}
