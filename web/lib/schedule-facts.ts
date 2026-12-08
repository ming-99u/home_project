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
