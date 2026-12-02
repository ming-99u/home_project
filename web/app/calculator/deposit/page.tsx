import { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import { loadCalcRule } from "@/lib/calc-config";
import DepositClient from "./DepositClient";

// 전환이율 기본값은 Supabase home_calc_rules(slug='deposit')에서 읽는다 — 없으면 web/data/calc-rules.json 기본값.
export const revalidate = 300;

export const metadata: Metadata = {
  title: "보증금 ↔ 월세 전환 계산기 — 공공임대",
  description:
    "공공임대 임대보증금을 월세로(또는 월세를 보증금으로) 전환할 때 달라지는 임대료를 계산합니다. 전환 이율·전환 한도를 직접 넣을 수 있어요.",
  keywords: ["보증금 월세 전환", "임대보증금 전환 계산기", "공공임대 전환이율", "최대전환 보증금", "월세 절감"],
  alternates: { canonical: `${SITE_URL}/calculator/deposit` },
};

export default async function Page() {
  const rules = await loadCalcRule("deposit");
  return <DepositClient rules={rules} />;
}
