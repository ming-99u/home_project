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
 */
export function calculatorHref(terms: RentalTerms | null | undefined, category?: string | null): string {
  if (!terms) return "";
  const deposit = Number(terms.depositMin);
  const monthly = Number(terms.rentMin);
  if (!Number.isFinite(deposit) || deposit <= 0 || !Number.isFinite(monthly) || monthly < 0) return "";
  const params = new URLSearchParams({
    deposit: String(Math.floor(deposit)),
    monthly: String(Math.floor(monthly)),
  });
  if (category) params.set("cat", category);
  return `/calculator/deposit?${params.toString()}`;
}
