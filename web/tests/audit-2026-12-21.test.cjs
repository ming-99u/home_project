// 2026-12-21 이용자 점검 — 웹 쪽 전환 예시 월세 문맥 판정 (lh:…1150).
//
// · 보증금 60만원 + 월 15,000원은 숫자만 보면 실제 임대조건(보증금 60만원/월 1만원)과 겹친다.
//   첨부·해설 문맥에서 그 금액이 "임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소"
//   같은 전환 예시 문장에만 나오면 월세로 쓰지 않는다.
//   실제 조건 문장("월임대료 15,000원")이 함께 있으면 월세를 유지한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");

const R = lib("rental-terms");

const NOTICE = [
  "임대조건 | • 시중 시세 40% • 공급대상 주택별 임대조건은 첨부 “주택내역” 참조",
  "임대보증금-월임대료 전환 | • 임대보증금을 10만원 단위로 증액하여 월임대료를 낮출 수 있음 " +
    "- (증액 전환이율) 연 6% ☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소",
].join("\n");

const REAL_AND_EXAMPLE = [
  "임대보증금 60만원",
  "월임대료 15,000원",
  "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소",
].join("\n");

// ── 1) 문맥 판정 ────────────────────────────────────────────────────────────
assert.equal(R.isTransitionExampleRentInText(15_000, NOTICE), true, "예시 문장에만 있는 15,000원");
assert.equal(R.isTransitionExampleRentInText(10_000, NOTICE), false, "글에 없는 금액은 예시가 아니다");
assert.equal(
  R.isTransitionExampleRentInText(15_000, REAL_AND_EXAMPLE),
  false,
  "실제 임대조건 문장에도 나오는 15,000원은 월세로 유지",
);

assert.equal(
  R.isTransitionExampleRent({ deposit: "60만원", monthly: "15,000원" }),
  false,
  "숫자 조합만으로는 보증금 60만원/월 15,000원을 예시로 단정하지 않는다",
);
assert.equal(
  R.isTransitionExampleRent({ deposit: "60만원", monthly: "15,000원" }, { context: NOTICE }),
  true,
  "첨부 문맥을 주면 전환 예시 문장에만 있는 15,000원을 거른다",
);
assert.equal(
  R.isTransitionExampleRent({ deposit: "60만원", monthly: "15,000원" }, { context: REAL_AND_EXAMPLE }),
  false,
  "실제 조건 문장이 있으면 월세를 유지한다",
);
assert.equal(
  R.isTransitionExampleRent({ deposit: "60만원", monthly: "1만원" }, { context: NOTICE }),
  false,
  "실제 조건인 보증금 60만원/월 1만원은 예시가 아니다",
);

assert.equal(
  R.isTransitionExampleTerms(
    { depositMin: 600_000, depositMax: 600_000, rentMin: 15_000, rentMax: 15_000 },
    { context: NOTICE },
  ),
  true,
);
assert.deepEqual(
  R.dropTransitionExampleTerms(
    { depositMin: 600_000, depositMax: 600_000, rentMin: 15_000, rentMax: 15_000 },
    { context: NOTICE },
  ),
  { depositMin: 600_000, depositMax: 600_000 },
  "예시 월세를 비우고 보증금 60만원은 남긴다",
);
assert.deepEqual(
  R.dropTransitionExampleTerms(
    { depositMin: 600_000, depositMax: 600_000, rentMin: 15_000, rentMax: 15_000 },
    { context: REAL_AND_EXAMPLE },
  ),
  { depositMin: 600_000, depositMax: 600_000, rentMin: 15_000, rentMax: 15_000 },
);
assert.deepEqual(
  R.termsFromGuideRent(
    { deposit: "60만원", monthly: "15,000원" },
    { category: "매입·전세임대", context: NOTICE },
  ),
  {},
  "해설 쪽도 같은 문맥 규칙으로 예시 월세를 거른다",
);

// ── 2) 해설 문맥 헬퍼 · 화면 배선 ───────────────────────────────────────────
const ctx = R.rentGuideContext({
  rent: { deposit: "60만원", monthly: "시중 시세 40%", conversion: "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소" },
});
assert.match(ctx, /15,000원 감소/);
assert.equal(R.rentGuideContext(null), "");
assert.equal(R.rentGuideContext({}), "");

const db = read("lib/db.ts");
assert.match(db, /rentGuideContext\(row\.guide\)/, "목록 레코드가 해설 문맥을 전환 예시 판정에 넘긴다");
assert.match(db, /dropTransitionExampleTerms\(\s*\{[\s\S]*?\},\s*\{ context: transitionContext \},?\s*\)/);
const post = read("app/post/[slug]/page.tsx");
assert.match(post, /const rentContext = rentGuideContext\(guide\)/);
assert.match(post, /termsFromGuideRent\(guide\?\.rent, \{ category: program\.category, context: rentContext \}\)/);
assert.match(post, /dropTransitionExampleTerms\([\s\S]*?\{ context: rentContext \},?\s*\)/);
