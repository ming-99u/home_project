// 2026-12-15 이용자 점검 — 임대조건 표가 상호전환 예시 금액을 임대조건처럼 보여 주던 문제.
//
// lh:…1105·1156·1157 은 DB 금액 칸이 NULL 인데 AI 해설(guide.rent)에 전환 예시 "300만원 / 1만원"이
// 남아, 상세 '임대조건' 표·JSON-LD Offer·'한눈에 보기' 금액 줄에 그 값이 나갔다(공고문은 "임대조건은
// 개별 안내"라고만 적혀 있다). 파이프라인 규칙 파서는 12-14 에 고쳤지만, 이미 만들어진 해설은
// 지워지지 않는다(SQL 로 지우기 전까지) → 읽는 쪽에서 한 번 더 막는다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");

const R = lib("rental-terms");

// ── 1) 예시 금액 조합 판별 ─────────────────────────────────────────────
assert.equal(R.isTransitionExampleRent({ deposit: "300만원", monthly: "1만원" }), true, "1105 의 '300만원 / 1만원'");
assert.equal(R.isTransitionExampleRent({ deposit: "300만원", monthly: "15,000원" }), true, "증액 전환 예시 15,000원");
assert.equal(R.isTransitionExampleRent({ deposit: "3,000,000원", monthly: "1만원" }), true, "같은 값의 다른 표기");
assert.equal(R.isTransitionExampleRent({ deposit: "300만원" }), false, "월임대료가 없으면 예시로 단정하지 않는다");
assert.equal(R.isTransitionExampleRent({ deposit: "1,000만원", monthly: "1만원" }), false, "보증금이 다르면 임대조건일 수 있다");
assert.equal(R.isTransitionExampleRent(null), false);

// ── 2) guide.rent → 숫자 (매입임대의 예시만 걸러 낸다) ─────────────────
assert.deepEqual(
  R.termsFromGuideRent({ deposit: "300만원", monthly: "1만원" }, { category: "매입·전세임대" }),
  {},
  "매입임대의 상호전환 예시는 임대조건으로 쓰지 않는다"
);
assert.deepEqual(
  R.termsFromGuideRent({ deposit: "300만원", monthly: "1만원" }, { category: "국민임대" }),
  { depositMin: 3_000_000, depositMax: 3_000_000, rentMin: 10_000, rentMax: 10_000 },
  "국민임대는 같은 금액이라도 실제 임대조건일 수 있다"
);
assert.deepEqual(
  R.termsFromGuideRent({ deposit: "238만원 ~ 1,700만원", monthly: "20만원 ~ 22만원" }, { category: "매입·전세임대" }),
  { depositMin: 2_380_000, depositMax: 17_000_000, rentMin: 200_000, rentMax: 220_000 },
  "공고문에서 옮겨 적은 실제 범위는 그대로 쓴다 (lh:…1166)"
);

// ── 3) 상세 '임대조건' 표 — DB 칸이 먼저, 해설 글자는 더 이상 읽지 않는다 ──
const facts = read("components/RentalFacts.tsx");
assert.match(facts, /termsRange\(terms\?\.depositMin, terms\?\.depositMax\)/, "DB 칸(합쳐 둔 임대조건)으로 보증금을 그린다");
assert.match(facts, /termsRange\(terms\?\.rentMin, terms\?\.rentMax\)/, "DB 칸으로 월임대료를 그린다");
assert.ok(!/tidyAmountText\(rent\?\.deposit\)|tidyAmountText\(rent\?\.monthly\)/.test(facts), "해설(guide.rent) 금액을 그대로 찍지 않는다");

const page = read("app/post/[slug]/page.tsx");
assert.match(
  page,
  /termsFromGuideRent\(guide\?\.rent, \{ category: program\.category(?:, context: rentContext)? \}\)/,
  "유형(과 전환 예시 문맥)을 넘겨 예시를 거른다",
);
assert.match(page, /<RentalFacts[\s\S]{0,200}terms=\{post\.임대조건\}/, "합쳐 둔 임대조건을 카드에 넘긴다");
assert.match(page, /const amountFallback = rentalLine\(post\.임대조건\)/, "'한눈에 보기' 금액도 같은 값으로 만든다");

// ── 4) /api/programs — 네 사이트 공통(camelCase) 칸 ────────────────────
const api = read("app/api/programs/route.ts");
for (const field of ["applyStart", "applyEnd", "qualification", "detailUrl", "conversionRate"]) {
  assert.match(api, new RegExp(`${field}`), `API 레코드에 ${field} 가 있어야 한다 (에이전트 \"언제까지·누가\" 답변)`);
}
assert.ok(!/apply_start:|detail_url:|conversion_rate:/.test(api), "snake_case 중복 칸은 두지 않는다");
assert.match(read("lib/db.ts"), /apply_end/, "목록 쿼리가 접수 마감일을 함께 읽는다");

console.log("audit-2026-12-15 checks passed");
