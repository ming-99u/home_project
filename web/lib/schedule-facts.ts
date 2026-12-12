/**
 * 상세의 모집 일정 값 정리 — 라벨 접두와 자리표시 날짜를 걷어 낸다.
 *
 * 2026-12-08 라이브(sh-314511): 일정 카드에 `당첨자발표일 : 9999.01.01` 이 그대로 나왔다.
 *   · 공고문 표의 머리글까지 값으로 잡혀 라벨이 함께 들어왔고,
 *   · `9999.01.01` 은 LH·SH 가 "아직 정해지지 않음"을 적는 자리표시 날짜다(마감 계산에서 D-9999 가 되던 값).
 * 파이프라인(pipeline/src/home_data/normalize.py `schedule_value`)도 같은 규칙으로 값을 버리지만,
 * 이미 DB 에 들어간 글은 다시 가공되기 전까지 화면에 남으므로 여기서 한 번 더 거른다.
 */
import { isPlausibleYear } from "./deadline";

/** 값 앞에 남은 표 머리글 — `당첨자발표일 : 9999.01.01` → `9999.01.01` */
const LABEL_PREFIX = /^(?:[가-힣A-Za-z][가-힣A-Za-z·/\s]{1,18})\s*[:：]\s*/;
/** 연도가 붙은 날짜 — 연도가 없는 `12.05` 표기는 그대로 둔다(공고문에 흔하다) */
const FULL_DATE = /(\d{4})\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}/g;
const DATE_TOKEN = /\d{4}\s*[.\-/년]\s*\d{1,2}|\d{1,2}\s*[.월]\s*\d{1,2}\s*일?/;
const DANGLING_SEP = /^\s*[~∼\-–,·]\s*|\s*[~∼\-–,·]\s*$/;
/** 날짜를 걷어 낸 자리에 남는 꼬리 라벨 — `2026.12.05 당첨자발표일 :` */
const TRAILING_LABEL = /\s*[가-힣A-Za-z][가-힣A-Za-z·/\s]{1,18}\s*[:：]\s*$/;

