// 2027-01-01 점검 — 공공임대모아 웹.
//
// ① 연도 경계 하이드레이션 #418: deadlineDisplay 의 연도 판정이 `now.getFullYear()`(서버 UTC)라
//    서버가 UTC 2026-12-31 에 렌더하면 "2027년 1월 13일까지", KST 2027-01-01 인 브라우저는
//    "1월 13일까지" 로 갈렸다(/latest·/open·상세). 한국 날짜(KST) 기준 연도로 견주는지 확인한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const ROOT = path.resolve(__dirname, "..");
const D = lib("deadline");

// 같은 순간을 서버(UTC 표기)와 브라우저(KST 표기)가 다르게 적는다
const serverInstant = new Date("2026-12-31T22:30:00Z"); // KST 2027-01-01 07:30
const browserInstant = new Date("2027-01-01T07:30:00+09:00");
assert.equal(serverInstant.getTime(), browserInstant.getTime());
// UTC 로는 아직 2026년, KST 로는 2027년 (예전 코드는 서버 로컬 연도 = UTC 2026 을 봤다)
assert.equal(serverInstant.getUTCFullYear(), 2026);
assert.equal(D.kstDate(serverInstant.toISOString()).slice(0, 4), "2027");

// 2027-01-13 마감 — 두 표기 모두 "1월 13일까지"(연도 없음) 로 같아야 한다
const s1 = D.deadlineDisplay("2027-01-13", "2027-01-13", serverInstant);
const b1 = D.deadlineDisplay("2027-01-13", "2027-01-13", browserInstant);
assert.equal(s1.text, b1.text, "SSR(UTC) 과 브라우저(KST) 문장이 같다");
assert.equal(s1.text, "1월 13일까지");
assert.equal(s1.days, 12);
assert.equal(b1.days, 12);

// 범위 문구도 같다 — "2027-01-11 ~ 2027-01-13" → "1월 11일 ~ 1월 13일"
const s2 = D.deadlineDisplay("2027-01-11 ~ 2027-01-13", "2027-01-13", serverInstant);
const b2 = D.deadlineDisplay("2027-01-11 ~ 2027-01-13", "2027-01-13", browserInstant);
assert.equal(s2.text, b2.text);
assert.equal(s2.text, "1월 11일 ~ 1월 13일");

// 해가 다르면 연도를 붙인다 — KST 기준(2027-06-01)에서 2028-01-13 마감
assert.equal(
  D.deadlineDisplay("2028-01-13", "2028-01-13", new Date("2027-06-01T12:00:00+09:00")).text,
  "2028년 1월 13일까지"
);
// 연말 23:30 KST(14:30 UTC 같은 날)는 아직 2027년 — 2028-02-01 마감은 "2028년"
assert.equal(
  D.deadlineDisplay("2028-02-01", "2028-02-01", new Date("2027-12-31T14:30:00Z")).text,
  "2028년 2월 1일까지"
);
// UTC 2027-12-31 15:30 = KST 2028-01-01 00:30 → 이제 KST 해는 2028, 2028-02-01 은 올해다
assert.equal(
  D.deadlineDisplay("2028-02-01", "2028-02-01", new Date("2027-12-31T15:30:00Z")).text,
  "2월 1일까지"
);

// 소스가 서버 로컬 연도(now.getFullYear)로 견주지 않는다
const source = fs.readFileSync(path.join(ROOT, "lib", "deadline.ts"), "utf8");
assert.doesNotMatch(source, /endYear\s*!==\s*now\.getFullYear\(\)/, "연도 판정은 KST 기준이어야 한다");

console.log("audit-2027-01-01 (web): ok");
