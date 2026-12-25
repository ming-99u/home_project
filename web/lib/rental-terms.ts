import { splitSentences } from "./text-fit";

/**
 * 임대조건 표기 — AI 에이전트·구조화 데이터가 읽을 수 있게 보증금·월세를 짧은 글로 만든다.
 *
 * 지금까지 목록 카드·llms.txt 는 DB 의 `amount`("보증금 1,944만원~3,194만원 · 월 14만원~21만원")를
 * 그대로 썼다. 그 칸이 비어 있는 공고(2026-12-05 기준 7/34)는 숫자(deposit_min…)만 있어 아무것도 못 보여 줬다.
 * 여기서 숫자 → 짧은 표기로 한 번만 만들어 llms.txt·JSON-LD 가 같은 말을 쓰게 한다.
 *
 * 표기 규칙은 pipeline/src/home_data/sources/base.py 의 `krw_text` 와 같다.
 *   39,000,000 → "3,900만원" · 100,800,000 → "1억 80만원" · 119,000 → "11만 9,000원"
 * 2026-12-24: 만원 아래 나머지를 버리지 않는다 — 임대조건 블록·llms 가 '월 11만원~90만원'으로
 *   실제 119,000원을 깎아 보여 주던 문제(sh:315316·lh:…1238).
 */

export interface RentalTerms {
  depositMin?: number | null;
  depositMax?: number | null;
  rentMin?: number | null;
  rentMax?: number | null;
}

