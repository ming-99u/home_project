// 계산기 주소 파라미터 → 서버 HTML 요약 (lib/calc-summary.ts)
// (node tests/calc-summary.test.cjs)
const assert = require('node:assert/strict');
const { lib, data } = require('./_load-ts.cjs');

const summary = lib('calc-summary');
const DEPOSIT = JSON.stringify({ slug: 'deposit', rules: data('calc-rules').deposit });
const ELIGIBILITY = JSON.stringify({ slug: 'eligibility', rules: data('calc-rules').eligibility });

// ── 조건이 없으면 아무것도 넣지 않는다 (기본 화면은 그대로) ───────────────
assert.equal(summary.calcSummaryHtml('/calculator/deposit', {}, DEPOSIT), null);
assert.equal(summary.calcSummaryHtml('/calculator/deposit', { cat: '국민임대' }, DEPOSIT), null);
assert.equal(summary.calcSummaryHtml('/calculator/other', { deposit: '200000000' }, DEPOSIT), null);
assert.equal(summary.calcSummaryHtml('/calculator/deposit', { deposit: '200000000' }, '깨진 JSON'), null);

// ── 보증금 → 월세: 화면(DepositClient)과 같은 함수로 계산한다 ──────────────
// 2억 · 월 15만원에서 1,000만원을 3.5%로 옮기면 월 2만 9,000원이 준다
const html = summary.calcSummaryHtml(
  '/calculator/deposit',
  { deposit: '200000000', monthly: '150000', move: '10000000', rate: '3.5', mode: 'toMonthly' },
  DEPOSIT
);
assert.ok(html && html.startsWith('<p style='), '요약 문단을 만든다');
assert.ok(html.includes('주소에 담긴 조건 기준'));
assert.ok(html.includes('보증금 2억원'), html);
assert.ok(html.includes('월 15만원'), html);
assert.ok(html.includes('보증금 2억 1,000만원'), '바뀐 보증금');
assert.ok(html.includes('· 월 12만원이 됩니다'), '바뀐 월세 — 1만원 단위로 반올림한다');
assert.ok(html.includes('월 3만원 줄어요'), html);
assert.ok(html.includes('3.5%'), '쓴 이율을 적는다');

// 한도가 있으면 잘렸다고 적는다
const capped = summary.calcSummaryHtml(
  '/calculator/deposit',
  { deposit: '200000000', monthly: '150000', move: '50000000', rate: '3.5', limit: '20000000' },
  DEPOSIT
);
assert.ok(capped.includes('전환 한도 2,000만원까지만 적용했습니다.'), capped);

// 주소에 없는 칸은 화면 기본값으로 채운다 — 기본값이 곧 화면에 보이는 답이다
const rateOnly = summary.calcSummaryHtml('/calculator/deposit', { rate: '7' }, DEPOSIT);
assert.ok(rateOnly.includes('보증금 1억 9,000만원'), rateOnly);
assert.ok(rateOnly.includes('월 15만원'), rateOnly);

// 잘못된 값(0·음수)은 버리고 기본값을 쓴다 — lib/calc-params.ts 와 같은 규칙
const junk = summary.calcSummaryHtml('/calculator/deposit', { deposit: '-100', rate: '99' }, DEPOSIT);
assert.ok(junk.includes('보증금 1억 9,000만원'), junk);

// ── 소득·자산: 판정 결과를 유형별로 ────────────────────────────────
const eligibility = summary.calcSummaryHtml(
  '/calculator/eligibility',
  { household: '3', income: '5000000', asset: '150000000', vehicle: '0' },
  ELIGIBILITY
);
assert.ok(eligibility.includes('가구원 3인'), eligibility);
assert.ok(eligibility.includes('월 소득 500만원'), eligibility);
assert.ok(eligibility.includes('자동차 없음'), eligibility);
assert.ok(/신청 가능성이 있는 유형: .+\./.test(eligibility), eligibility);

// 자산이 한도를 넘으면 넘는 유형과 이유를 적는다
const overAsset = summary.calcSummaryHtml(
  '/calculator/eligibility',
  { household: '3', income: '5000000', asset: '400000000' },
  ELIGIBILITY
);
assert.ok(overAsset.includes('기준 초과'), overAsset);
assert.ok(overAsset.includes('자산'), overAsset);

// 소득이 아주 높으면 가능한 유형이 없다고 적는다
const none = summary.calcSummaryHtml('/calculator/eligibility', { income: '30000000' }, ELIGIBILITY);
assert.ok(none.includes('모든 유형의 기준을 넘습니다'), none);

// HTML 이스케이프 — 규칙 이름에 꺾쇠가 와도 문단이 깨지지 않는다
const payload = JSON.parse(ELIGIBILITY);
payload.rules.rules[0].label = '<script>x</script>';
const escaped = summary.calcSummaryHtml('/calculator/eligibility', { income: '30000000' }, JSON.stringify(payload));
assert.ok(!escaped.includes('<script>'), '꺾쇠는 이스케이프한다');

console.log('calc-summary checks passed');
