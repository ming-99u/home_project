// lib/deadline.ts kstDate — DB의 UTC 시각을 한국 날짜로 (node tests/kst-date.test.cjs)
//
// 2026-12-06: 계산기 안내문 '최근 공고 확인일'이 collected_at(UTC) 앞 10자를 그대로 써서,
// 매일 06:30 KST(21:30 UTC 전날) 수집분이 전날 날짜로 보였다.
const assert = require("node:assert/strict");
const { lib } = require("./_load-ts.cjs");

const D = lib("deadline");

// 06:30 KST 수집 = 21:30 UTC 전날 → 한국 날짜로는 당일
assert.equal(D.kstDate("2026-12-05T21:30:00+00:00"), "2026-12-06");
assert.equal(D.kstDate("2026-12-05T23:59:59Z"), "2026-12-06");
// 09:37 KST 수집 = 00:37 UTC 같은 날
assert.equal(D.kstDate("2026-12-06T00:37:00+00:00"), "2026-12-06");
// 15:00 KST = 06:00 UTC
assert.equal(D.kstDate("2026-12-06T06:00:00Z"), "2026-12-06");
// 하루 경계: 23:30 KST = 14:30 UTC
assert.equal(D.kstDate("2026-12-05T14:30:00Z"), "2026-12-05");
// 15:00 UTC = 다음 날 00:00 KST
assert.equal(D.kstDate("2026-12-05T15:00:00Z"), "2026-12-06");

// 값이 없거나 못 읽으면 null (앞 10자가 날짜면 그대로)
assert.equal(D.kstDate(null), null);
assert.equal(D.kstDate(undefined), null);
assert.equal(D.kstDate(""), null);
assert.equal(D.kstDate("2026-12-06"), "2026-12-06");
assert.equal(D.kstDate("이상한 값"), null);

console.log("kst-date: ok");