/** 39000 → "39,000" — 실행 환경의 로캘(ICU)에 기대지 않게 직접 찍는다 */
function comma(value: number): string {
  return String(Math.floor(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** 39,000,000 → "3,900만원" · 119,000 → "11만 9,000원" (파이프라인 krw_text 와 같은 규칙 — 나머지 원 유지) */
export function wonLabel(value?: number | null): string {
  const won = Number(value);
  if (!Number.isFinite(won) || won <= 0) return "";
  if (won >= 100_000_000) {
    const eok = Math.floor(won / 100_000_000);
    const rest = Math.floor(won % 100_000_000);
    const man = Math.floor(rest / 10_000);
    const remainder = rest % 10_000;
    if (man && remainder) return `${eok}억 ${comma(man)}만 ${comma(remainder)}원`;
    if (man) return `${eok}억 ${comma(man)}만원`;
    if (remainder) return `${eok}억 ${comma(remainder)}원`;
    return `${eok}억원`;
  }
  const man = Math.floor(won / 10_000);
  const remainder = Math.floor(won) % 10_000;
  if (man && remainder) return `${comma(man)}만 ${comma(remainder)}원`;
  return man ? `${comma(man)}만원` : `${comma(won)}원`;
}

/** "3,000만원~5,500만원" — 범위 표기(한쪽만 있으면 그 값). 카드·상세가 같은 말을 쓰게 */
export function termsRange(min?: number | null, max?: number | null): string {
  return range(min ?? null, max ?? null);
}

function range(min?: number | null, max?: number | null): string {
  const lo = wonLabel(min);
  const hi = wonLabel(max);
  if (!lo) return "";
  if (!hi || lo === hi) return lo;
  return `${lo}~${hi}`;
}

/** "보증금 1,944만원~3,194만원 · 월 14만원~21만원" — 있는 값만 적는다 */
export function rentalLine(terms: RentalTerms | null | undefined): string {
  if (!terms) return "";
  const parts: string[] = [];
  const deposit = range(terms.depositMin, terms.depositMax);
  const monthly = range(terms.rentMin, terms.rentMax);
  if (deposit) parts.push(`보증금 ${deposit}`);
  if (monthly) parts.push(`월 ${monthly}`);
  return parts.join(" · ");
}

/** 접수 기간 — "2026-12-01~2026-12-07" · "상시" · 값이 없으면 빈 문자열 */
export function applyWindow(start?: string | null, end?: string | null): string {
  const from = (start ?? "").slice(0, 10);
  const to = (end ?? "").slice(0, 10);
  if (from && to) return `${from}~${to}`;
  if (to) return `~${to}`;
  if (from) return `${from}~`;
  return "";
}

/**
 * 계산기 딥링크 — 공고의 임대조건을 그대로 담아 연다(PR #13 프리필 파라미터와 같은 이름).
 * 값이 없으면 빈 문자열.
 *
 * rate 는 공고문의 전환이율(%) — 넘기지 않으면 계산기 기본값(3.5/7%)으로 계산된다.
 * 2026-12-14: LH 공고가 6%(증액)·3.5%(감액)인데 상세→계산기 링크가 이율을 싣지 않아
 * 늘 기본값으로 계산되던 문제를 고쳤다.
 */
export function calculatorHref(
  terms: RentalTerms | null | undefined,
  category?: string | null,
  rate?: number | null,
): string {
  if (!terms) return "";
  const deposit = Number(terms.depositMin);
  const monthly = Number(terms.rentMin);
  if (!Number.isFinite(deposit) || deposit <= 0 || !Number.isFinite(monthly) || monthly < 0) return "";
  const params = new URLSearchParams({
    deposit: String(Math.floor(deposit)),
    monthly: String(Math.floor(monthly)),
  });
  if (category) params.set("cat", category);
  // 계산기는 0 초과 20% 이하만 받는다(lib/calc-params.ts rateParam 과 같은 기준)
  const percent = Number(rate);
  if (Number.isFinite(percent) && percent > 0 && percent <= 20) params.set("rate", String(percent));
  return `/calculator/deposit?${params.toString()}`;
}

/**
 * "이 공고는 월세가 없다"고 해설이 말하는가 — 장기전세(전세형)처럼 보증금만 내는 공고 (2026-12-17).
 *
 * 같은 화면에서 '임대조건'은 `월임대료 — 공고문 확인` 이라 해 놓고 '얼마' 칸은 "월세는 없습니다"
 * 라고 적어 서로 모순이던 글(`gh:930`·`gh:931`·`lh:…1224`)을 한 곳에서 판정하려고 둔다.
 * 해설이 없다고 "월세 없음"으로 단정하지 않는다(모르면 false).
 */
const NO_MONTHLY = /월\s*세(?:가|는|도|은)?\s*(?:전혀\s*)?없|월\s*세\s*없이|월\s*임대료(?:가|는|도|은)?\s*없/;

export function noMonthlyRent(
  guide?: { quick?: { amount?: string }; rent?: { deposit?: string; monthly?: string; conversion?: string } } | null,
): boolean {
  const text = [guide?.rent?.monthly, guide?.rent?.deposit, guide?.rent?.conversion, guide?.quick?.amount]
    .filter((value): value is string => !!value)
    .join(" ");
  return !!text && NO_MONTHLY.test(text);
}

/**
 * 월세가 없는 공고의 '보증금 마련' 계산기 링크 (2026-12-17).
 *
 * `calculatorHref` 는 월세를 모르면 빈 문자열을 준다(전환 계산 자체가 안 되는 글) — 그런 글은
 * 보증금만 실어 보증금 준비 금액을 보게 한다. `monthly=0` 을 함께 싣는 이유는 화면 기본값(15만원)이
 * 공고에 없는 월세를 지어내 보이지 않게 하기 위함이다.
 */
export function depositPlanHref(
  terms: RentalTerms | null | undefined,
  category?: string | null,
  rate?: number | null,
): string {
  if (!terms) return "";
  const deposit = Number(terms.depositMin);
  if (!Number.isFinite(deposit) || deposit <= 0) return "";
  const params = new URLSearchParams({ deposit: String(Math.floor(deposit)), monthly: "0" });
  if (category) params.set("cat", category);
  const percent = Number(rate);
  if (Number.isFinite(percent) && percent > 0 && percent <= 20) params.set("rate", String(percent));
  return `/calculator/deposit?${params.toString()}`;
}

/**
 * 공고문의 전환 이율(%) — 해설(guide.rent.conversion) 문장에서 읽는다.
 *
 * 예) "(증액 전환이율) 연 6%" → 6 · "전환시 이율 6%, … 3.5%" → 6 · "(감액 전환이율) 연 3.5%" → 3.5
 * 증액(월세를 낮추는 쪽)이 적혀 있으면 그 값을 먼저 쓴다 — 계산기 기본 모드(toMonthly)가 그 방향이다.
 * 이율이 없으면 null (계산기 기본값을 그대로 두고, 값을 지어내지 않는다).
 */
export function conversionRate(rent?: { conversion?: string } | null): number | null {
  const text = String(rent?.conversion ?? "");
  if (!text) return null;
  const rateOk = (value: number) => Number.isFinite(value) && value > 0 && value <= 20;
  const raise = text.match(/증액[^0-9%]{0,12}(\d{1,2}(?:\.\d{1,2})?)\s*%/);
  if (raise) {
    const value = Number(raise[1]);
    if (rateOk(value)) return value;
  }
  // 2026-12-25 sh:315491 — SH 는 `전환요율`(요율) 표기이고 방향별 이율이 다르다(월세→보증금 6.7%, 보증금→월세 2.5%).
  //   계산기 기본 모드(toMonthly · 보증금 올려 월세 낮추기)에 맞는 보증금→월세 이율을 먼저 고른다.
  if (text.includes("전환요율")) {
    const toMonthly = text.match(
      /보증금[^0-9%]{0,12}월\s*임대료로\s*전환[^0-9%]{0,20}?전환\s*(?:이율|요율)[^0-9%]{0,8}(\d{1,2}(?:\.\d{1,2})?)\s*%/,
    );
    if (toMonthly) {
      const value = Number(toMonthly[1]);
      if (rateOk(value)) return value;
    }
  }
  // "전환이율은 연 6%" 처럼 전환이율 뒤에 조사가 붙은 문장 — 2026-12-23 lh:…1186
  // 2026-12-25 — `전환요율 : 연 6.7%` 도 같은 자리로 읽는다
  const stated = text.match(/전환\s*(?:이율|요율)[^0-9%]{0,8}(\d{1,2}(?:\.\d{1,2})?)\s*%/);
  if (stated) {
    const value = Number(stated[1]);
    if (rateOk(value)) return value;
  }
  for (const match of text.matchAll(/(\d{1,2}(?:\.\d{1,2})?)\s*%/g)) {
    const value = Number(match[1]);
    if (rateOk(value)) return value;
  }
  return null;
}

// ── 글자로 적힌 금액 → 원 ─────────────────────────────────
/** "1억 3,000만원" · "238만원" · "2,469,000원" → 원 (읽지 못하면 null) */
export function wonValue(raw?: string | null): number | null {
  const text = String(raw ?? "");
  if (!text) return null;
  const num = (value: string) => Number(value.replace(/,/g, "")) || 0;
  let total = 0;
  let found = false;
  const eok = text.match(/([\d,]+)\s*억/);
  if (eok) {
    total += num(eok[1]) * 100_000_000;
    found = true;
  }
  const man = text.match(/([\d,]+)\s*만/);
  if (man) {
    total += num(man[1]) * 10_000;
    found = true;
  }
  if (!found) {
    const won = text.match(/([\d,]+)\s*원/);
    if (won) {
      total = num(won[1]);
      found = true;
    }
  } else {
    // `1만 5,000원` — 만 단위 뒤에 붙은 원 단위를 더한다(2026-12-20 lh:…1154·1186)
    const rest = text.replace(/([\d,]+)\s*억/g, "").replace(/([\d,]+)\s*만/g, "");
    const won = rest.match(/([\d,]+)\s*원/);
    if (won) total += num(won[1]);
  }
  return found && total > 0 ? total : null;
}

/** "238만원 ~ 1,700만원" → [23800000, 17000000] — 한쪽만 있으면 둘레 같은 값 */
function wonRange(raw?: string | null): [number | null, number | null] {
  const text = String(raw ?? "").trim();
  if (!text) return [null, null];
  const parts = text.split(/[~∼\-–]/).map((part) => part.trim()).filter(Boolean);
  const values = parts.map(wonValue).filter((v): v is number => v !== null);
  if (values.length === 0) return [null, null];
  if (values.length === 1) return [values[0], values[0]];
  return [Math.min(values[0], values[1]), Math.max(values[0], values[1])];
}

/**
 * 상호전환 **예시**로 적힌 금액 조합인가 — 매입임대 공고문은 임대조건 대신 전환 예시를 적는다.
 *
 * 예) "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소" / "… 300만원 낮출 경우 8,750원 증가"
 * 파이프라인의 규칙 파서는 이제 이 금액을 임대조건으로 읽지 않지만(2026-12-14 is_example_amount),
 * 그 전에 만들어진 해설(guide.rent)에는 "300만원 / 1만원"이 남아 있다(lh:…1105·1156·1157 — 12-14 에
 * 금액 칸을 NULL 로 초기화해도 해설은 지워지지 않았다). DB 금액 칸이 비면 화면·구조화 데이터가
 * 그 예시를 임대조건으로 보여 주므로, 읽는 쪽에서 한 번 더 막는다 (2026-12-15).
 *
 * 2026-12-15 (2): 월임대료 칸이 **비어 있을 때도** 예시로 본다 — `lh:…1157` 은 해설에 "보증금 300만원"만
 * 남고(전세형이라 월임대료를 적지 않았다) 짝 규칙을 빠져나가, 임대조건 표에 "임대보증금 300만원"이
 * 그대로 나갔다. 공고문의 그 300만원은 예시("…추가 납부할 경우 월임대료 15,000원 감소")에만 있다.
 * 다만 월임대료가 없는 300만원이 실제 임대조건일 수도 있어(일반 매입임대 등), 부르는 쪽이
 * `allowMissingMonthly` 로 "해설 글자를 읽는 자리"임을 밝힐 때만 적용한다.
 */
const TRANSITION_EXAMPLE_DEPOSIT = 3_000_000;
/** 예시의 월임대료 증감액 — 15,000원(증액 6%)·8,750원(감액 3.5%)과 해설이 '1만원'으로 줄여 적은 값 */
const TRANSITION_EXAMPLE_RENTS = [8_750, 10_000, 15_000];
/**
 * 2026-12-20 lh:…1154·1186 — 매입임대 공고문의 임대보증금은 1순위 100만원·2·3순위 200만원이고
 * 월임대료는 '시중 시세 40~50%(주택별 별도)'다. 같은 공고문의 전환 예시
 * "임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소" 의 15,000원이 월세 칸에 굳어
 * (보증금 100만원~200만원, 월 1만 5,000원) 카드·JSON-LD·계산기 딥링크까지 나갔다.
 * 보증금이 100·200만원 조합이고 월임대료가 15,000원 하나면 그 전환 예시로 본다.
 * (100만~200만원 / 월 1만원 은 실제 임대조건으로 보는 기존 테스트와 엇갈리지 않게 15,000원만 본다)
 */
const TRANSITION_EXAMPLE_RANK_DEPOSITS = [1_000_000, 2_000_000];
const TRANSITION_EXAMPLE_RANK_RENTS = [15_000];

// ── 첨부 문맥으로 거르는 전환 예시 월세 (2026-12-21 lh:…1150) ────────────────
// 매입임대 공고문은 실제 월세 대신 전환 **예시**를 적는다.
//   "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소"
// lh:…1150 은 보증금 60만원 + 월 15,000원이었는데, 15,000원은 이 예시 문장에만 나오는 금액이고
// 실제 월세는 "시중 시세 40% 수준(주택별 별도)"다. 보증금 60만원/월 1만원 같은 실제 임대조건과
// 숫자 조합이 겹치므로, **그 금액이 예시 문장에만 등장하는지**를 글 문맥에서 확인한다.
// 파이프라인(normalize.py `is_transition_example_rent_in_text`)과 같은 규칙이다.
const CONTEXT_CHANGE_VERB = /(?:더\s*내면|추가\s*납부|낮출\s*경우|낮추면|올리면|올릴\s*경우|증액|감액|전환)/;
const CONTEXT_CHANGE_DIR = /(?:감소|증가|줄어|늘어|줄고|늘고|낮아|높아)/;
const CONTEXT_MONTHLY = /(?:월\s*임대료|월\s*세)/;
const CONTEXT_DEPOSIT_OR_EXAMPLE = /(?:임대\s*)?보증금|예시|☞/;
const CONTEXT_WON_TOKEN = /(?:\d[\d,]*\s*억\s*)?(?:\d[\d,]*\s*만\s*)?(?:\d[\d,]*\s*)?원/g;

function isTransitionRentSentence(sentence: string): boolean {
  return (
    CONTEXT_CHANGE_VERB.test(sentence) &&
    CONTEXT_CHANGE_DIR.test(sentence) &&
    CONTEXT_MONTHLY.test(sentence) &&
    CONTEXT_DEPOSIT_OR_EXAMPLE.test(sentence)
  );
}

/**
 * 월세 금액이 **전환 예시 문장에만** 등장하는가 — 첨부·해설 글 문맥 판정.
 * 문장 중 하나라도 전환 예시가 아니면(실제 임대조건을 적은 문장이면) false.
 */
export function isTransitionExampleRentInText(amount: number | null | undefined, context?: string | null): boolean {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0 || !context) return false;
  const sentences = String(context)
    .split(/\n+/)
    .flatMap((line) => line.split(/(?<=[.?!])\s+/))
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  let seen = false;
  for (const sentence of sentences) {
    const values: number[] = [];
    for (const match of sentence.matchAll(CONTEXT_WON_TOKEN)) {
      const parsed = wonValue(match[0]);
      if (parsed !== null) values.push(parsed);
    }
    if (!values.includes(value)) continue;
    seen = true;
    if (!isTransitionRentSentence(sentence)) return false;
  }
  return seen;
}

/** 해설(guide)의 임대조건 글을 문맥 판정에 넘길 한 덩이로 — guide.rent 의 설명 문장들 */
export function rentGuideContext(guide: unknown): string {
  const rent = (guide as { rent?: { deposit?: string; monthly?: string; conversion?: string; note?: string } } | null)
    ?.rent;
  if (!rent) return "";
  return [rent.conversion, rent.monthly, rent.deposit, rent.note]
    .filter((value): value is string => typeof value === "string" && !!value.trim())
    .join(" ");
}

export function isTransitionExampleRent(
  rent?: { deposit?: string; monthly?: string } | null,
  options?: { allowMissingMonthly?: boolean; context?: string | null },
): boolean {
  if (!rent) return false;
  const [depositMin, depositMax] = wonRange(rent.deposit);
  const [rentMin, rentMax] = wonRange(rent.monthly);
  let numeric = false;
  if (depositMin === TRANSITION_EXAMPLE_DEPOSIT && depositMax === TRANSITION_EXAMPLE_DEPOSIT) {
    // 월임대료 칸이 빈 경우 — 해설을 읽는 자리에서만 예시로 본다 (1157)
    if (rentMin === null) numeric = options?.allowMissingMonthly === true;
    else numeric = rentMin === rentMax && TRANSITION_EXAMPLE_RENTS.includes(rentMin);
  } else {
    const rankDeposit =
      depositMin !== null &&
      depositMax !== null &&
      TRANSITION_EXAMPLE_RANK_DEPOSITS.includes(depositMin) &&
      TRANSITION_EXAMPLE_RANK_DEPOSITS.includes(depositMax);
    numeric = rankDeposit && rentMin !== null && rentMin === rentMax && TRANSITION_EXAMPLE_RANK_RENTS.includes(rentMin);
  }
  if (numeric) return true;
  // 첨부 문맥 — 그 월세 금액이 전환 예시 문장에만 나오면 예시다 (lh:…1150 보증금 60만원 + 월 15,000원)
  return rentMin !== null && rentMin === rentMax && isTransitionExampleRentInText(rentMin, options?.context);
}

/** 숫자(DB 칸)로 들어온 임대조건이 상호전환 예시 조합인가 — 월세 칸을 비우는 판정 */
export function isTransitionExampleTerms(
  terms?: RentalTerms | null,
  options?: { context?: string | null },
): boolean {
  if (!terms) return false;
  const depositMin = terms.depositMin ?? null;
  const depositMax = terms.depositMax ?? terms.depositMin ?? null;
  const rentMin = terms.rentMin ?? null;
  const rentMax = terms.rentMax ?? terms.rentMin ?? null;
  if (rentMin === null) return false;
  if (depositMin === TRANSITION_EXAMPLE_DEPOSIT && depositMax === TRANSITION_EXAMPLE_DEPOSIT) {
    if (rentMin === rentMax && TRANSITION_EXAMPLE_RENTS.includes(rentMin)) return true;
  } else {
    const rankDeposit =
      depositMin !== null &&
      depositMax !== null &&
      TRANSITION_EXAMPLE_RANK_DEPOSITS.includes(depositMin) &&
      TRANSITION_EXAMPLE_RANK_DEPOSITS.includes(depositMax);
    if (rankDeposit && rentMin === rentMax && TRANSITION_EXAMPLE_RANK_RENTS.includes(rentMin)) return true;
  }
  return rentMin === rentMax && isTransitionExampleRentInText(rentMin, options?.context);
}

/** 임대조건이 전환 예시 조합이면 월세 칸을 비운다 (DB 교정 전에도 화면·JSON-LD·딥링크가 맞게) */
export function dropTransitionExampleTerms(
  terms?: RentalTerms | null,
  options?: { context?: string | null },
): RentalTerms {
  if (!terms) return {};
  if (!isTransitionExampleTerms(terms, options)) return terms;
  const out: RentalTerms = {};
  if (terms.depositMin !== null && terms.depositMin !== undefined) out.depositMin = terms.depositMin;
  if (terms.depositMax !== null && terms.depositMax !== undefined) out.depositMax = terms.depositMax;
  return out;
}

/** 매입·전세임대 공고인가 — 상호전환 예시문이 붙는 유형 (유형을 모르면 보수적으로 적용) */
function isPurchaseLeaseCategory(category?: string | null): boolean {
  return !category || category.includes("매입");
}

/**
 * 공고문에서 뽑은 `guide.rent` 글자 → 같은 모양의 숫자.
 *
 * 파이프라인이 표를 못 읽어 DB 금액 칸(`deposit_min`…)이 빈 공고가 있다. 그래도 해설의
 * `guide.rent`에는 공고문 표에서 옮겨 적은 값이 있어서(2026-12-06 `lh:2015122300021166`),
 * 카드·JSON-LD·계산기 프리필은 그 값을 쓴다. 금액다운 크기가 아니면 버린다(추측 금지).
 *
 * 2026-12-15: `category` 를 주면 매입임대의 **상호전환 예시 금액**(300만원 / 1만원)은 버린다 —
 * 1105·1156·1157 의 '임대조건' 표에 그 예시가 임대조건처럼 나가, DB 칸이 빈 글에서 "공고문 확인"이어야
 * 할 자리가 틀린 금액이 됐다.
 */
export function termsFromGuideRent(
  rent?: { deposit?: string; monthly?: string } | null,
  options?: { category?: string | null; context?: string | null },
): RentalTerms {
  if (!rent) return {};
  // 해설(guide.rent)은 AI 가 공고문을 줄여 적은 글이라, 매입임대에서 보증금 300만원만 덩그러니 남으면
  // 그건 전환 예시를 옮겨 적은 것이다(1157 — 실제 임대조건은 "주택별로 계약 안내 시").
  if (
    isPurchaseLeaseCategory(options?.category) &&
    isTransitionExampleRent(rent, { allowMissingMonthly: true, context: options?.context })
  )
    return {};
  const [depositMin, depositMax] = wonRange(rent.deposit);
  const [rentMin, rentMax] = wonRange(rent.monthly);
  const depositOk = (v: number | null) => (v !== null && v >= 100_000 && v <= 2_000_000_000 ? v : null);
  const rentOk = (v: number | null) => (v !== null && v >= 1_000 && v <= 5_000_000 ? v : null);
  const terms: RentalTerms = {
    depositMin: depositOk(depositMin),
    depositMax: depositOk(depositMax),
    rentMin: rentOk(rentMin),
    rentMax: rentOk(rentMax),
  };
  return Object.fromEntries(Object.entries(terms).filter(([, v]) => v !== null)) as RentalTerms;
}

/**
 * 본문 첫 줄이 상호전환 **예시** 금액으로 시작하면 그 금액 구절을 걷어 낸다 — 매입·전세임대에서
 * 임대조건을 읽지 못한 글만.
 *
 * 2차 가공 본문은 `card_summary`(보증금·대상·마감)로 만든 한 줄이라, 금액을 NULL 로 비우기 전에
 * 만들어진 글은 "보증금 300만원 · 신혼부부, 한부모가족 대상 · 12월 16일까지 접수"로 남아 있다
 * (lh:…1105·1156·1157). 임대조건 표·JSON-LD 를 막아도 이 줄이 그대로 보이면 같은 오해가 남는다.
 *
 * 확정 금액(DB 칸)이 있는 글은 건드리지 않는다 — 그 값은 파이프라인이 공고문 표에서 읽은 값이다.
 * 걷어 내는 것은 "보증금 300만원" 처럼 예시 금액 한 덩이(와 바로 뒤의 예시 월세)뿐이고,
 * 첫 줄이 그것으로 시작하지 않으면 본문을 그대로 돌려준다.
 */
export function stripTransitionExampleLead(
  html?: string | null,
  options?: { category?: string | null; hasTerms?: boolean },
): string | null {
  const source = String(html ?? "");
  if (!source) return null;
  if (options?.hasTerms) return source;
  if (!isPurchaseLeaseCategory(options?.category)) return source;
  // 본문이 한 문단짜리 한 줄일 때만 (2차 가공 요약). 여러 문단 본문은 손대지 않는다.
  const match = source.match(/^(\s*<p[^>]*>)([\s\S]*?)(<\/p>\s*)$/);
  if (!match) return source;
  const isExampleAmount = (segment: string) => {
    const [lo, hi] = wonRange(segment);
    return lo !== null && lo === hi && (lo === TRANSITION_EXAMPLE_DEPOSIT || TRANSITION_EXAMPLE_RENTS.includes(lo));
  };
  const segments = match[2].split(/\s*·\s*/);
  let cut = 0;
  while (cut < segments.length && isExampleAmount(segments[cut])) cut += 1;
  if (cut === 0) return source;
  const rest = segments.slice(cut).join(" · ").trim();
  return rest ? `${match[1]}${rest}${match[3]}` : null;
}

/**
 * 문장 하나가 상호전환 **예시**를 옮겨 적은 것인가 (2026-12-15).
 *
 * 2차 가공이 쓴 '놓치기 쉬운 점'에 "…전환 이율은 연 6%입니다. 300만원을 더 내면 월 15,000원이
 * 줄어듭니다."가 붙어, 상세 확인 포인트가 전환 예시 금액으로 끝나던 글이 있었다(lh:…1154·1186).
 * 그 예시는 매입·전세임대 공고문의 상호전환 예시(300만원 ↔ 15,000원/8,750원)라 실제 임대조건으로
 * 읽히면 안 된다 — 금액·전환 동사·예시 금액이 **한 문장에 같이** 있을 때만 예시로 본다.
 * (금액만으로 판정하지 않는다 — "보증금 300만원 이하인 주택" 같은 실제 조건 문장이 흔하다.)
 */
const EXAMPLE_DEPOSIT_TEXT = /300\s*만\s*원|3,000,000\s*원/;
const EXAMPLE_RENT_TEXT = /(?:15,000|8,750|1\s*만)\s*원/;
const TRANSITION_VERB = /(?:더\s*내면|추가\s*납부|낮출\s*경우|낮추면|올리면|올릴\s*경우|전환)/;

export function isTransitionExampleSentence(sentence: string): boolean {
  const text = String(sentence ?? "");
  return EXAMPLE_DEPOSIT_TEXT.test(text) && EXAMPLE_RENT_TEXT.test(text) && TRANSITION_VERB.test(text);
}

/**
 * 글에서 상호전환 예시 문장만 걷어 낸다 — 확인 포인트(함정·놓치기 쉬운 점)에 쓴다.
 * 예시를 빼고 아무것도 남지 않으면 빈 문자열이고, 부르는 쪽이 그 항목을 숨긴다.
 */
export function stripTransitionExampleSentences(text?: string | null): string {
  const source = String(text ?? "").trim();
  if (!source) return "";
  const parts = splitSentences(source);
  if (!parts.length) return source;
  const kept = parts.filter((part) => !isTransitionExampleSentence(part));
  // 손댈 문장이 없으면 원문 그대로 — 공백 고침으로 다른 글을 바꾸지 않는다
  if (kept.length === parts.length) return source;
  return kept.join(" ").replace(/\s+/g, " ").trim();
}

/** 여러 출처를 칸별로 합친다 — 앞의 값이 있으면 그 값을, 없으면 뒤의 값을 쓴다 */
export function mergeTerms(...sources: (RentalTerms | null | undefined)[]): RentalTerms {
  const out: RentalTerms = {};
  for (const key of ["depositMin", "depositMax", "rentMin", "rentMax"] as const) {
    for (const source of sources) {
      const value = source?.[key];
      if (value !== null && value !== undefined) {
        out[key] = value;
        break;
      }
    }
  }
  return out;
}
