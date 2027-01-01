/**
 * 마감일 계산 — 찜 목록 정렬과 마감 임박 알림(D-7, D-1)에 쓴다.
 * 서버(크론)와 브라우저 모두에서 쓰므로 외부 의존성 없이 작성한다.
 */

const DATE_RE = /(\d{4})[-.](\d{1,2})[-.](\d{1,2})/g;
/** 실제 공고 날짜로 볼 수 있는 해 — 9999.01.01 같은 자리표시는 마감일이 아니다 */
const MIN_YEAR = 2000;
const MAX_YEAR_AHEAD = 5;

function plausible(year: number, now: Date = new Date()): boolean {
  const kstYear = Number(new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 4));
  return year >= MIN_YEAR && year <= kstYear + MAX_YEAR_AHEAD;
}

/**
 * 실제 공고에 쓰일 수 있는 연도인가 — 2000 ~ 올해(KST)+5.
 *   공고 일정 칸(`RentalFacts`)이 `9999.01.01` 같은 자리표시를 걸러 낼 때도 같은 기준을 쓴다.
 */
export function isPlausibleYear(year: number, now: Date = new Date()): boolean {
  return plausible(year, now);
}

/**
 * 마감 날짜(YYYY-MM-DD). apply_end 가 있으면 그 값, 없으면 마감 문구의 마지막 날짜.
 *   "2026-11-02 ~ 2026-11-22" → "2026-11-22", "상시" → null
 *
 * 2026-12-07: LH 공고에 자리표시로 들어온 `9999-01-01` 이 마감일처럼 쓰여 D-day 가 9,999 로 계산됐다.
 * 해가 2000~올해+5 밖이면 날짜로 보지 않는다.
 */
export function deadlineEnd(applicationEnd?: string | null, deadlineText?: string | null): string | null {
  if (applicationEnd && /^\d{4}-\d{2}-\d{2}/.test(applicationEnd)) {
    const year = Number(applicationEnd.slice(0, 4));
    if (plausible(year)) return applicationEnd.slice(0, 10);
  }
  if (!deadlineText || deadlineText.includes("상시")) return null;
  const all = Array.from(deadlineText.matchAll(DATE_RE)).filter((m) => plausible(Number(m[1])));
  const last = all[all.length - 1];
  if (!last) return null;
  return `${last[1]}-${last[2].padStart(2, "0")}-${last[3].padStart(2, "0")}`;
}

/**
 * UTC 시각(ISO 8601) → 한국 날짜(YYYY-MM-DD).
 *
 * 2026-12-06: DB의 collected_at 은 UTC 로 쌓이는데 화면에서 앞 10자만 잘라 쓰면, 매일 06:30 KST(21:30 UTC 전날)
 * 수집분이 전날 날짜로 보인다(계산기 '최근 공고 확인일'). 한국 날짜로 바꿔 적는다. 값이 없거나 못 읽으면 null.
 */
export function kstDate(iso?: string | null): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10) : null;
  return new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
}

/** 오늘(한국 시간) 기준 남은 날짜. 오늘 마감이면 0, 지났으면 음수 */
export function daysUntil(end: string, now: Date = new Date()): number {
  const kstToday = new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
  const a = Date.UTC(+kstToday.slice(0, 4), +kstToday.slice(5, 7) - 1, +kstToday.slice(8, 10));
  const b = Date.UTC(+end.slice(0, 4), +end.slice(5, 7) - 1, +end.slice(8, 10));
  return Math.round((b - a) / 864e5);
}

/**
 * 마감 문구의 마지막 조각에 "까지"를 붙인다 — "2026-11-02 ~ 2026-11-22" → "11월 22일까지".
 * 원문이 이미 "까지"·"이내"로 끝나면 그대로 둔다. 예전에는 무조건 붙여서
 * "사업 공고일 ~ 예산 소진 시까지까지", "종료일 이후 12개월 이내까지"처럼 겹쳐 나왔다.
 */
export function untilSuffix(text: string): string {
  const raw = text.includes(" ~ ") ? (text.split(" ~ ").pop() ?? "").trim() : text.trim();
  return /(까지|이내)$/.test(raw) ? raw : `${raw}까지`;
}

