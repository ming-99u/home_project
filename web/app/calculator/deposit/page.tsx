import { Metadata } from "next";
import { SITE_URL } from "@/lib/site";
import DepositClient from "./DepositClient";

export const metadata: Metadata = {
  title: "보증금 ↔ 월세 전환 계산기 — 공공임대",
  description:
    "공공임대 임대보증금을 월세로(또는 월세를 보증금으로) 전환할 때 달라지는 임대료를 계산합니다. 전환 이율·전환 한도를 직접 넣을 수 있어요.",
  keywords: ["보증금 월세 전환", "임대보증금 전환 계산기", "공공임대 전환이율", "최대전환 보증금", "월세 절감"],
  alternates: { canonical: `${SITE_URL}/calculator/deposit` },
};

export default function Page() {
  return <DepositClient />;
}
