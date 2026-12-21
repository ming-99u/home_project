// 2026-12-15 (2) — 매입임대 상호전환 예시 금액이 '보증금만' 남은 경우까지 막는다.
//
// 12-15 오전 점검(PR #58)에서 guide.rent 의 "300만원 / 1만원" 짝은 걸렀지만, `lh:…1157`(신혼·신생아
// 매입임대Ⅱ 전세형)은 해설에 "보증금 300만원"만 남아(월임대료 칸이 비어 있다) 짝 규칙을 빠져나갔고,
// 상세 '임대조건' 표에 "임대보증금 300만원"이 그대로 나갔다. 공고문(PDF 69739151)의 그 300만원은
// "☞ (예시) 임대보증금을 300만원 낮출 경우 월임대료 8,750원 증가" — 전환 예시에만 있다.
// 실제 임대조건은 "시중 시세 70~80% 수준 · 공급대상 주택별 임대조건은 첨부 주택내역 참조"다.
//
// 2차 가공 본문(content_html)도 card_summary 로 만든 한 줄이라 "보증금 300만원 · …"으로 남아 있다.
// 금액 칸을 비우기 전에 만들어진 글이라, 표를 막아도 첫 줄에서 같은 오해가 남는다 → 그 구절도 걷어 낸다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");

const R = lib("rental-terms");
const PURCHASE = "매입·전세임대";

// ── 1) 보증금만 남은 예시 (1157) ───────────────────────────────────────
assert.equal(
  R.isTransitionExampleRent({ deposit: "300만원" }, { allowMissingMonthly: true }),
  true,
  "월임대료 칸이 비어도 보증금 300만원 하나면 전환 예시 (lh:…1157)",
);
assert.equal(
  R.isTransitionExampleRent({ deposit: "300만원" }),
  false,
  "부르는 쪽이 해설 글자라고 밝히지 않으면 단정하지 않는다 — 실제 보증금 300만원일 수 있다",
);
assert.equal(
  R.isTransitionExampleRent({ deposit: "300만원", monthly: "" }, { allowMissingMonthly: true }),
  true,
  "빈 문자열도 '월임대료 없음'으로 본다",
);
assert.equal(
  R.isTransitionExampleRent({ deposit: "3,000,000원" }, { allowMissingMonthly: true }),
  true,
  "같은 값의 다른 표기",
);
assert.equal(
  R.isTransitionExampleRent({ deposit: "300만원 ~ 300만원" }, { allowMissingMonthly: true }),
  true,
  "양끝이 같은 범위 표기도 한 값으로 읽는다",
);
// 예시 금액이 아니면 월임대료가 비어 있어도 그대로 둔다
assert.equal(R.isTransitionExampleRent({ deposit: "60만원" }, { allowMissingMonthly: true }), false);
assert.equal(R.isTransitionExampleRent({ deposit: "5,500만원" }, { allowMissingMonthly: true }), false);
assert.equal(
  R.isTransitionExampleRent({ deposit: "238만원 ~ 1,700만원" }, { allowMissingMonthly: true }),
  false,
  "범위는 실제 임대조건이다 (lh:…1166)",
);
assert.equal(
  R.isTransitionExampleRent({ deposit: "300만원", monthly: "8,750원" }, { allowMissingMonthly: true }),
  true,
  "감액 전환 예시(3.5%)의 8,750원도 같은 예시",
);
assert.equal(
  R.isTransitionExampleRent({ deposit: "300만원", monthly: "30만원" }, { allowMissingMonthly: true }),
  false,
  "월임대료가 실제 금액이면 임대조건이다",
);

// ── 2) 해설(guide.rent) → 임대조건 숫자 ────────────────────────────────
assert.deepEqual(
  R.termsFromGuideRent({ deposit: "300만원" }, { category: PURCHASE }),
  {},
  "매입임대에서 보증금 300만원만 남은 해설은 임대조건으로 쓰지 않는다 (1157)",
);
assert.deepEqual(
  R.termsFromGuideRent({ deposit: "300만원" }, { category: "국민임대" }),
  { depositMin: 3_000_000, depositMax: 3_000_000 },
  "국민임대는 같은 금액이라도 실제 임대조건일 수 있다",
);
assert.deepEqual(
  R.termsFromGuideRent({ deposit: "300만원" }),
  {},
  "유형을 모르면 보수적으로 적용한다 (isPurchaseLeaseCategory 의 기존 기준)",
);

// ── 3) 정상 공고를 오탐하지 않는가 — 2026-12-15 라이브 39건의 실제 값 ──
// (/api/programs·/llms.txt 에서 확인한 매입·전세임대 공고의 보증금·월세)
const REAL_PURCHASE = [
  { deposit: "60만원", monthly: "60만원" }, // lh:…1163 기숙사형 청년주택
  { deposit: "60만원", monthly: "1만원" }, // lh:…1150 기숙사형 청년주택
  { deposit: "100만원 ~ 200만원", monthly: "1만원" }, // lh:…1154·1160 청년 매입임대
  { deposit: "238만원 ~ 1,700만원", monthly: "20만원 ~ 22만원" }, // lh:…1166
  { deposit: "5,500만원", monthly: "" }, // sh:314674 서초구 특화형 매입임대
];
for (const rent of REAL_PURCHASE) {
  assert.notDeepEqual(
    R.termsFromGuideRent(rent, { category: PURCHASE }),
    {},
    `실제 임대조건은 그대로 쓴다: ${rent.deposit} / ${rent.monthly}`,
  );
  assert.equal(
    R.isTransitionExampleRent(rent, { allowMissingMonthly: true }),
    false,
    `예시로 보지 않는다: ${rent.deposit} / ${rent.monthly}`,
  );
}
// 다른 유형의 300만원대 보증금도 그대로 (영구임대 293만원~410만원 등)
assert.deepEqual(
  R.termsFromGuideRent({ deposit: "293만원 ~ 410만원", monthly: "5만원 ~ 9만원" }, { category: "영구임대" }),
  { depositMin: 2_930_000, depositMax: 4_100_000, rentMin: 50_000, rentMax: 90_000 },
);

