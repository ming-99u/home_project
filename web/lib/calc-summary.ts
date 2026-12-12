/**
 * 계산기 주소(`?deposit=…`)에 담긴 조건의 계산 요약 — **서버 HTML**에 싣는 문장.
 *
 * 왜 (2026-12-12 이용자 점검)
 *  `/calculator/deposit?deposit=200000000&…` 으로 들어와도 서버 HTML 은 늘 기본값(1억 9,000만원)만
 *  담고 있었다. 화면은 브라우저가 주소를 읽어 채우지만(hydration), 크롤러·AI 에이전트는 JS 를 돌리지
 *  않으므로 **기본값을 그 조건의 답으로 인용**했다. llms.txt 는 "파라미터로 조건을 담아 바로 계산"이라고
 *  안내하고 있어 그대로 틀린 값을 인용당할 수 있었다.
 *
 *  그래서 주소에 조건이 실려 오면 그 조건으로 계산한 결과를 서버 HTML 에 문단으로 넣는다.
 *  계산은 화면(DepositClient·EligibilityClient)과 같은 함수(lib/rental-calc.ts)를 쓴다 — 숫자가 어긋나지 않게.
 *
 * 어디서 도나
 *  페이지는 정적(`revalidate = false`)이고, 요청마다 서버 렌더를 하면 Workers 무료 플랜 CPU 10ms 를 넘겨
 *  503 이 난다(docs/isr-cache.md). 그래서 페이지는 규칙 값을 `#calc-rules-data` 에 실어 두고,
 *  엣지(web/worker.ts)가 그 값을 읽어 `#calc-url-summary` 자리에 이 문단을 넣는다.
 *  여기 있는 함수는 DB·Next 를 모르는 순수 함수다(node 테스트가 그대로 돌린다).
 */
import { parseDepositParams, parseEligibilityParams, type CalcSearchParams } from "./calc-params";
import { checkEligibility, convertRent, formatKrw } from "./rental-calc";
import type { DepositRules, EligibilityRules } from "./calc-rules";

/** 페이지가 실어 두는 규칙 — `#calc-rules-data` 의 JSON */
export interface CalcRulesPayload {
  slug: string;
  rules: unknown;
}

/** 계산기 주소에서 계산 결과가 달라지는 파라미터 (유형 `cat` 만 있는 주소는 요약을 만들지 않는다) */
const CALC_KEYS = ["deposit", "monthly", "move", "rate", "limit", "mode", "household", "income", "asset", "vehicle"];

/** 화면(DepositClient·EligibilityClient)의 기본값 — 주소에 없는 칸은 화면과 같은 값으로 계산한다 */
const DEFAULTS = {
  deposit: "190,000,000",
  monthly: "150,000",
  move: "10,000,000",
  household: "2",
  income: "4,500,000",
  asset: "150,000,000",
  vehicle: "0",
};

const digits = (value: string | undefined, fallback: string) => Number((value || fallback).replace(/[^0-9]/g, "")) || 0;

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** 요약 문단의 모양 — 페이지 CSS(Tailwind)에 기대지 않도록 인라인 스타일로 그린다 */
const BOX_STYLE =
  "margin:16px 0 0;padding:14px 16px;border:1px solid #e2e8f0;border-radius:12px;" +
  "background:#f8fafc;font-size:13.5px;line-height:1.7;color:#334155";
const LABEL_STYLE = "color:#0f172a";

/**
 * 주소의 조건으로 계산한 요약 문단(HTML) — 요약할 조건이 없으면 null.
 *
 * @param pathname `/calculator/deposit` 이나 `/calculator/eligibility`
 * @param params   주소의 쿼리(첫 값만 쓰는 규칙은 lib/calc-params.ts 와 같다)
 * @param rulesJson 페이지가 실어 둔 `#calc-rules-data` 의 글자
 */
export function calcSummaryHtml(pathname: string, params: CalcSearchParams, rulesJson: string): string | null {
  if (!Object.keys(params).some((key) => CALC_KEYS.includes(key))) return null;
  let payload: CalcRulesPayload;
  try {
    payload = JSON.parse(rulesJson) as CalcRulesPayload;
  } catch {
    return null;
  }
  const lines =
    pathname === "/calculator/deposit"
      ? depositLines(payload.rules as DepositRules, params)
      : pathname === "/calculator/eligibility"
        ? eligibilityLines(payload.rules as EligibilityRules, params)
        : null;
  if (!lines || lines.length === 0) return null;
  const body = lines.map((line) => escapeHtml(line)).join("<br>");
  return `<p style="${BOX_STYLE}"><strong style="${LABEL_STYLE}">주소에 담긴 조건 기준</strong><br>${body}</p>`;
}

