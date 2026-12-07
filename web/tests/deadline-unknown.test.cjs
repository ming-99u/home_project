// lib/deadline.ts — 마감일을 못 읽었다고 '상시'라고 쓰지 않는다 (node tests/deadline-unknown.test.cjs)
//
// 2026-12-07 점검
//  1) SH 금천 특화형(sh-314336)은 실제 12/04~12/17 접수인데 '상시 신청 가능'으로 보였다 — 날짜를 못 읽은 것을
//     상시로 단정한 탓. 상시는 원문에 '상시'라고 적혀 있을 때만 쓰고, 그 밖에는 '기간 확인'.
//  2) LH 공고의 자리표시 날짜(9999.01.01)가 마감일처럼 계산돼 D-day 가 9,999 로 나왔다.
const assert = require("node:assert/strict");
const { lib } = require("./_load-ts.cjs");

const D = lib("deadline");
const now = new Date("2026-12-07T03:00:00Z"); // KST 12-07 12:00

// ── 상시 vs 기간 확인 ───────────────────────────────────────
assert.deepEqual(D.deadlineDisplay("상시", null, now), { text: "상시 신청 가능", days: null, dday: "상시", closed: false });
for (const raw of [null, undefined, "", "~", "-"]) {
  const dl = D.deadlineDisplay(raw, null, now);
  assert.equal(dl.text, "기간 확인", `'${raw}' → 기간 확인`);
  assert.equal(dl.dday, "기간 확인");
  assert.equal(dl.closed, false);
}
// 사람이 읽는 말은 그대로 (날짜가 없어도 원문 문구를 살린다)
assert.equal(D.deadlineDisplay("연초 공고", null, now).text, "연초 공고");

// ── 자리표시 날짜 ───────────────────────────────────────────
assert.equal(D.deadlineEnd("9999-01-01", null), null);
assert.equal(D.deadlineEnd(null, "9999.01.01"), null);
assert.equal(D.deadlineEnd("2026-12-17", null), "2026-12-17");
assert.equal(D.deadlineEnd(null, "2026-12-04 ~ 2026-12-17"), "2026-12-17");

// ── 날짜 이중 확인 ──────────────────────────────────────────
assert.equal(D.isPastEnd("2026-12-06", null, now), true);
assert.equal(D.isPastEnd("2026-12-07", null, now), false, "마감일 당일은 접수 중");
assert.equal(D.isPastEnd(null, "2026-12-01 ~ 2026-12-06", now), true, "apply_end 가 비어도 마감 문구로 본다");
assert.equal(D.isPastEnd(null, "상시", now), false);

// ── 0일은 '오늘 마감' ───────────────────────────────────────
assert.equal(D.dDayLabel(0), "오늘 마감");
assert.equal(D.dDayLabel(null), "기간 확인");

console.log("deadline-unknown: ok");
