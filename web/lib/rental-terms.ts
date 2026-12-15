/**
 * 임대조건 표기 — AI 에이전트·구조화 데이터가 읽을 수 있게 보증금·월세를 짧은 글로 만든다.
 *
 * 지금까지 목록 카드·llms.txt 는 DB 의 `amount`("보증금 1,944만원~3,194만원 · 월 14만원~21만원")를
 * 그대로 썼다. 그 칸이 비어 있는 공고(2026-12-05 기준 7/34)는 숫자(deposit_min…)만 있어 아무것도 못 보여 줬다.
 * 여기서 숫자 → 짧은 표기로 한 번만 만들어 llms.txt·JSON-LD 가 같은 말을 쓰게 한다.
 *
 * 표기 규칙은 pipeline/src/home_data/sources/base.py 의 `krw_text` 와 같다(내림).
 *   39,000,000 → "3,900만원" · 100,800,000 → "1억 80만원"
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

/** 39,000,000 → "3,900만원" (파이프라인 krw_text 와 같은 규칙 — 만원 미만은 버린다) */
export function wonLabel(value?: number | null): string {
  const won = Number(value);
  if (!Number.isFinite(won) || won <= 0) return "";
  if (won >= 100_000_000) {
    const eok = Math.floor(won / 100_000_000);
    const man = Math.floor((won % 100_000_000) / 10_000);
    return man ? `${eok}억 ${comma(man)}만원` : `${eok}억원`;
  }
  const man = Math.floor(won / 10_000);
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
 * 예) "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소"
 * 파이프라인의 규칙 파서는 이제 이 금액을 임대조건으로 읽지 않지만(2026-12-14 is_example_amount),
 * 그 전에 만들어진 해설(guide.rent)에는 "300만원 / 1만원"이 남아 있다(lh:…1105·1156·1157 — 12-14 에
 * 금액 칸을 NULL 로 초기화해도 해설은 지워지지 않았다). DB 금액 칸이 비면 화면·구조화 데이터가
 * 그 예시를 임대조건으로 보여 주므로, 읽는 쪽에서 한 번 더 막는다 (2026-12-15).
 */
const TRANSITION_EXAMPLE_DEPOSIT = 3_000_000;
const TRANSITION_EXAMPLE_RENTS = [10_000, 15_000];

export function isTransitionExampleRent(rent?: { deposit?: string; monthly?: string } | null): boolean {
  if (!rent) return false;
  const [depositMin, depositMax] = wonRange(rent.deposit);
  if (depositMin !== TRANSITION_EXAMPLE_DEPOSIT || depositMax !== TRANSITION_EXAMPLE_DEPOSIT) return false;
  const [rentMin, rentMax] = wonRange(rent.monthly);
  if (rentMin === null || rentMin !== rentMax) return false;
  return TRANSITION_EXAMPLE_RENTS.includes(rentMin);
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
  options?: { category?: string | null },
): RentalTerms {
  if (!rent) return {};
  if (isPurchaseLeaseCategory(options?.category) && isTransitionExampleRent(rent)) return {};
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
