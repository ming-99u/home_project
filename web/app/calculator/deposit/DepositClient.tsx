"use client";

import { useMemo, useRef, useState } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Card } from "@astryxdesign/core/Card";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Badge } from "@astryxdesign/core/Badge";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { convertRent, defaultRateFor, depositRateFor, depositToRemoveRent, formatKrw, type ConversionMode } from "@/lib/rental-calc";
import type { DepositRules } from "@/lib/calc-rules";
import type { DepositInitial } from "@/lib/calc-params";
import type { ProgramRecord } from "@/lib/db";
import { CATEGORIES } from "@/lib/constants";
import AdGate from "@/components/AdGate";
import CalcRelatedPrograms from "@/components/CalcRelatedPrograms";

const comma = (raw: string) => {
  const v = raw.replace(/[^0-9]/g, "");
  return v ? Number(v).toLocaleString("ko-KR") : "";
};
const toNum = (s: string) => Number((s || "0").replace(/[^0-9]/g, "")) || 0;

export default function DepositClient({
  rules,
  initial,
  related,
  checkedAt,
}: {
  rules: DepositRules;
  initial: DepositInitial;
  related: Record<string, ProgramRecord[]>;
  checkedAt?: string | null;
}) {
  // 주소에 값이 실려 오면 그 값으로 시작한다 (lib/calc-params.ts 가 모양을 검사한다)
  const [deposit, setDeposit] = useState(initial.deposit ?? "190,000,000");
  const [monthly, setMonthly] = useState(initial.monthly ?? "150,000");
  const [move, setMove] = useState(initial.move ?? "10,000,000");
  // 전환 방향마다 기준 이율이 다르다 — 보증금 → 월세 3.5%, 월세 → 보증금 7%(GH 2026 공고).
  // 예전에는 한 칸(기본 3.5%)을 두 방향에 같이 써서 "월 15만원을 없애려면 5,143만원"(3.5%)과
  // 아래 안내의 "2,571만원"(7%)이 같은 화면에서 두 배 차이로 보였다(2026-12-05).

  const [mode, setMode] = useState<ConversionMode>(initial.mode ?? "toMonthly");
  const [rate, setRate] = useState(initial.rate ?? String(defaultRateFor(initial.mode ?? "toMonthly", rules)));
  // 사용자가 이율을 직접 넣었으면 방향을 바꿔도 그 값을 지킨다. 아니면 그 방향의 기준 이율로 바꾼다.
  const rateEdited = useRef(Boolean(initial.rate));
  const [limit, setLimit] = useState(initial.limit ?? "");
  // 결과 아래에 보여 줄 공고의 유형 — 주소의 cat 으로도 고를 수 있다
  const [category, setCategory] = useState(initial.category ?? "");

  const result = useMemo(
    () =>
      convertRent({
        deposit: toNum(deposit),
        monthly: toNum(monthly),
        moveAmount: toNum(move),
        rate: parseFloat(rate.replace(",", ".")) || 0,
        mode,
        maxTransfer: toNum(limit) || undefined,
      }),
    [deposit, monthly, move, rate, limit, mode]
  );

  const depositNum = toNum(deposit);
  const monthlyNum = toNum(monthly);
  // 월세를 0으로 만드는 데 필요한 보증금 — 월세 인하액(maxMonthlyCut)이 아니다.
  // 이 계산은 **월세 → 보증금** 방향이라 그 방향의 이율을 쓴다(입력 칸이 보증금 → 월세일 때는 7%).
  const depositRate = depositRateFor(mode, parseFloat(rate.replace(",", ".")) || 0, rules);
  const zeroRentDeposit = depositToRemoveRent(monthlyNum, depositRate);
  const valid = depositNum > 0 && monthlyNum >= 0 && toNum(move) > 0 && (parseFloat(rate.replace(",", ".")) || 0) > 0;

  const savingNow = result.yearlySaving > 0;
  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <Button variant="ghost" size="sm" href="/calculator" label="← 계산기 목록" className="mb-4" />
      <Heading level={1}>보증금 ↔ 월세 전환 계산기</Heading>
      <Text as="p" color="secondary" className="mt-2">
        공고문의 전환 이율을 넣으면, 보증금을 올렸을 때 월세가 얼마나 줄어드는지 바로 나옵니다.
        (보증금 → 월세 {rules.defaultRateToMonthly}%, 월세 → 보증금 {rules.defaultRateToDeposit}% · {rules.asOf}
        {checkedAt ? ` · 최근 공고 확인일 ${checkedAt}` : ""})
      </Text>

      <Card elevation="low" className="mt-6 p-5">
        <SegmentedControl
          label="전환 방향"
          layout="fill"
          size="lg"
          value={mode}
          onChange={(key) => {
            const next = key as ConversionMode;
            setMode(next);
            if (!rateEdited.current) setRate(String(defaultRateFor(next, rules)));
          }}
        >
          <SegmentedControlItem value="toMonthly" label="보증금 올리고 월세 낮추기" />
          <SegmentedControlItem value="toDeposit" label="월세 낮추고 보증금 올리기" />
        </SegmentedControl>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <TextInput
            label="현재 임대보증금 (원)"
            value={deposit}
            onChange={(v: string) => setDeposit(comma(v))}
            inputMode="numeric"
            description="공고문의 임대보증금"
          />
          <TextInput
            label="현재 월임대료 (원)"
            value={monthly}
            onChange={(v: string) => setMonthly(comma(v))}
            inputMode="numeric"
            description="관리비는 빼고"
          />
          <TextInput
            label={mode === "toMonthly" ? "올릴 보증금 (원)" : "낮출 월세 (원)"}
            value={move}
            onChange={(v: string) => setMove(comma(v))}
            inputMode="numeric"
          />
          <TextInput
            label="전환이율 (연 %)"
            value={rate}
            onChange={(value: string) => {
              rateEdited.current = true;
              setRate(value);
            }}
            inputMode="decimal"
            description={rules.note}
          />
          {rules.presets.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {rules.presets.map((preset) => {
                const value = mode === "toMonthly" ? preset.toMonthly : preset.toDeposit;
                return (
                  <Button
                    key={preset.provider}
                    variant="ghost"
                    size="sm"
                    label={`${preset.label} ${value}%`}
                    onClick={() => {
                      rateEdited.current = true;
                      setRate(String(value));
                    }}
                  />
                );
              })}
            </div>
          )}
          <TextInput
            label="전환 한도 (원, 선택)"
            value={limit}
            onChange={(v: string) => setLimit(comma(v))}
            inputMode="numeric"
            description="공고문의 '전환 가능 보증금 한도'"
          />
        </div>
      </Card>

      {!valid ? (
        <Banner status="info" title="값을 입력하면 결과가 나와요" description="보증금·월세·옮길 금액·전환 이율을 넣어 주세요." className="mt-4" />
      ) : (
        <Card elevation="low" className="mt-4 p-5" aria-live="polite">
          <div className="flex flex-wrap items-baseline gap-2">
            <Heading level={2} className="text-base">계산 결과</Heading>
            {result.capped && <Badge label="전환 한도 적용" variant="warning" />}
          </div>
          <dl className="mt-4 grid gap-3 sm:grid-cols-3">
            <div>
              <dt className="text-xs text-[var(--text-subtle)]">옮긴 금액</dt>
              <dd className="text-lg font-semibold">{formatKrw(result.moved)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-subtle)]">바뀐 보증금</dt>
              <dd className="text-lg font-semibold">{formatKrw(result.newDeposit)}</dd>
            </div>
            <div>
              <dt className="text-xs text-[var(--text-subtle)]">바뀐 월세</dt>
              <dd className="text-lg font-semibold">{formatKrw(result.newMonthly)}</dd>
            </div>
          </dl>
          <div className={`mt-4 rounded-[var(--r-md)] p-4 ${savingNow ? "bg-[var(--accent-soft)]" : "bg-[var(--bg-subtle)]"}`}>
            <Text as="p" size="sm" color="secondary">월 임대료 변화</Text>
            <Text as="p" className="text-2xl font-bold">
              {result.monthlyDelta === 0
                ? "변화 없음"
                : result.monthlyDelta < 0
                  ? `월 ${formatKrw(-result.monthlyDelta)} 절감`
                  : `월 ${formatKrw(result.monthlyDelta)} 증가`}
            </Text>
            <Text as="p" size="sm" color="secondary" className="mt-1">
              연 {formatKrw(Math.abs(result.yearlySaving))} {savingNow ? "절감" : result.yearlySaving === 0 ? "" : "증가"}
            </Text>
          </div>
          {result.invalid && <Banner status="warning" title="참고" description={result.invalid} className="mt-3" />}
          {zeroRentDeposit !== null && (
            <Text as="p" size="sm" color="secondary" className="mt-3">
              지금 월세 {formatKrw(monthlyNum)}을 없애려면 보증금을 약 {formatKrw(zeroRentDeposit)}까지
              올려야 해요(월세 → 보증금 전환 이율 {depositRate}% 기준). 실제 전환 가능 금액은 공고문의
              한도와 공사 기준을 따릅니다.
            </Text>
          )}
        </Card>
      )}

      {/* 계산 결과 바로 아래 — 결과를 읽고 해설·관련 공고로 넘어가기 전 (2026-12-04) */}
      <AdGate surface="in-article" slot="calc-mid" className="ad-banner-wrap mt-6" />

      <CalcRelatedPrograms
        groups={related}
        categories={category ? [category] : [...CATEGORIES]}
        limit={3}
        picker={{
          value: category,
          options: [{ value: "", label: "전체" }, ...CATEGORIES.map((c) => ({ value: c, label: c }))],
          onChange: setCategory,
        }}
      />

      <Card elevation="low" className="mt-6 p-5">
        <Heading level={2} className="text-base">이렇게 계산했어요</Heading>
        <ul className="mt-2 space-y-1 text-sm text-[var(--text-secondary)]">
          <li>· 보증금 → 월세: 옮긴 금액 × 연 이율 ÷ 12 = 매달 줄어드는 월세</li>
          <li>· 월세 → 보증금: 낮출 월세 × 12 ÷ 연 이율 = 필요한 보증금</li>
          <li>· 1만원 단위로 반올림했어요. 실제 고지서와 몇 천원 차이가 날 수 있어요.</li>
          <li>· 전환 이율은 공고마다 달라요(LH·SH·GH, 연도별로 다름). 공고문 &lsquo;임대조건&rsquo;을 꼭 확인하세요.</li>
        </ul>
      </Card>
    </div>
  );
}