/** 자리표시 연도(9999 등)의 날짜를 값에서 덜어 낸다 — `2026.12.01 ~ 9999.12.31` → `2026.12.01` */
function dropImplausibleDates(text: string, now: Date): string {
  const cleaned = text.replace(FULL_DATE, (match, year: string) =>
    isPlausibleYear(Number(year), now) ? match : "",
  );
  if (cleaned === text) return text;
  let out = cleaned.replace(/\s{2,}/g, " ").trim();
  for (let i = 0; i < 3; i += 1) {
    const next = out.replace(DANGLING_SEP, "").replace(TRAILING_LABEL, "").trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

/**
 * 화면에 그릴 일정 값. 쓸 수 있는 값이 없으면 빈 문자열(그 행은 그리지 않는다).
 *   "당첨자발표일 : 9999.01.01" → "" (라벨을 떼도 남는 날짜가 자리표시뿐)
 *   "계약기간 : 2026.12.08 ~ 2026.12.12" → "2026.12.08 ~ 2026.12.12"
 *   "2026.12.01 ~ 9999.12.31" → "2026.12.01"
 *   "12.05" → "12.05" (연도가 없는 표기는 공고문 그대로)
 */
export function tidyScheduleValue(value: string | null | undefined, now: Date = new Date()): string {
  const text = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!text) return "";
  let out = text;
  const stripped = text.replace(LABEL_PREFIX, "");
  if (stripped !== text && DATE_TOKEN.test(stripped)) out = stripped;
  out = dropImplausibleDates(out, now).replace(/^[\s:：]+|[\s:：]+$/g, "");
  if (!out || !DATE_TOKEN.test(out)) return "";
  return out;
}

/** 값에 실제 날짜가 있는가 — 라벨만 남은 행을 그리지 않기 위한 기준(2026-12-07) */
export function hasScheduleDate(value: string | null | undefined): boolean {
  const text = String(value ?? "").trim();
  return !!text && DATE_TOKEN.test(text);
}

/** 접수 시작·마감은 `yyyy-mm-dd` 로만 쓴다 — "상시"·빈 값이면 맞출 기준이 없다 */
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function isoDay(value: string | null | undefined): string {
  const text = String(value ?? "").trim();
  return ISO_DAY.test(text) ? text : "";
}

/** 값 안에 그 날짜가 있는가 — 연·월·일을 숫자로 비교해 `2026.12.14`·`2026-12-14`·`2026년 12월 14일` 을 모두 찾는다 */
function mentionsDay(value: string, iso: string): boolean {
  const [year, month, day] = iso.split("-");
  const pattern = new RegExp(`(^|[^0-9])${year}\\s*[.\\-/년]\\s*${Number(month)}\\s*[.\\-/월]\\s*${Number(day)}(?![0-9])`);
  return pattern.test(value);
}

/** 접수 시작~마감을 화면 표기(`2026.12.14 ~ 2026.12.16`)로 — 둘 다 있을 때만 */
export function applyPeriodText(
  applyStart: string | null | undefined,
  applyEnd: string | null | undefined,
): string {
  const start = isoDay(applyStart);
  const end = isoDay(applyEnd);
  if (!start || !end) return "";
  return `${start.replace(/-/g, ".")} ~ ${end.replace(/-/g, ".")}`;
}

/**
 * 모집 일정의 '접수 기간'을 접수 시작·마감(apply_start·apply_end)과 맞춘다.
 *
 * 2026-12-12 라이브(lh-2015122300021156 등): 모집 일정 표의 `접수 기간` 이 `2026.12.18`,
 *   같은 화면의 `접수 마감` 은 `2026-12-16` 이라 한 글 안에서 기간이 서로 어긋났다.
 *   원인은 표에서 다른 일정 칸(서류제출대상자 발표일)을 집어 온 것이라, 접수 시작·마감을
 *   날짜 원본으로 하는 표 행을 그 값에 맞춘다. 이미 DB 에 들어간 글도 배포하면 바로 고쳐진다.
 * 표 값이 시작·마감 중 하나를 이미 담고 있으면(요일·시각이 붙은 표기 등) 그대로 둔다 —
 * 공고문에 적힌 표현을 잃지 않게.
 */
export function alignApplyPeriod(
  value: string | null | undefined,
  applyStart: string | null | undefined,
  applyEnd: string | null | undefined,
): string {
  const text = String(value ?? "").trim();
  const start = isoDay(applyStart);
  const end = isoDay(applyEnd);
  if (!start || !end) return text;
  return fitValue(text, { start, end });
}

/** 값이 그 구간의 날을 담고 있으면 그대로, 아니면 구간으로 바꿔 준다 */
function fitValue(value: string, bounds: { start: string; end: string }): string {
  if (value && (mentionsDay(value, bounds.start) || mentionsDay(value, bounds.end))) return value;
  return `${bounds.start.replace(/-/g, ".")} ~ ${bounds.end.replace(/-/g, ".")}`;
}

/**
 * 일정 행 묶음에 접수 시작·마감을 반영한다 — 접수 행이 없으면 맨 앞에 붙인다.
 *
 * 접수 시작일이 DB에 없으면(apply_start 비었음) 한눈에 보기의 '언제'(quick.when)에서 접수 구간을
 * 읽어 쓴다 — 마감일(apply_end)과 끝 날짜가 같은 때만. 그것도 안 되면, 표 값이 마감일과 다른
 * 날을 가리키는 접수 행은 그리지 않는다(한 글 안에서 두 날짜가 맞서는 것을 막는다).
 */
export function alignScheduleRows(
  rows: readonly (readonly [string, string])[],
  applyStart: string | null | undefined,
  applyEnd: string | null | undefined,
  quickWhen?: string | null,
): [string, string][] {
  const bounds = applyBounds(applyStart, applyEnd, quickWhen);
  const endDay = isoDay(applyEnd);
  if (!bounds) {
    const keep = ([key, value]: readonly [string, string]): boolean =>
      key !== "접수" || !endDay || !allDaysAfter(value, endDay);
    return rows.filter(keep).map(([key, value]) => [key, value]);
  }
  const range = `${bounds.start.replace(/-/g, ".")} ~ ${bounds.end.replace(/-/g, ".")}`;
  const hasApply = rows.some(([key]) => key === "접수");
  const aligned = rows.map(([key, value]): [string, string] => [key, key === "접수" ? fitValue(value, bounds) : value]);
  return hasApply ? aligned : [["접수", range], ...aligned];
}

/** 접수 구간의 기준값 — 접수 시작·마감이 다 있으면 그 값, 마감만 있으면 요약에서 읽는다 */
function applyBounds(
  applyStart: string | null | undefined,
  applyEnd: string | null | undefined,
  quickWhen?: string | null,
): { start: string; end: string } | null {
  const start = isoDay(applyStart);
  const end = isoDay(applyEnd);
  if (start && end) return { start, end };
  if (!end) return null;
  const fromWhen = applyRangeFromWhen(quickWhen, end);
  return fromWhen ? { start: fromWhen[0], end: fromWhen[1] } : null;
}

/** 값에 연도가 붙은 날짜 — `2026.12.18`·`2026-12-18`·`2026년 12월 18일` */
const FULL_DATE_ALL = /(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g;

/**
 * 값의 날짜가 **모두** 마감일 뒤인가 — 다른 일정 칸(뒤에 오는 일정)을 집어 온 값의 모양이다.
 * 일정이 마감보다 앞서는 표기(공고문이 더 짧은 접수 기간을 적은 경우)는 건드리지 않는다.
 */
function allDaysAfter(value: string, endDay: string): boolean {
  const days = [...value.matchAll(FULL_DATE_ALL)]
    .map((match) => isoFrom(match[1], match[2], match[3]))
    .filter(Boolean);
  return days.length > 0 && days.every((day) => day > endDay);
}

/** 한눈에 보기 '언제'의 날짜 구간 — `2026. 12. 14.(월) 10:00 ~ 12. 16.(수) 16:00` */
const WHEN_RANGE =
  /(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})[^~∼]{0,14}[~∼]\s*(?:(\d{4})\s*[.\-/년]\s*)?(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/g;

function isoFrom(year: string, month: string, day: string): string {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return "";
  return `${year.padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * 한눈에 보기 '언제'에 적힌 접수 구간 — 접수 시작일이 DB에 없을 때만 쓰는 대체값.
 *
 * 2026-12-12: lh:…1156·1157·1160·1163·1186·1154 는 접수 시작일이 DB에 없고(apply_start 빈 값),
 *   모집 일정 표에는 다른 일정(서류제출대상자 발표일)이 접수로 들어가 있었다. 같은 화면의
 *   `언제`는 `접수 12.14~16` 이라고 옳게 적고 있으므로 그 구간을 표에 쓴다.
 * 끝 날짜가 접수 마감(applyEnd)과 다르면 쓰지 않는다 — 요약에서 서류제출 같은 다른 기간을 집어 온 것.
 */
export function applyRangeFromWhen(
  when: string | null | undefined,
  applyEnd: string | null | undefined,
): [string, string] | null {
  const text = String(when ?? "");
  const end = isoDay(applyEnd);
  if (!text || !end) return null;
  for (const match of text.matchAll(WHEN_RANGE)) {
    const startIso = isoFrom(match[1], match[2], match[3]);
    let endIso = isoFrom(match[4] ?? match[1], match[5], match[6]);
    if (!startIso || !endIso) continue;
    if (!match[4] && endIso < startIso) endIso = isoFrom(String(Number(match[1]) + 1), match[5], match[6]);
    if (endIso !== end) continue;
    const at = match.index ?? 0;
    const before = text.slice(Math.max(0, at - 14), at);
    const after = text.slice(at + match[0].length, at + match[0].length + 24).split(/[·,;、]/)[0];
    // 라벨은 구간 앞("접수 2026.12.14…")이나 뒤("2026.12.21… 접수,")에 붙는다
    if (!/접수/.test(before) && !/접수/.test(after)) continue;
    // 서류 접수 기간을 신청 기간으로 읽지 않는다
    if (/서류\s*접수/.test(before)) continue;
    return [startIso, endIso];
  }
  return null;
}
