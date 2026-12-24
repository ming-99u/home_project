/**
 * 계산기 주소의 쿼리 → 입력칸 초기값.
 *
 * 왜 필요한가: 공고 상세·게시판·AI 답변에서 "이 조건이면 얼마인지" 계산기로 바로 보내려면
 * 주소에 값이 실려야 한다. 예) /calculator/deposit?deposit=200000000&monthly=150000&move=10000000
 *
 * 규칙
 *  - 모르는 값·모양이 다른 값은 버리고 화면 기본값을 쓴다 (0원·음수·문자 섞인 금액으로 계산기를 깨뜨리지 않는다).
 *    단, monthly=0 은 '월세 없음'이라는 뜻이다 — 버리면 화면 기본값 150,000원으로 덮여 엉뚱한 계산이 된다
 *    (2026-12-24 lh:…1234·1235 매입임대 딥링크).
 *  - 금액은 숫자만 남기고 1조원을 넘으면 오타로 본다.
 *  - 전환이율은 0보다 크고 20% 이하만 받는다(연 이율).
 *  - 유형(cat)은 DB category 값과 같은 낱말만 받는다.
 *  - 이 파일은 화면과 테스트가 같이 쓰는 순수 함수만 둔다.
 */
import { CATEGORIES } from "./constants";

export type CalcSearchParams = Record<string, string | string[] | undefined>;

/** 1조원 — 이보다 큰 금액은 오타로 보고 버린다 */
const MAX_WON = 1_000_000_000_000;

/** 같은 키가 여러 번 오면 첫 값만 (Next 는 배열로 준다) */
function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const comma = (digits: string) => (digits ? Number(digits).toLocaleString("ko-KR") : "");

/** 금액 파라미터 → "12,000,000" 모양. 없거나 0·음수·너무 크면 undefined (allowZero 면 0 → "0") */
export function wonParam(
  value: string | string[] | undefined,
  options?: { allowZero?: boolean },
): string | undefined {
  const raw = first(value);
  if (raw === undefined) return undefined;
  // 음수·소수는 금액이 아니다 ("-100" → 100 으로 읽지 않는다)
  if (/[^0-9,\s]/.test(raw)) return undefined;
  const digits = raw.replace(/[^0-9]/g, "");
  if (!digits) return undefined;
  const number = Number(digits);
  if (!Number.isFinite(number) || number < 0 || number > MAX_WON) return undefined;
  if (number === 0 && !options?.allowZero) return undefined;
  return comma(String(number));
}

/** 비율 파라미터 — 0 초과 20 이하만 */
export function rateParam(value: string | string[] | undefined): string | undefined {
  const raw = first(value)?.replace(",", ".").trim();
  if (!raw || !/^\d{1,2}(\.\d{1,2})?$/.test(raw)) return undefined;
  const number = Number(raw);
  if (!(number > 0) || number > 20) return undefined;
  return String(number);
}

/** 유형 파라미터 — DB category 와 같은 낱말만 */
export function categoryParam(value: string | string[] | undefined): string | undefined {
  const raw = first(value)?.trim();
  return raw && (CATEGORIES as readonly string[]).includes(raw) ? raw : undefined;
}

export interface DepositInitial {
  deposit?: string;
  monthly?: string;
  move?: string;
  rate?: string;
  limit?: string;
  mode?: "toMonthly" | "toDeposit";
  category?: string;
}

/**
 * 보증금 ↔ 월세 계산기 초기값.
 *  deposit  현재 임대보증금 (원)
 *  monthly  현재 월임대료 (원, 0 가능)
 *  move     올릴 보증금 / 낮출 월세 (원)
 *  rate     전환 연이율 (%)
 *  limit    전환 한도 (원)
 *  mode     toMonthly(보증금 올리고 월세 낮추기) · toDeposit(월세 낮추고 보증금 올리기)
 *  cat      공급 유형 — 결과 아래에 보여 줄 모집 중 공고를 고른다
 */
export function parseDepositParams(params: CalcSearchParams | undefined): DepositInitial {
  const p = params ?? {};
  const mode = first(p.mode);
  const initial: DepositInitial = {
    deposit: wonParam(p.deposit),
    // 월세는 0을 허용한다 — `monthly=0` 딥링크(월세 없는 공고)가 기본값 150,000원으로 바뀌지 않게
    monthly: wonParam(p.monthly, { allowZero: true }),
    move: wonParam(p.move),
    rate: rateParam(p.rate),
    limit: wonParam(p.limit),
    category: categoryParam(p.cat),
  };
  if (mode === "toMonthly" || mode === "toDeposit") initial.mode = mode;
  return Object.fromEntries(Object.entries(initial).filter(([, value]) => value !== undefined)) as DepositInitial;
}

export interface EligibilityInitial {
  household?: string;
  income?: string;
  asset?: string;
  vehicle?: string;
  category?: string;
}

/**
 * 소득·자산 자격 체크기 초기값.
 *  household  가구원 수 (1~7)
 *  income     월평균소득 (세전, 원)
 *  asset      총자산 (원)
 *  vehicle    자동차가액 (원, 없으면 0)
 *  cat        공급 유형 — 결과 아래에 보여 줄 모집 중 공고를 고른다
 */
export function parseEligibilityParams(params: CalcSearchParams | undefined): EligibilityInitial {
  const p = params ?? {};
  const rawHousehold = first(p.household)?.trim();
  const household =
    rawHousehold && /^[1-7]$/.test(rawHousehold) ? rawHousehold : undefined;
  const initial: EligibilityInitial = {
    household,
    income: wonParam(p.income),
    asset: wonParam(p.asset),
    vehicle: wonParam(p.vehicle) ?? (first(p.vehicle) === "0" ? "0" : undefined),
    category: categoryParam(p.cat),
  };
  return Object.fromEntries(Object.entries(initial).filter(([, value]) => value !== undefined)) as EligibilityInitial;
}

/**
 * `URLSearchParams` → `CalcSearchParams`.
 *
 * 화면은 주소를 브라우저에서 직접 읽는다(`app/useUrlParams.ts`). `useSearchParams` 는 정적 페이지에서
 * 그 트리를 클라이언트에서만 그려 서버 HTML 에서 계산기를 떼어 내므로 쓰지 않는다.
 * 여러 번 온 키(`?cat=a&cat=b`)는 첫 값만 쓰는 규칙이 이미 있으니 첫 값만 담는다.
 */
export function queryRecord(params: URLSearchParams): CalcSearchParams {
  const out: CalcSearchParams = {};
  for (const [key, value] of params.entries()) {
    if (key in out) continue;
    out[key] = value;
  }
  return out;
}
