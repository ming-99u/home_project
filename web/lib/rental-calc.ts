/**
 * 공공임대 계산 규칙 — 화면(계산기)과 테스트가 같이 쓴다.
 *
 * 두 가지를 계산한다.
 *
 * 1) 보증금 ↔ 월세 전환
 *    공공임대 공고문은 "임대보증금을 월임대료로 전환할 때 이율 3.5%,
 *    월임대료를 임대보증금으로 전환할 때 이율 7%" 처럼 이율을 적어 둔다.
 *    (GH 2026 국민임대 공고에서 확인한 값 — 공고마다 다르므로 직접 넣을 수 있게 한다)
 *
 * 2) 소득·자산 자격
 *    유형별 소득 기준(%)·총자산·자동차 한도와, 가구원수별 도시근로자 월평균소득 표로
 *    "이 조건이면 어느 유형에 신청할 수 있는지"를 판정한다.
 */
import rulesData from "../data/calc-rules.json";

export type ConversionMode = "toMonthly" | "toDeposit";

export interface ConversionInput {
  /** 현재 보증금 (원) */
  deposit: number;
  /** 현재 월세 (원) */
  monthly: number;
  /** 옮길 금액 (원) — 보증금을 올리거나 내릴 금액 */
  moveAmount: number;
  /** 연 전환이율 (%) — 예: 3.5 */
  rate: number;
  mode: ConversionMode;
  /** 공고에 적힌 전환 한도 (원) — 없으면 제한 없음 */
  maxTransfer?: number;
}

export interface ConversionResult {
  /** 계산에 쓴 옮긴 금액 (한도 적용 후) */
  moved: number;
  /** 옮긴 금액이 한도에 잘렸는지 */
  capped: boolean;
  newDeposit: number;
  newMonthly: number;
  /** 월 단위 변화 — 줄면 음수 */
  monthlyDelta: number;
  /** 연 단위 절감액 (줄었으면 양수) */
  yearlySaving: number;
  /** 월세 → 보증금 전환에 필요한 보증금이 음수가 되는 경우 */
  invalid: string | null;
}

const roundToManwon = (value: number) => Math.round(value / 10_000) * 10_000;

/**
 * 보증금을 월세로(또는 반대로) 옮겼을 때의 임대조건.
 *
 *  - toMonthly: 보증금을 `moveAmount` 만큼 올리고, 그 금액의 연 이율만큼 월세를 낮춘다.
 *  - toDeposit: 월세를 `moveAmount` 만큼 낮추고, 그 금액을 연 이율로 나눈 만큼 보증금이 오른다.
 */
export function convertRent(input: ConversionInput): ConversionResult {
  const deposit = Math.max(0, Math.round(input.deposit || 0));
  const monthly = Math.max(0, Math.round(input.monthly || 0));
  const rate = Math.max(0, Number(input.rate) || 0);
  const limit = typeof input.maxTransfer === "number" && input.maxTransfer > 0 ? input.maxTransfer : null;
  const wanted = Math.max(0, Math.round(input.moveAmount || 0));
  const moved = limit ? Math.min(wanted, limit) : wanted;
  const capped = limit !== null && wanted > limit;

  if (input.mode === "toMonthly") {
    const monthlyCut = roundToManwon(((moved * rate) / 100) / 12);
    const newMonthly = Math.max(0, monthly - monthlyCut);
    const delta = newMonthly - monthly; // 음수 = 줄었다
    return {
      moved,
      capped,
      newDeposit: deposit + moved,
      newMonthly,
      monthlyDelta: delta,
      yearlySaving: -delta * 12,
      invalid: null,
    };
  }

  // toDeposit — 월세를 moved 만큼 낮추려면 보증금이 얼마나 올라가야 하나
  // 낮출 월세 × 12 ÷ (이율/100) = 필요한 보증금
  const depositFor = (cut: number) => roundToManwon((cut * 12 * 100) / (rate || 1));
  const depositNeeded = depositFor(moved);
  const maxCut = roundToManwon(((deposit * rate) / 100) / 12);
  const actualCut = Math.min(moved, maxCut, monthly);
  const actualDepositUp = actualCut === moved ? depositNeeded : depositFor(actualCut);
  const newMonthly = Math.max(0, monthly - actualCut);
  const delta = newMonthly - monthly;
  return {
    moved: actualCut,
    capped,
    newDeposit: deposit + actualDepositUp,
    newMonthly,
    monthlyDelta: delta,
    yearlySaving: -delta * 12,
    invalid: actualCut < moved ? "지금 보증금으로는 그만큼 월세를 낮출 수 없어요. 옮길 수 있는 만큼만 계산했어요." : null,
  };
}

