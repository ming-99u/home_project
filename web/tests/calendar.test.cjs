// lib/calendar.ts — 마감일 캘린더 저장 값 (node tests/calendar.test.cjs)
//
// 지키려는 것
//  1) 마감일이 아닌 값(상시·기간 미상)으로는 캘린더 링크를 만들지 않는다
//  2) 구글 캘린더 링크에 제목·마감일·공고 주소가 모두 들어간다
//  3) .ics 는 RFC 5545 형식(CRLF·75바이트 줄바꿈·escape)을 지켜 캘린더 앱에서 열린다
const assert = require("node:assert/strict");
const { lib } = require("./_load-ts.cjs");

const C = lib("calendar");

// ── 날짜 ──────────────────────────────────────────────
assert.equal(C.calendarDate("2026-11-22"), "2026-11-22");
assert.equal(C.calendarDate("2026.1.5"), "2026-01-05", "점·한 자리 월도 받는다");
assert.equal(C.calendarDate("2026-11-22 18:00"), "2026-11-22", "시각이 붙어도 날짜만 쓴다");
assert.equal(C.calendarDate("상시"), null);
assert.equal(C.calendarDate(null), null);
assert.equal(C.calendarDate("2026-02-30"), null, "없는 날짜는 받지 않는다");
assert.equal(C.calendarDate("2026-13-01"), null);

assert.equal(C.nextDate("2026-11-30"), "2026-12-01");
assert.equal(C.nextDate("2026-12-31"), "2027-01-01", "연말을 넘긴다");
assert.equal(C.nextDate("2028-02-28"), "2028-02-29", "윤년 2월");

// ── 구글 캘린더 ───────────────────────────────────────
const event = {
  title: "2026년 교직원 맞춤형복지 신청 마감",
  date: "2026-11-22",
  url: "https://edu.mmooaa.com/post/abc",
  description: "교원모아에서 저장한 신청 마감일입니다.\n신청 기간: 11월 22일까지",
};

const google = new URL(C.googleCalendarUrl(event));
assert.equal(google.origin + google.pathname, "https://calendar.google.com/calendar/render");
assert.equal(google.searchParams.get("action"), "TEMPLATE");
assert.equal(google.searchParams.get("text"), event.title);
assert.equal(google.searchParams.get("dates"), "20261122/20261123", "종일 일정 — 끝나는 날은 다음 날");
assert.equal(google.searchParams.get("location"), event.url);
assert.ok(google.searchParams.get("details").includes("11월 22일까지"));

assert.throws(() => C.googleCalendarUrl({ ...event, date: "상시" }), "날짜가 아니면 링크를 만들지 않는다");

// ── .ics ──────────────────────────────────────────────
const now = new Date("2026-12-04T07:14:32Z");
const ics = C.icsText(event, now);

assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"), "CRLF 로 시작한다");
assert.ok(ics.endsWith("END:VCALENDAR\r\n"), "CRLF 로 끝난다");
assert.ok(ics.includes("VERSION:2.0"));
assert.ok(ics.includes("DTSTART;VALUE=DATE:20261122"));
assert.ok(ics.includes("DTEND;VALUE=DATE:20261123"));
assert.ok(ics.includes("DTSTAMP:20261204T071432Z"), "저장한 시각을 DTSTAMP 로 적는다");
assert.ok(ics.includes(`SUMMARY:${event.title}`), "제목");
assert.ok(ics.includes(`URL:${event.url}`), "공고 링크");
assert.ok(ics.includes("TRIGGER:-P1D"), "하루 전 알림");
assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 1);
assert.equal((ics.match(/END:VEVENT/g) || []).length, 1);

// 줄은 75바이트를 넘지 않는다 — 넘으면 캘린더 앱이 잘린 줄로 읽는다
for (const line of ics.split("\r\n")) {
  assert.ok(Buffer.byteLength(line, "utf8") <= 75, `75바이트를 넘는 줄: ${line}`);
}

// 설명 속 줄바꿈·쉼표는 값 안에서 escape 된다
const escaped = C.escapeIcsText("가,나;다\\라\n마");
assert.equal(escaped, "가\\,나\\;다\\\\라\\n마");

// 같은 공고·같은 날짜는 같은 UID, 날짜가 다르면 다른 UID
const uid = C.calendarUid(event);
assert.equal(uid, C.calendarUid({ ...event }));
assert.notEqual(uid, C.calendarUid({ ...event, date: "2026-11-23" }));
assert.match(uid, /^deadline-20261122-[a-z0-9]+@mmooaa\.com$/);
assert.ok(ics.includes(`UID:${uid}`));

assert.equal(C.icsFileName(event), "deadline-2026-11-22.ics");

console.log("calendar.test.cjs — 통과");
