"use client";

import { useMemo, useState } from "react";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { Card } from "@astryxdesign/core/Card";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Badge } from "@astryxdesign/core/Badge";
import { Selector } from "@astryxdesign/core/Selector";
import { checkEligibility, formatKrw, incomeLimit, type EligibilityCheck } from "@/lib/rental-calc";
import type { EligibilityRules } from "@/lib/calc-rules";
import type { EligibilityInitial } from "@/lib/calc-params";
import type { ProgramRecord } from "@/lib/db";
import AdGate from "@/components/AdGate";
import CalcRelatedPrograms from "@/components/CalcRelatedPrograms";

const comma = (raw: string) => {
  const v = raw.replace(/[^0-9]/g, "");
  return v ? Number(v).toLocaleString("ko-KR") : "";
};
const toNum = (s: string) => Number((s || "0").replace(/[^0-9]/g, "")) || 0;

export default function EligibilityClient({
  rules,
  initial,
  related,
}: {
  rules: EligibilityRules;
  initial: EligibilityInitial;
  related: Record<string, ProgramRecord[]>;
}) {
  // 주소에 값이 실려 오면 그 값으로 시작한다 (lib/calc-params.ts 가 모양을 검사한다)
  const [household, setHousehold] = useState(initial.household ?? "2");
  const [income, setIncome] = useState(initial.income ?? "4,500,000");
  const [asset, setAsset] = useState(initial.asset ?? "150,000,000");
  const [vehicle, setVehicle] = useState(initial.vehicle ?? "0");

  const results: EligibilityCheck[] = useMemo(() => {
    const input = { household: Number(household) || 1, income: toNum(income), asset: toNum(asset), vehicle: toNum(vehicle) };
    return rules.rules.map((rule) => checkEligibility(rule, input, rules));
  }, [household, income, asset, vehicle, rules]);
  const anyEligible = results.some((r) => r.eligible);
  // 결과 아래에 보여 줄 공고의 유형 — 지금 '가능'으로 나온 유형만 (주소의 cat 이 있으면 그 유형만)
  const eligibleCategories = Array.from(
    new Set(results.filter((r) => r.eligible).map((r) => r.rule.label.split(" · ")[0]))
  );
  const relatedCategories = initial.category ? [initial.category] : eligibleCategories;
  const hh = Math.max(1, Math.min(7, Math.round(Number(household) || 1)));
  const base100 = incomeLimit(hh, 100, rules);

  return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <Button variant="ghost" size="sm" href="/calculator" label="← 계산기 목록" className="mb-4" />
      <Heading level={1}>소득·자산 자격 체크기</Heading>
      <Text as="p" color="secondary" className="mt-2">
        {rules.asOf} · 가구원수와 소득·자산·자동차를 넣으면 신청할 수 있는 공공임대 유형을 알려 드려요.
        공고마다 세부 기준이 다르니 마지막에는 공고문으로 확인하세요.
      </Text>

      <Card elevation="low" className="mt-6 p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <Selector
            label="가구원 수"
            options={Array.from({ length: 7 }, (_, i) => ({ value: String(i + 1), label: i === 6 ? "7인 이상" : `${i + 1}인` }))}
            value={household}
            onChange={(v: string) => setHousehold(v || "1")}
          />
          <TextInput
            label="월평균소득 (세전, 원)"
            value={income}
            onChange={(v: string) => setIncome(comma(v))}
            inputMode="numeric"
            description={`${hh}인 100% 기준 ${formatKrw(base100)}`}
          />
          <TextInput
            label="총자산 (원)"
            value={asset}
            onChange={(v: string) => setAsset(comma(v))}
            inputMode="numeric"
            description="부동산+자동차+금융자산−부채"
          />
          <TextInput
            label="자동차가액 (원)"
            value={vehicle}
            onChange={(v: string) => setVehicle(comma(v))}
            inputMode="numeric"
            description="없으면 0"
          />
        </div>
      </Card>

      <div className="mt-4" aria-live="polite">
        {anyEligible ? (
          <Banner status="success" title="신청 가능성이 있는 유형이 있어요" description="아래 유형 중 하나라도 '가능'이면, 해당 공고의 세부 요건(무주택·순위·대상자)을 확인하세요." />
        ) : (
          <Banner status="warning" title="지금 조건으로는 기준을 넘는 유형이 있어요" description="초과 금액을 확인해 보세요. 소득이 조금 넘어도 공고에 따라 완화되는 경우가 있습니다." />
        )}
      </div>

      <div className="mt-4 space-y-3">
        {results.map((r) => (
          <Card key={r.rule.label} elevation="low" className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Heading level={2} className="text-base">{r.rule.label}</Heading>
              <Badge variant={r.eligible ? "success" : "error"} label={r.eligible ? "가능" : "기준 초과"} />
            </div>
            <Text as="p" size="sm" color="secondary" className="mt-1">{r.rule.note}</Text>
            <dl className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-xs text-[var(--text-subtle)]">소득 ({r.percent}%)</dt>
                <dd>{r.incomeOk ? "통과" : `초과 ${formatKrw(r.overIncome)}`} <span className="text-[var(--text-subtle)]">/ 한도 {formatKrw(r.incomeLimit)}</span></dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--text-subtle)]">총자산</dt>
                <dd>{r.assetOk ? "통과" : `초과 ${formatKrw(r.overAsset)}`} <span className="text-[var(--text-subtle)]">/ 한도 {formatKrw(r.rule.assetLimit)}</span></dd>
              </div>
              <div>
                <dt className="text-xs text-[var(--text-subtle)]">자동차</dt>
                <dd>{r.vehicleOk ? "통과" : `초과 ${formatKrw(r.overVehicle)}`} <span className="text-[var(--text-subtle)]">/ 한도 {formatKrw(r.rule.vehicleLimit)}</span></dd>
              </div>
            </dl>
            {r.rule.requirement && <Text as="p" size="sm" color="secondary" className="mt-2">그 밖에: {r.rule.requirement}</Text>}
            <Text as="p" size="sm" className="mt-2">{r.reason}</Text>
          </Card>
        ))}
      </div>

      {/* 판정 결과 바로 아래 — 유형별 결과를 다 읽은 자리 (2026-12-04) */}
      <AdGate surface="in-article" slot="calc-mid" className="ad-banner-wrap mt-6" />

      <CalcRelatedPrograms groups={related} categories={relatedCategories} limit={3} />

      <Card elevation="low" className="mt-6 p-5">
        <Heading level={2} className="text-base">기준을 확인한 공고</Heading>
        <ul className="mt-2 space-y-1 text-sm">
          {rules.sources.map((s) => (
            <li key={s.url}>
              <a href={s.url} target="_blank" rel="noopener noreferrer" className="underline">{s.label}</a>
            </li>
          ))}
        </ul>
        <Text as="p" size="sm" color="secondary" className="mt-3">
          기준은 해마다, 그리고 공고마다 달라요. 위 값은 {rules.year}년 공고문의 도시근로자 월평균소득 표와
          유형별 총자산·자동차 한도를 옮긴 참고값입니다. 신청 전에는 반드시 해당 공고문을 확인하세요.
        </Text>
      </Card>
    </div>
  );
}
