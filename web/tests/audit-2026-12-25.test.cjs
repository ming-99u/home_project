// 2026-12-25 점검 — sh:315491 계산기 딥링크 전환이율.
//
// SH 는 "전환요율"(요율) 표기이고 방향별 이율이 다르다 — 월세→보증금 연 6.7%, 보증금→월세 연 2.5%.
// conversionRate 는 계산기 기본 모드(toMonthly · 보증금 올리고 월세 낮추기)에 맞는
// 보증금→월세 이율(2.5)을 고른다. 예전에는 "전환이율"만 읽어 SH 문장에서 null(rate 없음)이었다.
const assert = require("node:assert/strict");
const { lib } = require("./_load-ts.cjs");

const R = lib("rental-terms");

const SH_COMBINED =
  "보증금을 월임대료로 전환 시 전환요율 연 2.5% · 월임대료를 보증금으로 전환 시 전환요율 연 6.7%";

assert.equal(R.conversionRate({ conversion: SH_COMBINED }), 2.5, "보증금→월세(기본 모드) 방향 이율");
// 두 이율 순서가 뒤집혀 저장돼도 보증금→월세 방향을 고른다
assert.equal(
  R.conversionRate({
    conversion: "월임대료를 보증금으로 전환 시 전환요율 연 6.7% · 보증금을 월임대료로 전환 시 전환요율 연 2.5%",
  }),
  2.5,
);
assert.equal(R.conversionRate({ conversion: "전환요율 : 연 6.7%" }), 6.7, "전환요율 낱개 문장");
// 기존 규칙 회귀
assert.equal(R.conversionRate({ conversion: "(증액 전환이율) 연 6%" }), 6);
assert.equal(R.conversionRate({ conversion: "전환이율은 연 6%입니다" }), 6);
assert.equal(
  R.conversionRate({ conversion: "임대보증금 월임대료 상호전환 * 계약시점에 전환이율 변동될 수 있음" }),
  null,
);

// 딥링크에 rate=2.5 가 실린다(예전에는 rate 없이 기본값으로 계산)
assert.equal(
  R.calculatorHref(
    { depositMin: 37_620_000, rentMin: 387_600 },
    "매입·전세임대",
    R.conversionRate({ conversion: SH_COMBINED }),
  ),
  "/calculator/deposit?deposit=37620000&monthly=387600&cat=%EB%A7%A4%EC%9E%85%C2%B7%EC%A0%84%EC%84%B8%EC%9E%84%EB%8C%80&rate=2.5",
);

console.log("audit-2026-12-25 checks passed");
