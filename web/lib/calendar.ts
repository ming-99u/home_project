/**
 * 마감일을 내 캘린더에 저장할 때 쓰는 값 — 구글 캘린더 링크와 .ics 파일 내용.
 *
 * 브라우저에서만 쓴다. 서버에 파일을 만들어 두지 않으므로 정적 캐시(revalidate = false)가 그대로 유지된다.
 * 값 계산은 순수 함수로 두어 tests/calendar.test.cjs 에서 숫자·형식을 검사한다.
 */

export interface CalendarEvent {
  /** 일정 제목 — 보통 "공고 이름 마감" */
  title: string;
  /** 마감일 YYYY-MM-DD (하루 종일 일정) */
  date: string;
  /** 공고 주소 — 일정 설명과 URL 에 넣는다 */
  url: string;
  /** 일정 설명 (신청 기간 등) */
  description?: string;
}

const DAY_MS = 86400000;

/** YYYY-MM-DD 인지 확인하고 맞으면 그대로, 아니면 null */
export function calendarDate(value?: string | null): string | null {
  if (!value) return null;
  const match = value.trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (utc.getUTCFullYear() !== year || utc.getUTCMonth() !== month - 1 || utc.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** 하루 뒤 날짜 — 종일 일정의 DTEND 는 다음 날 00:00 이다(끝나는 날은 일정에 들어가지 않는다) */
export function nextDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day) + DAY_MS).toISOString().slice(0, 10);
}

function compact(date: string): string {
  return date.replace(/-/g, "");
}

/**
 * 구글 캘린더 "일정 추가" 링크.
 * https://calendar.google.com/calendar/render?action=TEMPLATE&text=…&dates=20261122/20261123
 */
export function googleCalendarUrl(event: CalendarEvent): string {
  const date = calendarDate(event.date);
  if (!date) throw new Error(`날짜 형식이 아닙니다: ${event.date}`);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: event.title,
    dates: `${compact(date)}/${compact(nextDate(date))}`,
    details: event.description ?? "",
    location: event.url,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** 같은 공고·같은 날짜는 늘 같은 UID — 다시 받으면 캘린더에서 같은 일정으로 갱신된다 */
export function calendarUid(event: CalendarEvent): string {
  const date = calendarDate(event.date) ?? event.date;
  let hash = 5381;
  const seed = `${event.url}|${date}`;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 33) ^ seed.charCodeAt(i);
  return `deadline-${date.replace(/-/g, "")}-${(hash >>> 0).toString(36)}@mmooaa.com`;
}

/** .ics 파일 이름 — 파일 앱에서 날짜순으로 정렬되게 날짜를 앞에 둔다 */
export function icsFileName(event: CalendarEvent): string {
  const date = calendarDate(event.date) ?? event.date;
  return `deadline-${date}.ics`;
}

/** RFC 5545 글자 escape — 쉼표·세미콜론·역슬래시·줄바꿈은 값 안에서 특별한 뜻이 있다 */
export function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

/**
 * 한 줄을 75바이트에서 자르고 다음 줄을 공백으로 잇는다 (RFC 5545 3.1).
 * 한글은 한 글자가 3바이트라 글자 수가 아니라 UTF-8 바이트 수로 센다.
 */
export function foldIcsLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    // 이어지는 줄은 앞의 공백 1바이트를 쓴다
    if (bytes + size > (parts.length === 0 ? 75 : 74)) {
      parts.push(current);
      current = char;
      bytes = size;
    } else {
      current += char;
      bytes += size;
    }
  }
  if (current) parts.push(current);
  return parts.map((part, index) => (index === 0 ? part : ` ${part}`)).join("\r\n");
}

function stamp(now: Date): string {
  return `${now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")}`;
}

/**
 * .ics 파일 내용 — 하루 종일 마감일 일정과 하루 전 알림.
 * DTSTAMP 는 저장을 누른 시각이라 파일을 만들 때마다 달라진다(브라우저에서만 만든다).
 */
export function icsText(event: CalendarEvent, now: Date = new Date()): string {
  const date = calendarDate(event.date);
  if (!date) throw new Error(`날짜 형식이 아닙니다: ${event.date}`);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Moaa//Deadline//KO",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${calendarUid(event)}`,
    `DTSTAMP:${stamp(now)}`,
    `DTSTART;VALUE=DATE:${compact(date)}`,
    `DTEND;VALUE=DATE:${compact(nextDate(date))}`,
    `SUMMARY:${escapeIcsText(event.title)}`,
    `DESCRIPTION:${escapeIcsText(event.description ?? "")}`,
    `URL:${event.url}`,
    "BEGIN:VALARM",
    "TRIGGER:-P1D",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(event.title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.map(foldIcsLine).join("\r\n")}\r\n`;
}
