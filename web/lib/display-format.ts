/**
 * 원문에서 뽑은 값의 **화면 표기 다듬기** — DB에 이미 들어간 해설도 함께 고쳐 보이게 한다.
 *
 * 2026-12-04 이용자 체험 보고서에서 나온 두 가지
 *  1) `자산 총자산 계층별 24,500만원 ~ 24,500 만원 이하` · `자동차 4,542만원 ~ 4,542 만원`
 *     — 같은 값을 띄어쓰기만 달리 적은 원문 두 줄을 범위로 합쳐 놓은 표기
 *  2) `입주 예정 2022.02` · `2018.04` · `2011.04`
 *     — 2026년 모집 공고에 실린 옛 예시·사업준공일이 입주 예정일 칸으로 들어온 값
 *
 * 파이프라인(`pipeline/src/home_data/refine.py`)도 같은 규칙으로 새로 뽑는 값을 고치지만,
 * 이미 저장된 해설은 다시 수집하기 전까지 남으므로 화면에서도 한 번 더 다듬는다.
 */

/** '24,500 만원' → '24,500만원' — 숫자와 단위 사이 공백만 없앤다('3억 4,500만원'의 억 뒤 공백은 둔다) */
export function tidyUnitSpacing(value: string): string {
  return String(value ?? "")
    .replace(/\s+(?=[억만천원])/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** 금액 표기 → 원 단위 숫자. 읽을 수 없으면 null (파이프라인 normalize.won 과 같은 규칙) */
export function wonValue(value: string): number | null {
  const text = String(value ?? "").replace(/\s+/g, "");
  if (!text) return null;
  const eok = text.match(/(\d+)억(?:([\d,]+)만?)?/);
  if (eok) {
    const man = eok[2] ? Number(eok[2].replace(/,/g, "")) : 0;
    return Number(eok[1]) * 100_000_000 + man * 10_000;
  }
  const man = text.match(/([\d,]+)만/);
  if (man) return Number(man[1].replace(/,/g, "")) * 10_000;
  const only = text.match(/([\d,]{3,})/);
  if (only) {
    const digits = only[1].replace(/,/g, "");
    if (digits.length >= 5) return Number(digits);
  }
  return null;
}

/**
 * 같은 값 범위를 단일 값으로 — `24,500만원 ~ 24,500 만원 이하` → `24,500만원 이하`
 * (범위가 실제로 다르면 `1억 800만원 ~ 3억 4,500만원` 처럼 그대로 둔다)
 */
export function tidyAmountText(value: string): string {
  const text = tidyUnitSpacing(value);
  const parts = text.split(/\s*~\s*/);
  if (parts.length !== 2) return text;
  const [rawLeft, rawRight] = parts;
  const right = rawRight.replace(/\s*이하$/, "").trim();
  const left = rawLeft.trim();
  const a = wonValue(left);
  const b = wonValue(right);
  if (a === null || b === null || a !== b) return text;
  // 앞에 붙은 '계층별' 은 값이 하나가 되면 필요 없다
  const single = left.replace(/계층별\s*/, "");
  return /\s*이하$/.test(rawRight) ? `${single} 이하` : single;
}

/** 값에 적힌 4자리 연도들 */
function yearsOf(value: string): number[] {
  return [...String(value ?? "").matchAll(/(?:19|20)\d{2}/g)].map((match) => Number(match[0]));
}

/**
 * 명백히 과거인 입주 예정일인가 — 공고 기준일(접수·마감·확인일)의 연도보다 앞선 연도만 적힌 값.
 * 연도를 못 읽는 값('입주 시기 미정')은 과거로 보지 않는다.
 */
export function isPastMoveIn(value: string, referenceDate?: string | null): boolean {
  const years = yearsOf(value);
  if (years.length === 0) return false;
  // 기준일을 모르면(false 로 두고) 그대로 보여 준다 — 애꿎은 과거 공고의 일정을 숨기지 않게
  const reference = yearsOf(String(referenceDate ?? ""))[0];
  if (reference === undefined) return false;
  return Math.max(...years) < reference;
}