/** 보증금 ↔ 월세 — DepositClient 와 같은 함수·같은 기본값으로 계산한다 */
export function depositLines(rules: DepositRules, params: CalcSearchParams): string[] {
  const initial = parseDepositParams(params);
  const mode = initial.mode ?? "toMonthly";
  const deposit = digits(initial.deposit, DEFAULTS.deposit);
  const monthly = digits(initial.monthly, DEFAULTS.monthly);
  const move = digits(initial.move, DEFAULTS.move);
  const rate = Number(initial.rate ?? (mode === "toMonthly" ? rules.defaultRateToMonthly : rules.defaultRateToDeposit)) || 0;
  const limit = digits(initial.limit, "0");
  const result = convertRent({ deposit, monthly, moveAmount: move, rate, mode, maxTransfer: limit || undefined });

  const moved = mode === "toMonthly" ? `보증금 ${formatKrw(move)}을` : `월 ${formatKrw(move)}을`;
  const lines = [
    `보증금 ${formatKrw(deposit)} · 월 ${formatKrw(monthly)}에서 ${moved} ${rate}%로 전환하면 ` +
      `보증금 ${formatKrw(result.newDeposit)} · 월 ${formatKrw(result.newMonthly)}이 됩니다.`,
  ];
  if (result.monthlyDelta === 0) {
    lines.push("월 임대료 변화는 없습니다.");
  } else if (result.monthlyDelta < 0) {
    lines.push(`월 ${formatKrw(-result.monthlyDelta)} 줄어요 (연 ${formatKrw(result.yearlySaving)}).`);
  } else {
    lines.push(`월 ${formatKrw(result.monthlyDelta)} 늘어요 (연 ${formatKrw(Math.abs(result.yearlySaving))}).`);
  }
  if (result.capped) lines.push(`전환 한도 ${formatKrw(limit)}까지만 적용했습니다.`);
  if (result.invalid) lines.push(result.invalid);
  lines.push(
    `계산 기준: 보증금 → 월세 ${rules.defaultRateToMonthly}%, 월세 → 보증금 ${rules.defaultRateToDeposit}% (${rules.asOf}).`
  );
  return lines;
}

/** 소득·자산 자격 — EligibilityClient 와 같은 판정 함수로 유형별 결과를 한 줄씩 */
export function eligibilityLines(rules: EligibilityRules, params: CalcSearchParams): string[] {
  const initial = parseEligibilityParams(params);
  const household = Number(initial.household ?? DEFAULTS.household) || 1;
  const input = {
    household,
    income: digits(initial.income, DEFAULTS.income),
    asset: digits(initial.asset, DEFAULTS.asset),
    vehicle: digits(initial.vehicle, DEFAULTS.vehicle),
  };
  const results = rules.rules.map((rule) => checkEligibility(rule, input, rules));
  const eligible = results.filter((result) => result.eligible).map((result) => result.rule.label);
  const over = results.filter((result) => !result.eligible);
  const lines = [
    `가구원 ${household}인 · 월 소득 ${formatKrw(input.income)} · 총자산 ${formatKrw(input.asset)} · ` +
      `자동차 ${input.vehicle ? formatKrw(input.vehicle) : "없음"} 기준입니다.`,
    eligible.length > 0
      ? `신청 가능성이 있는 유형: ${eligible.join(", ")}.`
      : "지금 조건으로는 모든 유형의 기준을 넘습니다.",
  ];
  if (over.length > 0) {
    const reasons = over.slice(0, 3).map((result) => `${result.rule.label}(${overReason(result)})`);
    lines.push(`기준 초과: ${reasons.join(", ")}.`);
  }
  lines.push(`기준: 도시근로자 월평균소득 표와 유형별 총자산·자동차 한도(${rules.asOf}). 공고마다 세부 기준이 다릅니다.`);
  return lines;
}

/** 어느 칸에서 넘었는지 — 한 줄로 */
function overReason(result: ReturnType<typeof checkEligibility>): string {
  if (!result.incomeOk) return `소득 ${formatKrw(result.overIncome)} 초과`;
  if (!result.assetOk) return `자산 ${formatKrw(result.overAsset)} 초과`;
  if (!result.vehicleOk) return `자동차 ${formatKrw(result.overVehicle)} 초과`;
  return "기준 초과";
}
