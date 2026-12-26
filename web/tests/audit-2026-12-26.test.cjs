// 2026-12-26 점검 — lh:…1206 전환 문구에 증액(6%)·감액(3.5%) 이율이 함께 적혀도
// 계산기 딥링크 이율은 증액(6)을 고른다 — 계산기 기본 모드(toMonthly · 보증금 올리고 월세 낮추기).
const assert = require("node:assert/strict");
const { lib } = require("./_load-ts.cjs");

const R = lib("rental-terms");

const LH_COMBINED = "증액 전환이율 연 6% · 감액 전환이율 연 3.5%";

assert.equal(R.conversionRate({ conversion: LH_COMBINED }), 6, "증액 방향 이율(기본 모드)");
// 순서가 뒤집혀 저장돼도 증액(6)을 고른다
assert.equal(
  R.conversionRate({ conversion: "감액 전환이율 연 3.5% · 증액 전환이율 연 6%" }),
  6,
);
// 감액만 적힌 공고(전세형 1207)는 그대로 3.5
assert.equal(R.conversionRate({ conversion: "(감액 전환이율) 연 3.5%" }), 3.5);
assert.equal(R.conversionRate({ conversion: "감액 전환이율 연 3.5%" }), 3.5);

console.log("audit-2026-12-26 checks passed");