/**
 * 월세를 0원으로 만드는 데 필요한 보증금 (보증금 → 월세 전환 기준).
 *
 *   월세 × 12 ÷ (이율/100) = 필요한 보증금
 *   예) 월 15만원 · 3.5% → 150,000 × 12 ÷ 0.035 = 51,428,571 → 5,143만원
 *
 * 화면이 "월세를 없애려면 보증금이 얼마" 를 물을 때 쓴다. 예전에는 이 자리에
 * maxMonthlyCut(월세 인하액)을 넣어 "약 15만원"처럼 월세가 보증금으로 나왔다(2026-12-02 수정).
 * 이율이 0이거나 월세가 0이면 계산할 수 없으므로 null.
 */
/** 전환 방향별 기준 이율 — 공고(GH 2026)는 보증금 → 월세 3.5%, 월세 → 보증금 7% 로 다르다. */
export interface ConversionRateRules {
  defaultRateToMonthly: number;
  defaultRateToDeposit: number;
}

/**
 * 그 방향의 기준 이율 — 방향을 바꾸면 이 값으로 이율 칸을 맞춘다.
 * 한 칸(3.5%)을 두 방향에 같이 쓰면 "월 15만원 없애려면 5,143만원"(3.5%)과
 * 안내문 "2,571만원"(7%)이 같은 화면에서 두 배 차이로 보인다(2026-12-05).
 */
export function defaultRateFor(mode: ConversionMode, rules: ConversionRateRules): number {
  return mode === "toMonthly" ? rules.defaultRateToMonthly : rules.defaultRateToDeposit;
}

/**
 * "월세를 0으로" 계산에 쓸 이율 — 이 계산은 월세 → 보증금 방향이다.
 * 보증금 → 월세 모드에서는 입력 칸이 그 방향 이율이라, 월세 → 보증금 기준값(7%)을 쓴다.
 */
export function depositRateFor(
  mode: ConversionMode,
  inputRate: number,
  rules: ConversionRateRules,
): number {
  if (mode === "toDeposit") return inputRate > 0 ? inputRate : rules.defaultRateToDeposit;
  return rules.defaultRateToDeposit;
}

export function depositToRemoveRent(monthly: number, rate: number): number | null {
  const m = Math.max(0, Math.round(monthly || 0));
  const r = Math.max(0, Number(rate) || 0);
  if (!r || m <= 0) return null;
  return roundToManwon((m * 12 * 100) / r);
}

/** 전환 가능한 최대 금액 (보증금을 월세로) — 공고의 전환 한도가 없을 때 참고용 */
export function maxMonthlyCut(deposit: number, monthly: number, rate: number): number {
  const r = Math.max(0, Number(rate) || 0);
  if (!r || !deposit) return 0;
  const theoretical = roundToManwon(((deposit * r) / 100) / 12);
  return Math.min(theoretical, monthly);
}

// ── 소득·자산 자격 ────────────────────────────────────────

/**
 * 가구원수별 도시근로자 월평균소득 100% 값 (2026년 공고 적용 — 전년도 통계).
 * 원본은 `web/data/calc-rules.json`(eligibility.urbanWorkerIncome) 한 곳이고,
 * 화면은 DB(`home_calc_rules`)로 덮어쓴 표를 `IncomeTable` 로 넘겨 같은 계산을 한다.
 */
export const URBAN_WORKER_INCOME: Record<number, number> = rulesData.eligibility.urbanWorkerIncome as Record<number, number>;

/** 7인 이상은 6인 기준 + 1인당 이 금액 */
export const EXTRA_PERSON_INCOME: number = rulesData.eligibility.extraPersonIncome;

/** 계산에 쓰는 소득표 — DB 값으로 덮어쓴 표를 넘기면 그 표로 계산한다 */
export interface IncomeTable {
  urbanWorkerIncome: Record<number, number>;
  extraPersonIncome: number;
}

const DEFAULT_INCOME_TABLE: IncomeTable = {
  urbanWorkerIncome: URBAN_WORKER_INCOME,
  extraPersonIncome: EXTRA_PERSON_INCOME,
};

export interface HouseholdIncome {
  /** 가구원수 (7 이상은 7로 본다) */
  household: number;
  /** 100% 기준 월평균소득 */
  base: number;
  /** 7인 이상에서 더한 금액 */
  extra: number;
}

export function incomeBase(household: number, table: IncomeTable = DEFAULT_INCOME_TABLE): HouseholdIncome {
  const n = Math.max(1, Math.min(7, Math.round(household || 1)));
  if (n === 7) {
    return { household: 7, base: table.urbanWorkerIncome[6], extra: table.extraPersonIncome };
  }
  return { household: n, base: table.urbanWorkerIncome[n], extra: 0 };
}

/** 특정 % 기준의 월평균소득 한도 (원) */
export function incomeLimit(household: number, percent: number, table: IncomeTable = DEFAULT_INCOME_TABLE): number {
  const { base, extra } = incomeBase(household, table);
  return Math.round((base + extra) * (percent / 100));
}

