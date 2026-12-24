// 2026-12-24 점검 — 계산기 딥링크 monthly=0 가드 · krw_text 만원 절사 보완(web wonLabel).
//
// 1) lh:…1234·1235 매입임대는 DB rent 가 비어 딥링크가 monthly=0 으로 온다.
//    예전 wonParam 은 0을 undefined 로 버리고 DepositClient 가 ?? "150,000" 으로 기본값을 채워
//    월 150,000원짜리 잘못된 전환 결과를 보여 줬다. monthly=0 은 '월세 없음'이다.
// 2) sh:315316·lh:…1238 — wonLabel 이 만원 아래를 버려 임대조건 블록·llms 가
//    '월 11만원~90만원'(실제 11만 9,000~90만 4,000원)으로 깎여 보였다. pipeline krw_text 와 같은 규칙으로.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");

const P = lib("calc-params");
const R = lib("rental-terms");
const CS = lib("calc-summary");
const rules = JSON.parse(read("data/calc-rules.json"));

// ── 1) monthly=0 은 0으로 남는다 ─────────────────────────────────────────
assert.deepEqual(P.parseDepositParams({ deposit: "1000000", monthly: "0", rate: "6" }), {
  deposit: "1,000,000",
  monthly: "0",
  rate: "6",
});
assert.equal(P.parseDepositParams({ monthly: "0" }).monthly, "0", "월세 없음 딥링크");
assert.equal(P.parseDepositParams({ monthly: "0,0" }).monthly, "0");
// deposit·move 0 은 여전히 버린다 (기존 규칙 유지)
assert.deepEqual(P.parseDepositParams({ deposit: "0", monthly: "0" }), { monthly: "0" });
assert.deepEqual(P.parseDepositParams({ deposit: "0", rate: "0", mode: "x", cat: "아파트" }), {});
assert.deepEqual(P.parseDepositParams({ monthly: "-1" }), {});
assert.deepEqual(P.parseDepositParams({ monthly: "abc" }), {});
// 월세가 있는 딥링크는 그대로
assert.equal(P.parseDepositParams({ monthly: "119000" }).monthly, "119,000");
assert.equal(P.parseDepositParams({ monthly: ["0", "150000"] }).monthly, "0", "배열은 첫 값");

// 배선: DepositClient 는 initial.monthly 를 그대로 쓰고, 파서가 allowZero 로 0을 살린다
const depositClient = read("app/calculator/deposit/DepositClient.tsx");
assert.match(depositClient, /useState\(initial\.monthly \?\? "150,000"\)/);
const calcParams = read("lib/calc-params.ts");
assert.match(calcParams, /monthly: wonParam\(p\.monthly, \{ allowZero: true \}\)/);

// 엣지 요약(서버 HTML)도 monthly=0 으로 계산한다 — 기본 월 15만원을 인용하지 않게
const summary = CS.calcSummaryHtml(
  "/calculator/deposit",
  { deposit: "1000000", monthly: "0", rate: "6" },
  JSON.stringify({ slug: "deposit", rules: rules.deposit }),
);
assert.ok(summary && summary.includes("월 0원에서"), `monthly=0 요약: ${summary}`);
assert.ok(!summary.includes("월 15만원에서") && !summary.includes("월 150,000원에서"));

// ── 2) wonLabel / rentalLine — 만원 아래 나머지 유지 ──────────────────────
assert.equal(R.wonLabel(119_000), "11만 9,000원");
assert.equal(R.wonLabel(904_000), "90만 4,000원");
assert.equal(R.wonLabel(98_680), "9만 8,680원");
assert.equal(R.wonLabel(517_810), "51만 7,810원");
assert.equal(R.wonLabel(231_000), "23만 1,000원");
assert.equal(R.wonLabel(443_000), "44만 3,000원");
assert.equal(R.wonLabel(372_300), "37만 2,300원");
assert.equal(R.wonLabel(19_445_000), "1,944만 5,000원");
assert.equal(R.wonLabel(100_800_500), "1억 80만 500원");
assert.equal(R.wonLabel(150_000), "15만원", "나머지가 없으면 기존 표기 그대로");
assert.equal(R.wonLabel(100_800_000), "1억 80만원");
assert.equal(R.wonLabel(100_000_000), "1억원");
assert.equal(R.wonLabel(9_000), "9,000원");

assert.equal(
  R.rentalLine({ depositMin: 28_560_000, depositMax: 231_200_000, rentMin: 119_000, rentMax: 904_000 }),
  "보증금 2,856만원~2억 3,120만원 · 월 11만 9,000원~90만 4,000원",
  "sh:315316 임대조건",
);
assert.equal(
  R.rentalLine({ depositMin: 87_600_000, depositMax: 104_000_000, rentMin: 372_300, rentMax: 442_000 }),
  "보증금 8,760만원~1억 400만원 · 월 37만 2,300원~44만 2,000원",
  "lh:…1238 임대조건",
);
assert.equal(
  R.rentalLine({ depositMin: 1_000_000, depositMax: 2_000_000, rentMin: 98_680, rentMax: 517_810 }),
  "보증금 100만원~200만원 · 월 9만 8,680원~51만 7,810원",
  "lh:…1234 임대조건 (교정 SQL 반영 후)",
);
// 반올림 표기(왕복)도 새 표기를 읽는다
assert.equal(R.wonValue("11만 9,000원"), 119_000);
assert.equal(R.wonValue("1,944만 5,000원"), 19_445_000);

console.log("audit-2026-12-24 checks passed");
