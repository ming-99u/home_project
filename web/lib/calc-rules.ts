/**
 * 공공임대 계산기 기준값 — 코드 쪽 기본값과 DB 덮어쓰기 규칙.
 *
 * 원본은 `web/data/calc-rules.json` 한 곳이다. 파이프라인(`home-data rules`)도 같은 파일을 읽어
 * Supabase `home_calc_rules` 에 넣고, 웹은 그 표를 읽어 기본값 위에 덮어쓴다.
 *  - DB 가 비었거나 끊겨도 계산기는 이 기본값으로 그대로 돈다.
 *  - 병합은 모양이 맞는 칸만 반영한다(배열은 id 가 있으면 id 로, 없으면 순서로 맞춘다).
 *
 * 왜: 도시근로자 월평균소득·자산·자동차 한도·전환이율은 해마다(그리고 공고마다) 바뀌는데,
 *     그때마다 코드를 고쳐 배포하지 않아도 되게 한다. 내년 기준은 `home-data rules` 로 DB 에만 넣으면 된다.
 */
import data from "@/data/calc-rules.json";
import type { EligibilityRule } from "./rental-calc";

export interface DepositPreset {
  provider: string;
  label: string;
  /** 보증금 → 월세 전환 이율(%) */
  toMonthly: number;
  /** 월세 → 보증금 전환 이율(%) */
  toDeposit: number;
  source?: string;
}

export interface DepositRules {
  year: number;
  /** 기준으로 삼은 공고 시점 */
  asOf: string;
  defaultRateToMonthly: number;
  defaultRateToDeposit: number;
  note: string;
  presets: DepositPreset[];
}

/** 가구원수별 도시근로자 월평균소득 표 — rental-calc 의 계산 함수가 이 모양을 받는다 */
export interface IncomeTable {
  urbanWorkerIncome: Record<number, number>;
  extraPersonIncome: number;
}

export interface EligibilityRuleDefault extends EligibilityRule {
  /** DB 에서 칸만 덮어쓸 때 쓰는 고정 id */
  id?: string;
}

export interface EligibilityRules extends IncomeTable {
  year: number;
  asOf: string;
  rules: EligibilityRuleDefault[];
  sources: { label: string; url: string }[];
}

export interface CalcRules {
  deposit: DepositRules;
  eligibility: EligibilityRules;
}

export type CalcRuleSlug = keyof CalcRules;

/** DB(`home_calc_rules`)에 넣을 수 있는 규칙 slug — 표의 slug 와 1:1 이다 */
export const CALC_RULE_SLUGS: CalcRuleSlug[] = ["deposit", "eligibility"];

/** 코드 기본값 (= web/data/calc-rules.json) */
export const DEFAULT_CALC_RULES = data as unknown as CalcRules;

/** DB payload(부분 덮어쓰기)를 기본값에 병합한다 */
export function mergeCalcRule<S extends CalcRuleSlug>(slug: S, payload: unknown): CalcRules[S] {
  return mergeShape(DEFAULT_CALC_RULES[slug], payload) as CalcRules[S];
}

/** 기본값 전체에 DB 행들을 차례로 덮어쓴 사본 — 화면·계산에 넘기는 값 */
export function mergeCalcRules(overrides: Partial<Record<string, unknown>> = {}): CalcRules {
  const out: Record<string, unknown> = {};
  for (const slug of CALC_RULE_SLUGS) out[slug] = mergeCalcRule(slug, overrides[slug]);
  return out as unknown as CalcRules;
}

/**
 * 기본값의 모양을 틀로 삼아 **있는 칸만** 바꾼다. 타입이 틀린 값·모르는 칸은 버린다.
 * 배열은 두 가지로 맞춘다.
 *  - 항목에 `id` 가 있으면 id 로 짝을 찾아 그 칸만 바꾼다(순서가 달라도 된다).
 *  - id 가 없으면 기본값과 같은 자리끼리 바꾼다(길이가 늘어나도 새 항목을 만들지 않는다 — 새 유형은 코드 수정).
 */
function mergeShape<T>(base: T, override: unknown): T {
  if (override === null || override === undefined) return base;
  if (typeof base === "number") {
    return (typeof override === "number" && Number.isFinite(override) ? override : base) as T;
  }
  if (typeof base === "string" || typeof base === "boolean") {
    return (typeof override === typeof base ? override : base) as T;
  }
  if (Array.isArray(base)) {
    if (!Array.isArray(override)) return base;
    const byId = base.length > 0 && base.every((item) => item && typeof item === "object" && "id" in (item as object));
    return base.map((item, i) => {
      if (byId) {
        const id = (item as { id?: unknown }).id;
        const match = override.find((o) => o && typeof o === "object" && (o as { id?: unknown }).id === id);
        return match ? mergeShape(item, match) : item;
      }
      return i < override.length ? mergeShape(item, override[i]) : item;
    }) as T;
  }
  if (base && typeof base === "object") {
    if (typeof override !== "object" || Array.isArray(override)) return base;
    const src = override as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(base as Record<string, unknown>)) {
      out[k] = k in src ? mergeShape(v, src[k]) : v;
    }
    return out as T;
  }
  return base;
}
