// lib/rental-terms.ts — llms.txt·JSON-LD 가 함께 쓰는 임대조건 표기 (node tests/rental-terms.test.cjs)
//
// 2026-12-05: llms.txt 각 줄이 공고문 상투 안내문이라 AI 에이전트가 인용할 숫자가 없었다.
// 유형·보증금·월세·접수기간으로 줄을 만들 때 쓰는 함수가 여기 모여 있다.
const assert = require("node:assert/strict");
const { lib } = require("./_load-ts.cjs");

const R = lib("rental-terms");

// ── 금액 표기 (pipeline krw_text 와 같은 규칙: 만원 미만 내림) ──────────
assert.equal(R.wonLabel(19_445_000), "1,944만원");
assert.equal(R.wonLabel(31_940_000), "3,194만원");
assert.equal(R.wonLabel(100_800_000), "1억 80만원");
assert.equal(R.wonLabel(100_000_000), "1억원");
assert.equal(R.wonLabel(147_210), "14만원");
assert.equal(R.wonLabel(9_000), "9,000원", "만원 미만은 원으로 적는다");
assert.equal(R.wonLabel(0), "");
assert.equal(R.wonLabel(null), "");
assert.equal(R.wonLabel(undefined), "");

// ── 임대조건 한 줄 ─────────────────────────────────────────
assert.equal(
  R.rentalLine({ depositMin: 19_445_000, depositMax: 31_940_000, rentMin: 147_210, rentMax: 210_000 }),
  "보증금 1,944만원~3,194만원 · 월 14만원~21만원",
);
assert.equal(R.rentalLine({ depositMin: 39_900_000, depositMax: 39_900_000, rentMin: 150_000, rentMax: 150_000 }), "보증금 3,990만원 · 월 15만원");
assert.equal(R.rentalLine({ rentMin: 150_000 }), "월 15만원", "보증금이 없어도 월세만 있으면 적는다");
assert.equal(R.rentalLine({}), "");
assert.equal(R.rentalLine(null), "");

// ── 접수 기간 ───────────────────────────────────────────────
assert.equal(R.applyWindow("2026-12-01", "2026-12-07"), "2026-12-01~2026-12-07");
assert.equal(R.applyWindow(null, "2026-12-07"), "~2026-12-07");
assert.equal(R.applyWindow("2026-12-01", null), "2026-12-01~");
assert.equal(R.applyWindow(null, null), "");
assert.equal(R.applyWindow("2026-12-01T10:00:00+09:00", "2026-12-07T18:00:00+09:00"), "2026-12-01~2026-12-07");

// ── 계산기 딥링크 (PR #13 프리필 파라미터) ────────────────────
assert.equal(
  R.calculatorHref({ depositMin: 50_000_000, rentMin: 300_000 }, "국민임대"),
  "/calculator/deposit?deposit=50000000&monthly=300000&cat=%EA%B5%AD%EB%AF%BC%EC%9E%84%EB%8C%80",
);
assert.equal(R.calculatorHref({ depositMin: 50_000_000 }), "", "월세가 없으면 계산기로 보내지 않는다");
assert.equal(R.calculatorHref(null), "");

// ── 글자 금액 → 원 · 공고문 해설(guide.rent) 폴백 ───────────
assert.equal(R.wonValue("1,944만원"), 19_440_000);
assert.equal(R.wonValue("1억 3,000만원"), 130_000_000);
assert.equal(R.wonValue("2,469,000원"), 2_469_000);
assert.equal(R.wonValue("15만원"), 150_000);
assert.equal(R.wonValue("공고문 확인"), null);

// 2026-12-06: `lh:2015122300021166` — DB 금액 칸은 비었는데 guide.rent 에만 값이 있었다
const guide = R.termsFromGuideRent({ deposit: "238만원 ~ 1,700만원", monthly: "20만원 ~ 22만원 (월)" });
assert.deepEqual(guide, { depositMin: 2_380_000, depositMax: 17_000_000, rentMin: 200_000, rentMax: 220_000 });
assert.equal(R.rentalLine(guide), "보증금 238만원~1,700만원 · 월 20만원~22만원");
assert.deepEqual(R.termsFromGuideRent({ deposit: "공고문 확인" }), {}, "금액이 아니면 버린다");
assert.deepEqual(R.termsFromGuideRent(null), {});

// DB 숫자가 있으면 그 값을 우선한다
assert.deepEqual(
  R.mergeTerms({ depositMin: 5_000_000, rentMin: 100_000 }, guide),
  { depositMin: 5_000_000, depositMax: 17_000_000, rentMin: 100_000, rentMax: 220_000 },
);

console.log("rental-terms tests passed");
