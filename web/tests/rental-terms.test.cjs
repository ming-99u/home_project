// lib/rental-terms.ts — llms.txt·JSON-LD 가 함께 쓰는 임대조건 표기 (node tests/rental-terms.test.cjs)
//
// 2026-12-05: llms.txt 각 줄이 공고문 상투 안내문이라 AI 에이전트가 인용할 숫자가 없었다.
// 유형·보증금·월세·접수기간으로 줄을 만들 때 쓰는 함수가 여기 모여 있다.
const assert = require("node:assert/strict");
const { lib } = require("./_load-ts.cjs");

const R = lib("rental-terms");

// ── 금액 표기 (pipeline krw_text 와 같은 규칙: 만원 아래 나머지는 원까지 유지) ──────────
assert.equal(R.wonLabel(19_445_000), "1,944만 5,000원");
assert.equal(R.wonLabel(31_940_000), "3,194만원");
assert.equal(R.wonLabel(100_800_000), "1억 80만원");
assert.equal(R.wonLabel(100_000_000), "1억원");
assert.equal(R.wonLabel(147_210), "14만 7,210원");
assert.equal(R.wonLabel(9_000), "9,000원", "만원 미만은 원으로 적는다");
assert.equal(R.wonLabel(0), "");
assert.equal(R.wonLabel(null), "");
assert.equal(R.wonLabel(undefined), "");

// ── 임대조건 한 줄 ─────────────────────────────────────────
assert.equal(
  R.rentalLine({ depositMin: 19_445_000, depositMax: 31_940_000, rentMin: 147_210, rentMax: 210_000 }),
  "보증금 1,944만 5,000원~3,194만원 · 월 14만 7,210원~21만원",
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

// ── 전환 이율 → 계산기 프리필 (2026-12-14) ────────────────────
// LH 공고는 6%(증액)·3.5%(감액)인데 상세→계산기 링크가 이율을 싣지 않아 늘 기본값(3.5/7%)으로 계산됐다.
assert.equal(R.conversionRate({ conversion: "(증액 전환이율) 연 6%" }), 6);
assert.equal(R.conversionRate({ conversion: "(감액 전환이율) 연 3.5%" }), 3.5);
// 2026-12-23 lh:…1186 — 전환이율 뒤에 조사(은·는·이·가)가 붙고 '전환 이율' 로 띄어 쓴 문장
assert.equal(R.conversionRate({ conversion: "전환이율은 연 6%입니다" }), 6);
assert.equal(R.conversionRate({ conversion: "전환 이율이 연 3.5% 적용" }), 3.5);
// 전환이율 문장 뒤에 다른 비율(전환한도 60%)이 앞서 있어도 이율을 먼저 고른다
assert.equal(
  R.conversionRate({ conversion: "전환한도는 기본 월임대료의 최대 60%, 전환이율은 연 6%입니다" }),
  6,
);
// 긴 문장은 증액 이율을 먼저 고른다 — 계산기 기본 모드(toMonthly)가 그 방향이다
assert.equal(
  R.conversionRate({
    conversion:
      "위 최대전환 시 임대조건은 월임대료의 임대보증금으로 전환시 이율 6%, 임대보증금의 월임대료로 전환 시 이율 3.5%를 적용한 것으로서",
  }),
  6,
);
// 이율이 없는 문장·모양 밖의 값은 버린다(계산기 기본값)
assert.equal(R.conversionRate({ conversion: "임대보증금 월임대료 상호전환 * 계약시점에 전환이율 변동될 수 있음" }), null);
assert.equal(R.conversionRate({ conversion: "월임대료의 최대 60%를 보증금으로 전환 가능" }), null);
assert.equal(R.conversionRate(null), null);
assert.equal(R.conversionRate({}), null);

assert.equal(
  R.calculatorHref({ depositMin: 50_000_000, rentMin: 300_000 }, "국민임대", 6),
  "/calculator/deposit?deposit=50000000&monthly=300000&cat=%EA%B5%AD%EB%AF%BC%EC%9E%84%EB%8C%80&rate=6",
);
// 이율이 없으면 예전과 같은 주소(계산기 기본값) — 기존 소비처 호환
assert.equal(
  R.calculatorHref({ depositMin: 50_000_000, rentMin: 300_000 }, "국민임대"),
  "/calculator/deposit?deposit=50000000&monthly=300000&cat=%EA%B5%AD%EB%AF%BC%EC%9E%84%EB%8C%80",
);
assert.equal(
  R.calculatorHref({ depositMin: 50_000_000, rentMin: 300_000 }, null, null),
  "/calculator/deposit?deposit=50000000&monthly=300000",
);
assert.equal(R.calculatorHref({ depositMin: 50_000_000, rentMin: 300_000 }, null, 60), "/calculator/deposit?deposit=50000000&monthly=300000", "20% 초과는 계산기가 버리는 값이라 싣지 않는다");

console.log("rental-terms tests passed");
