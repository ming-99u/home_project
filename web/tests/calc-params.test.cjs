// 계산기 주소 파라미터·기준표·구조화 데이터 — lib/calc-params.ts · lib/calc-content.ts
// (node tests/calc-params.test.cjs)
const assert = require('node:assert/strict');
const { lib } = require('./_load-ts.cjs');

const params = lib('calc-params');
const content = lib('calc-content');

// ── 보증금 ↔ 월세: 주소의 값을 그대로 쓰되 모양이 틀리면 버린다 ─────────────
const deposit = params.parseDepositParams({
  deposit: '200,000,000',
  monthly: '150000',
  move: '10000000',
  rate: '3.5',
  limit: '20000000',
  mode: 'toDeposit',
  cat: '국민임대',
});
assert.deepEqual(deposit, {
  deposit: '200,000,000',
  monthly: '150,000',
  move: '10,000,000',
  rate: '3.5',
  limit: '20,000,000',
  mode: 'toDeposit',
  category: '국민임대',
});

// 배열로 오면 첫 값
assert.equal(params.parseDepositParams({ deposit: ['10000000', '20000000'] }).deposit, '10,000,000');

// 모르는 값은 아예 넣지 않는다 (화면 기본값 유지)
assert.deepEqual(params.parseDepositParams({ deposit: '0', rate: '0', mode: 'x', cat: '아파트' }), {});
assert.deepEqual(params.parseDepositParams({ deposit: '-100', rate: '21', cat: '전세임대' }), {});
assert.deepEqual(params.parseDepositParams({ move: 'abc' }), {}, '숫자가 없으면 버린다');
assert.equal(params.parseDepositParams({ limit: '2000000000000' }).limit, undefined, '1조 초과는 오타로 본다');

// ── 소득·자산: 가구원수 1~7, 자동차 0 허용 ────────────────────────────
assert.deepEqual(
  params.parseEligibilityParams({ household: '3', income: '5000000', asset: '150000000', vehicle: '0' }),
  { household: '3', income: '5,000,000', asset: '150,000,000', vehicle: '0' },
);
assert.equal(params.parseEligibilityParams({ household: '9' }).household, undefined);
assert.equal(params.parseEligibilityParams({ household: '0' }).household, undefined);

// ── 기준표: 값이 규칙에서 계산되는지 (2026년 공고 기준) ─────────────────
const rules = lib('calc-rules').DEFAULT_CALC_RULES;
const depositTable = content.depositReferenceTable(rules.deposit);
assert.equal(depositTable.rate, 3.5);
assert.equal(depositTable.rows.length, 6);
assert.equal(depositTable.rows[1].deposit, '1,000만원');
assert.equal(depositTable.rows[1].monthly, '3만원', '1,000만 × 3.5% ÷ 12 = 29,166 → 3만원');
assert.equal(depositTable.rows[2].monthly, '6만원');

const incomeTable = content.incomeReferenceTable(rules.eligibility);
assert.equal(incomeTable.year, 2026);
const third = incomeTable.rows.find((row) => row.household === '3인');
assert.equal(third.full, '816만 8,429원');
assert.equal(third.seventy, '571만 7,900원');
assert.equal(third.fifty, '408만 4,215원');
assert.equal(incomeTable.rows.at(-1).household, '7인 이상');

// ── 구조화 데이터: WebApplication + FAQPage 가 같은 답을 쓴다 ────────────
const jsonLd = content.calculatorJsonLd('deposit', {
  name: '보증금 ↔ 월세 전환 계산기',
  description: '설명',
  path: '/calculator/deposit',
  faq: content.DEPOSIT_FAQ,
});
const types = jsonLd['@graph'].map((node) => node['@type']);
assert.deepEqual(types, ['WebApplication', 'FAQPage', 'BreadcrumbList']);
const app = jsonLd['@graph'][0];
assert.equal(app.url, 'https://home.mmooaa.com/calculator/deposit');
assert.equal(app.isAccessibleForFree, true);
assert.equal(app.offers.price, '0');
assert.equal(jsonLd['@graph'][1].mainEntity.length, content.DEPOSIT_FAQ.length);
for (const item of content.DEPOSIT_FAQ.concat(content.ELIGIBILITY_FAQ)) {
  assert.ok(item.q.length > 5 && item.a.length > 20, item.q);
}

// ── 비교 글: 세 편이 서로 다른 주소이고, 표·출처·FAQ 가 비어 있지 않다 ────
const compare = lib('compare-content');
assert.ok(compare.COMPARE_PAGES.length >= 3);
assert.equal(new Set(compare.COMPARE_PAGES.map((page) => page.slug)).size, compare.COMPARE_PAGES.length);
for (const page of compare.COMPARE_PAGES) {
  // 제목이 두 유형을 부르는지 — 짧은 제목(shortTitle)을 그대로 쓰는 글도 있다
  assert.ok(page.title.includes(page.shortTitle) || (page.title.includes(page.a) && page.title.includes(page.b)), page.title);
  assert.ok(page.table.length >= 6, `${page.slug} 비교표`);
  for (const row of page.table) assert.ok(row.a && row.b, `${page.slug} ${row.label}`);
  assert.ok(page.sections.length >= 3, `${page.slug} 본문`);
  assert.ok(page.faq.length >= 3, `${page.slug} FAQ`);
  for (const source of page.sources) assert.ok(source.url.startsWith('https://'), source.url);
  assert.ok(page.categories.length >= 1);
}
assert.equal(compare.comparePageBySlug('happy-vs-national').a, '행복주택');
assert.equal(compare.comparePageBySlug('national-vs-permanent').b, '영구임대');
assert.equal(compare.comparePageBySlug('jeonse-vs-purchase').a, '전세임대');
assert.equal(compare.comparePageBySlug('nope'), undefined);

console.log('calc-params.test.cjs OK');
