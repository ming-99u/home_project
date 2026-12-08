// 2026-12-04 이용자 체험 보고서에서 나온 공공임대모아 수정 사항 (node tests/ux-2026-12-04.test.cjs)
//
// 지키려는 것
//  1) 금액 표기 — 같은 값을 띄어쓰기만 달리 적은 원문이 "24,500만원 ~ 24,500 만원 이하"처럼 범위로 보이지 않는다
//  2) 과거 입주예정 — 2026년 모집 공고에 실린 2022.02·2018.04·2011.04 같은 옛 값은 화면에서 걸러진다
//  3) 건수 — 옛 분류 이름(매입임대·공공임대 등)도 6개 탭에 합쳐지고, 전체 = 탭 건수 합이다
//  4) 상세 상단 신청 바로가기 — 2026-12-08 걷었다 (글 맨 끝에만 남긴다)
//  5) 홈 공급 유형 칩 줄 — 휴대폰에서 가로 스크롤이라 페이지 폭을 밀지 않는다
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const ROOT = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const load = (rel) => {
  const code = ts
    .transpileModule(read(rel), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } })
    .outputText;
  const mod = { exports: {} };
  new Function("exports", "require", "module", code)(mod.exports, require, mod);
  return mod.exports;
};

// ── 1) 금액 표기 ──────────────────────────────────────────────
const { tidyAmountText, tidyUnitSpacing, isPastMoveIn, wonValue } = load("lib/display-format.ts");

assert.equal(tidyUnitSpacing("24,500 만원"), "24,500만원", "숫자와 단위 사이 공백은 없앤다");
assert.equal(tidyUnitSpacing("3억 4,500 만원"), "3억 4,500만원", "억 뒤 공백은 남긴다(읽기 좋게)");
assert.equal(
  tidyAmountText("총자산 계층별 24,500만원 ~ 24,500 만원 이하"),
  "총자산 24,500만원 이하",
  "같은 값 범위는 단일 값으로",
);
assert.equal(tidyAmountText("자동차 4,542만원 ~ 4,542 만원"), "자동차 4,542만원", "이하가 없어도 같으면 단일 값");
assert.equal(
  tidyAmountText("총자산 계층별 1억 800만원 ~ 3억 4,500만원 이하"),
  "총자산 계층별 1억 800만원 ~ 3억 4,500만원 이하",
  "실제로 다른 범위는 그대로 둔다",
);
assert.equal(wonValue("3억 4,500만원"), 345_000_000);
assert.equal(wonValue("24,500만원"), 245_000_000);

// ── 2) 과거 입주예정 ──────────────────────────────────────────
for (const past of ["2022.02", "2018.04", "2011.04"]) {
  assert.equal(isPastMoveIn(past, "2026-12-04"), true, `${past} 는 2026년 공고에서 과거다`);
}
assert.equal(isPastMoveIn("2027.03", "2026-12-04"), false, "앞으로의 입주예정은 남긴다");
assert.equal(isPastMoveIn("입주 시기 미정", "2026-12-04"), false, "연도가 없는 값은 과거로 보지 않는다");
assert.equal(isPastMoveIn("2022.02", null), false, "기준일을 모르면 숨기지 않는다");

const rentalFacts = read("components/RentalFacts.tsx");
assert.match(rentalFacts, /isPastMoveIn\(String\(value\), referenceDate\)/, "상세 일정에서도 과거 입주예정을 거른다");
assert.match(rentalFacts, /공고문 확인/, "금액이 비어도 '공고문 확인' 자리를 남긴다");

// ── 3) 건수 ───────────────────────────────────────────────────
const { canonicalCategory, categoryDbValues, DB_CATEGORY_VALUES } = load("lib/constants.ts");
assert.equal(canonicalCategory("매입임대"), "매입·전세임대");
assert.equal(canonicalCategory("통합공공임대"), "국민임대");
assert.equal(canonicalCategory("행복주택"), "행복주택");
assert.equal(canonicalCategory("가정어린이집"), "", "6종에 없는 분류는 빈 값");
assert.deepEqual(categoryDbValues("매입·전세임대").sort(), ["매입·전세임대", "매입임대", "전세임대"].sort());
assert.ok(DB_CATEGORY_VALUES.includes("공공임대"));

const statsCode = read("lib/stats.ts");
assert.match(statsCode, /canonicalCategory\(row\.category\)/, "통계가 옛 분류 이름을 6종으로 맞춘다");
assert.match(statsCode, /const total = Object\.values\(byCategory\)/, "전체 건수는 탭 건수의 합");

const dbCode = read("lib/db.ts");
assert.match(dbCode, /categoryDbValues\(params\.cat\)/, "목록 필터도 옛 이름을 함께 본다");
assert.match(dbCode, /\.in\("category", DB_CATEGORY_VALUES\)/, "6종 밖 분류는 목록에서 뺀다");

// ── 4) 상세 상단 신청 바로가기 — 2026-12-08 걷었다 ─────────────────────────────
//  공식 원문·신청 링크는 본문·해설·서류·후기·관련 공고를 모두 읽은 글 맨 끝(apply-cta)에만 둔다.
//  실제 신청은 공사 사이트에서 하므로 버튼은 지우지 않고 자리만 내렸다.
const post = read("app/post/[slug]/page.tsx");
assert.doesNotMatch(post, /place: "top"/, "첫 화면(제목 카드)에 외부 신청 버튼을 두지 않는다");
assert.match(post, /place: "body"/, "글 맨 끝의 신청 버튼은 남긴다");
assert.match(post, /applyAnchor/, "본문 '신청 방법'으로 바로 가는 내부 길은 남긴다");
const trustIdx = post.indexOf("<TrustBox");
const ctaIdx = post.indexOf('<Card id="apply-cta"');
assert.ok(trustIdx > 0 && ctaIdx > trustIdx, "신청 카드는 신뢰 박스 뒤 — 글 맨 끝에 둔다");
const quickSection = read("components/ProgramGuideSections.tsx");
assert.match(quickSection, /quick\.amount \|\| fallbackAmount \|\| "공고문 확인"/, "한눈에 보기의 '얼마'가 비지 않는다");

// ── 5) 홈 공급 유형 칩 줄 ─────────────────────────────────────
const css = read("app/globals.css");
assert.match(css, /\.quick-categories\{display:flex;overflow-x:auto/, "휴대폰에서 칩 줄은 가로 스크롤");

console.log("ux-2026-12-04: ok");