// ── 4) 2차 가공 본문 첫 줄 — 같은 예시 구절을 걷어 낸다 ────────────────
const BODY_1157 = "<p>보증금 300만원 · 신혼부부, 한부모가족 대상 · 12월 16일까지 접수</p>";
const BODY_1105 =
  "<p>보증금 300만원 · 청년, 한부모가족, 고령자, 일반, 무주택세대구성원 대상 · 12월 23일까지 접수</p>";
assert.equal(
  R.stripTransitionExampleLead(BODY_1157, { category: PURCHASE, hasTerms: false }),
  "<p>신혼부부, 한부모가족 대상 · 12월 16일까지 접수</p>",
  "1157 — 보증금 300만원 구절만 빠진다",
);
assert.equal(
  R.stripTransitionExampleLead(BODY_1105, { category: PURCHASE, hasTerms: false }),
  "<p>청년, 한부모가족, 고령자, 일반, 무주택세대구성원 대상 · 12월 23일까지 접수</p>",
);
assert.equal(
  R.stripTransitionExampleLead("<p>보증금 300만원 · 월 1만원 · 신혼부부 대상</p>", {
    category: PURCHASE,
    hasTerms: false,
  }),
  "<p>신혼부부 대상</p>",
  "예시 금액이 두 덩이면 둘 다 걷어 낸다",
);
// 확정 금액(DB 칸)이 있는 글·다른 유형·예시가 아닌 금액은 그대로 둔다
assert.equal(
  R.stripTransitionExampleLead(BODY_1157, { category: PURCHASE, hasTerms: true }),
  BODY_1157,
  "공고문에서 읽은 확정 금액이 있으면 본문을 건드리지 않는다",
);
assert.equal(
  R.stripTransitionExampleLead(BODY_1157, { category: "국민임대", hasTerms: false }),
  BODY_1157,
  "매입·전세임대가 아니면 이 예시문이 없다",
);
assert.equal(
  R.stripTransitionExampleLead("<p>보증금 100만원~200만원 · 청년 대상</p>", { category: PURCHASE, hasTerms: false }),
  "<p>보증금 100만원~200만원 · 청년 대상</p>",
  "실제 보증금으로 시작하는 본문은 그대로",
);
assert.equal(
  R.stripTransitionExampleLead("<p>서울 215세대 모집</p>", { category: PURCHASE, hasTerms: false }),
  "<p>서울 215세대 모집</p>",
  "금액으로 시작하지 않으면 그대로",
);
assert.equal(
  R.stripTransitionExampleLead("<p>보증금 300만원</p>", { category: PURCHASE, hasTerms: false }),
  null,
  "걷어 내고 남는 말이 없으면 본문을 비운다",
);
assert.equal(R.stripTransitionExampleLead(null, { category: PURCHASE }), null);
assert.equal(R.stripTransitionExampleLead("", { category: PURCHASE }), null);

// ── 5) 상세 페이지가 이 가드를 실제로 쓰는가 ──────────────────────────
const page = read("app/post/[slug]/page.tsx");
assert.match(
  page,
  /termsFromGuideRent\(guide\?\.rent, \{ category: program\.category(?:, context: rentContext)? \}\)/,
  "해설 폴백에 유형(과 전환 예시 문맥)을 넘겨 예시를 거른다",
);
assert.match(
  page,
  /stripTransitionExampleLead\(본문HTML, \{ category: program\.category, hasTerms: 금액확정 \}\)/,
  "본문 첫 줄의 예시 금액도 걷어 낸다",
);
assert.match(
  page,
  /const 금액확정 = !!\(program\.deposit_min.*program\.rent_min/,
  "'확정 금액'은 DB 칸으로만 판단한다",
);
assert.match(page, /임대조건,\s*\n\s*정정대체: supersededBy/, "합쳐 둔 임대조건을 화면·JSON-LD 가 같이 쓴다");

// 상세의 임대조건 표·JSON-LD·계산기 프리필은 모두 post.임대조건 하나를 쓴다
const facts = read("components/RentalFacts.tsx");
assert.match(facts, /termsRange\(terms\?\.depositMin, terms\?\.depositMax\)/);
assert.match(page, /const amountFallback = rentalLine\(post\.임대조건\)/);
assert.match(page, /function rentalLd\(post: PostData\)[\s\S]{0,200}post\.임대조건/);

// 에이전트가 읽는 JSON API 두 곳도 같은 본문을 내보난다 — 같은 가구 적용
const db = read("lib/db.ts");
assert.ok(db.includes("stripTransitionExampleLead(row.content_html"), "목록 API 본문");
assert.ok(db.includes("hasTerms: !!(row.deposit_min"), "목록 API — 확정 금액은 DB 칸으로 본다");
const postApi = read("app/api/post/route.ts");
assert.ok(postApi.includes("stripTransitionExampleLead(program.content_html"), "상세 API 본문");

console.log("rent-example guard (2026-12-15) checks passed");
