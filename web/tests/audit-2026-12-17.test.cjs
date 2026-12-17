// 2026-12-17 이용자 점검 — 장기전세 상세의 '월세 없음' 모순과 계산기 프리필 배선.
//
// 1) gh:930·931·lh:…1224 같은 장기전세 글은 같은 화면에서
//      '얼마'  : "보증금 3억 893만 5,000원, 월세는 없습니다"
//      '임대조건' 월임대료 : "공고문 확인"
//    이라고 적어 서로 모순이었다. 해설이 월세 없음을 말하면 '없음 (보증금만)' 으로 적는다.
// 2) 상세의 계산기 버튼이 `?cat=` 만 넘겨 공고문 숫자를 사용자가 다시 입력해야 했다.
//    임대조건·전환이율을 주소에 싣고, 월세가 없는 글은 '보증금 마련' 링크로 보낸다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { lib } = require('./_load-ts.cjs');

const web = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');
const R = lib('rental-terms');

// ── 1) 월세 없음 판정 ────────────────────────────────────────
assert.equal(
  R.noMonthlyRent({ quick: { amount: '임대보증금 3억 893만 5,000원, 월세는 없습니다. 계약금 10%(3,089만 3,000원)를 내고 잔금은 입주할 때 냅니다' } }),
  true,
  'gh:930 — "월세는 없습니다" 를 월세 없음으로 읽는다',
);
assert.equal(R.noMonthlyRent({ quick: { amount: '보증금 2억 2,413만 3,000원에 월세가 없고' } }), true);
assert.equal(R.noMonthlyRent({ rent: { deposit: '보증금 3억', monthly: '', conversion: '월세 없이 보증금만' } }), true);
// 월세가 있는 글은 건드리지 않는다 — sh:314144 안심주택은 월 12만원~21만원이다
assert.equal(R.noMonthlyRent({ quick: { amount: '보증금 992만원~1,550만원 · 월 12만원~21만원' } }), false);
assert.equal(R.noMonthlyRent({}), false);
assert.equal(R.noMonthlyRent(null), false);

// ── 2) 계산기 프리필 ─────────────────────────────────────────
// DB 칸에 보증금·월세가 있으면 둘 다 싣는다(전환이율도)
assert.equal(
  R.calculatorHref({ depositMin: 18_576_000, rentMin: 100_620 }, '행복주택', 6),
  '/calculator/deposit?deposit=18576000&monthly=100620&cat=%ED%96%89%EB%B3%B5%EC%A3%BC%ED%83%9D&rate=6',
);
// 월세가 없는 장기전세 — 보증금만 실어 보낸다(월세 칸에 화면 기본값 15만원이 보이지 않게 monthly=0)
assert.equal(
  R.depositPlanHref({ depositMin: 308_935_000, depositMax: 308_935_000 }, '장기전세·안심주택'),
  '/calculator/deposit?deposit=308935000&monthly=0&cat=%EC%9E%A5%EA%B8%B0%EC%A0%84%EC%84%B8%C2%B7%EC%95%88%EC%8B%AC%EC%A3%BC%ED%83%9D',
);
assert.equal(R.depositPlanHref(null), '');
assert.equal(R.depositPlanHref({ rentMin: 100_000 }), '', '보증금이 없으면 보낼 값이 없다');

// ── 3) 화면 배선 — 회귀 방지 ─────────────────────────────────
const facts = read('components/RentalFacts.tsx');
assert.match(facts, /noMonthlyRent\(guide\)/, 'RentalFacts 가 해설의 월세 없음을 읽어야 한다');
assert.match(facts, /없음 \(보증금만\)/, '월세가 없으면 "공고문 확인" 대신 "없음 (보증금만)"');
assert.match(facts, /월세 없이 보증금만 냅니다/, '같은 카드의 안내문도 월세 없음에 맞춘다');

const compare = read('components/CompareLinks.tsx');
assert.match(compare, /calculatorHref\(terms, category, rate\)/, '상세 → 계산기 링크에 임대조건을 싣는다');
assert.match(compare, /depositPlanHref\(terms, category, rate\)/, '월세 없는 글은 보증금 마련 링크로 보낸다');
assert.match(compare, /보증금 마련 계산/, '그 링크의 이름');

const page = read('app/post/[slug]/page.tsx');
assert.match(
  page,
  /<CompareLinks[\s\S]{0,200}terms=\{post\.임대조건\}[\s\S]{0,200}rate=\{conversionRate\(post\.해설\?\.rent\)\}/,
  '상세 화면이 임대조건·이율을 CompareLinks 에 넘긴다',
);

console.log('audit-2026-12-17: ok');