/**
 * 신청이 끝난 공고인가 — 마감일(apply_end)이 있으면 그 값, 없으면 마감 문구의 마지막 날짜로 본다.
 * 날짜를 못 읽는 상시·기간 미상은 "끝나지 않았다"로 본다(화면에서 빼지 않는다).
 *
 * 2026-12-07: 목록 쿼리는 apply_end 만 보고 거른다(apply_end.is.null 이면 남김). apply_end 없이
 * 마감 문구에만 지난 날짜가 있는 공고가 목록·llms·사이트맵에 남지 않도록, 날짜로 한 번 더 거른다.
 */
export function isPastEnd(
  applicationEnd?: string | null,
  deadlineText?: string | null,
  now: Date = new Date()
): boolean {
  const end = deadlineEnd(applicationEnd, deadlineText);
  return end !== null && daysUntil(end, now) < 0;
}

/** 화면 표시용: D-3, 오늘 마감, 마감됨. 날짜를 못 읽으면 '기간 확인' */
export function dDayLabel(days: number | null): string {
  if (days === null) return "기간 확인";
  if (days < 0) return "마감됨";
  if (days === 0) return "오늘 마감";
  return `D-${days}`;
}

/**
 * 화면용 신청 기간 — "2026-10-02 ~ 2026-11-20" 같은 원문 문자열을
 * "10월 2일 ~ 11월 20일" 로 바꾸고 남은 날(D-13)을 함께 준다.
 *
 * 2026-12-07: 마감일을 못 읽었다고 **"상시 신청 가능"** 이라고 쓰면, 실제로는 7일짜리 접수 기간이 있는
 * 공고(SH 금천 특화형 12/04~12/17)가 언제든 신청되는 것처럼 보인다. 상시는 원문에 '상시'라고 적혀 있을
 * 때만 쓰고, 그 밖에 날짜를 못 읽은 값은 "기간 확인"으로 둔다 — 모르는 것을 있는 것처럼 쓰지 않는다.
 */
export function deadlineDisplay(
  deadlineText?: string | null,
  applicationEnd?: string | null,
  now: Date = new Date()
): { text: string; days: number | null; dday: string; closed: boolean } {
  const end = deadlineEnd(applicationEnd, deadlineText);
  if (!end) {
    const raw = (deadlineText ?? "").trim();
    if (raw.includes("상시")) return { text: "상시 신청 가능", days: null, dday: "상시", closed: false };
    // 원문에 사람이 읽을 말이 있으면 그대로(예: "연초 공고"), 비었거나 기호만 있으면 "기간 확인"
    const meaningful = !!raw && !/^[-~∼·\s.]*$/.test(raw);
    return { text: meaningful ? raw : "기간 확인", days: null, dday: "기간 확인", closed: false };
  }
  const days = daysUntil(end, now);
  const dates = Array.from((deadlineText ?? "").matchAll(DATE_RE)).map((m) => `${+m[2]}월 ${+m[3]}일`);
  // 올해가 아닌 해에 끝나면 연도를 붙인다 — "2월 17일 ~ 2월 16일" 처럼 보이지 않게
  // 2027-01-01: 연도는 **한국 날짜**로 견준다 — 서버(UTC)와 브라우저(KST·해외)가 같은 해를 봐야
  //   SSR 과 하이드레이션이 같은 문장을 쓴다. UTC 2026-12-31 에 렌더된 서버는 "2027년 1월 13일까지",
  //   KST 2027-01-01 인 브라우저는 "1월 13일까지" 로 갈려 React #418 이 났다(lh:…1245·/latest·/open).
  const endYear = +end.slice(0, 4);
  const kstYear = Number(new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 4));
  const endLabel = `${endYear !== kstYear ? `${endYear}년 ` : ""}${+end.slice(5, 7)}월 ${+end.slice(8, 10)}일`;
  const text = dates.length >= 2 ? `${dates[0]} ~ ${endLabel}` : `${endLabel}까지`;
  return { text, days, dday: dDayLabel(days), closed: days < 0 };
}