export interface EligibilityRule {
  /** 화면에 보이는 유형 이름 */
  label: string;
  /** 짧은 설명 */
  note: string;
  /** 가구원수별 소득 기준 % (1인·2인은 완화되는 경우가 있다) */
  incomePercent: { default: number; byHousehold?: Record<number, number> };
  /** 총자산 한도 (원) */
  assetLimit: number;
  /** 자동차가액 한도 (원) */
  vehicleLimit: number;
  /** 이 유형이 요구하는 신청 자격 메모 */
  requirement?: string;
}

export interface EligibilityInput {
  household: number;
  /** 월평균소득 (세전, 원) */
  income: number;
  /** 총자산 (원) */
  asset: number;
  /** 자동차가액 (원) */
  vehicle: number;
}

export interface EligibilityCheck {
  rule: EligibilityRule;
  /** 최종 판정 */
  eligible: boolean;
  /** 이 유형에 적용된 소득 기준 % */
  percent: number;
  incomeLimit: number;
  incomeOk: boolean;
  assetOk: boolean;
  vehicleOk: boolean;
  /** 초과 금액 (0 이면 통과) */
  overIncome: number;
  overAsset: number;
  overVehicle: number;
  /** 한 줄 이유 */
  reason: string;
}

export function percentFor(rule: EligibilityRule, household: number): number {
  return rule.incomePercent.byHousehold?.[household] ?? rule.incomePercent.default;
}

export function checkEligibility(
  rule: EligibilityRule,
  input: EligibilityInput,
  table: IncomeTable = DEFAULT_INCOME_TABLE
): EligibilityCheck {
  const household = Math.max(1, Math.min(7, Math.round(input.household || 1)));
  const percent = percentFor(rule, household);
  const limit = incomeLimit(household, percent, table);
  const income = Math.max(0, Math.round(input.income || 0));
  const asset = Math.max(0, Math.round(input.asset || 0));
  const vehicle = Math.max(0, Math.round(input.vehicle || 0));

  const overIncome = Math.max(0, income - limit);
  const overAsset = Math.max(0, asset - rule.assetLimit);
  const overVehicle = Math.max(0, vehicle - rule.vehicleLimit);
  const incomeOk = overIncome === 0;
  const assetOk = overAsset === 0;
  const vehicleOk = overVehicle === 0;
  const eligible = incomeOk && assetOk && vehicleOk;

  let reason: string;
  if (eligible) {
    reason = `소득·자산·자동차 모두 기준 안에 들어요 (소득 ${percent}%, 자산 한도 ${formatKrw(rule.assetLimit)}).`;
  } else {
    const parts: string[] = [];
    if (!incomeOk) parts.push(`월평균소득이 ${formatKrw(overIncome)} 초과`);
    if (!assetOk) parts.push(`총자산이 ${formatKrw(overAsset)} 초과`);
    if (!vehicleOk) parts.push(`자동차가액이 ${formatKrw(overVehicle)} 초과`);
    reason = `${parts.join(", ")}해요.`;
  }
  return { rule, eligible, percent, incomeLimit: limit, incomeOk, assetOk, vehicleOk, overIncome, overAsset, overVehicle, reason };
}

/** 1,000,000 → "100만원" (3,450,000 → "345만원") */
export function formatKrw(value: number): string {
  const v = Math.round(value);
  if (!Number.isFinite(v)) return "-";
  if (v >= 100_000_000) {
    const eok = Math.floor(v / 100_000_000);
    const man = Math.floor((v % 100_000_000) / 10_000);
    return man ? `${eok}억 ${man.toLocaleString("ko-KR")}만원` : `${eok}억원`;
  }
  const man = Math.floor(v / 10_000);
  const rest = v % 10_000;
  if (man && rest) return `${man.toLocaleString("ko-KR")}만 ${rest.toLocaleString("ko-KR")}원`;
  if (man) return `${man.toLocaleString("ko-KR")}만원`;
  return `${v.toLocaleString("ko-KR")}원`;
}

/** 원 단위 숫자 입력 파싱 — "39,000,000" · "3억9천" · "150만원" 같은 입력을 받는다 */
export function parseWon(raw: string): number {
  const text = (raw || "").replace(/[,\s원]/g, "");
  if (!text) return 0;
  let total = 0;
  let matched = false;
  const units: [RegExp, number][] = [
    [/(\d+(?:\.\d+)?)억/g, 100_000_000],
    [/(\d+(?:\.\d+)?)만/g, 10_000],
    [/(\d+(?:\.\d+)?)천/g, 1_000],
  ];
  for (const [pattern, unit] of units) {
    let rest = text;
    for (const match of text.matchAll(pattern)) {
      total += parseFloat(match[1]) * unit;
      matched = true;
      rest = rest.replace(match[0], "");
    }
  }
  if (matched) return Math.round(total);
  const num = parseFloat(text);
  return Number.isFinite(num) ? Math.round(num) : 0;
}
