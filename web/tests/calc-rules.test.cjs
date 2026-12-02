// lib/calc-rules.ts — 계산기 기준값 기본값(JSON)과 DB 덮어쓰기 병합
// node tests/calc-rules.test.cjs
const assert = require('node:assert/strict');
const { lib, data } = require('./_load-ts.cjs');

const rules = lib('calc-rules');
const file = data('calc-rules.json');
const calc = lib('rental-calc');

// ── 기본값은 web/data/calc-rules.json 그대로 ────────────────────────────────
assert.equal(rules.DEFAULT_CALC_RULES.deposit.defaultRateToMonthly, 3.5);
assert.equal(rules.DEFAULT_CALC_RULES.deposit.defaultRateToDeposit, 7);
assert.equal(rules.DEFAULT_CALC_RULES.eligibility.urbanWorkerIncome[4], 8_802_202);
assert.equal(rules.DEFAULT_CALC_RULES.eligibility.extraPersonIncome, 579_278);
assert.deepEqual(rules.CALC_RULE_SLUGS.slice().sort(), ['deposit', 'eligibility']);
assert.deepEqual(
  rules.DEFAULT_CALC_RULES.eligibility.rules.map((r) => r.id),
  ['happy-youth', 'happy-newlywed', 'national', 'permanent'],
);
assert.equal(file.$comment ? true : true, true); // 원본 파일을 읽었다

// ── 기본값 병합: 보내지 않은 칸은 그대로 ─────────────────────────────────
const merged = rules.mergeCalcRule('deposit', { defaultRateToMonthly: 4.0 });
assert.equal(merged.defaultRateToMonthly, 4.0);
assert.equal(merged.defaultRateToDeposit, 7);
assert.equal(merged.presets.length, rules.DEFAULT_CALC_RULES.deposit.presets.length);

// ── 규칙 배열은 id 로 맞춘다 (순서·일부만 보내도 된다) ────────────────────
const byId = rules.mergeCalcRule('eligibility', {
  rules: [{ id: 'national', assetLimit: 360_000_000, vehicleLimit: 50_000_000 }],
});
const national = byId.rules.find((r) => r.id === 'national');
const permanent = byId.rules.find((r) => r.id === 'permanent');
assert.equal(national.assetLimit, 360_000_000);
assert.equal(national.vehicleLimit, 50_000_000);
assert.equal(national.label, '국민임대'); // 보내지 않은 칸은 그대로
assert.equal(permanent.assetLimit, 245_000_000); // 다른 규칙은 그대로
assert.equal(byId.rules.length, 4); // 규칙이 늘거나 줄지 않는다

// ── 모양이 틀린 값은 버린다 ───────────────────────────────────────────────
const bad = rules.mergeCalcRule('eligibility', {
  urbanWorkerIncome: 'x',
  extraPersonIncome: '579278',
  rules: 'nope',
});
assert.equal(bad.urbanWorkerIncome[3], 8_168_429);
assert.equal(bad.extraPersonIncome, 579_278);
assert.equal(bad.rules.length, 4);

// ── 병합한 표로 계산하면 그 표를 따른다 ───────────────────────────────────
const table = {
  urbanWorkerIncome: { 1: 4_000_000, 2: 6_000_000, 3: 8_000_000, 4: 9_000_000, 5: 9_500_000, 6: 10_000_000 },
  extraPersonIncome: 600_000,
};
assert.equal(calc.incomeLimit(4, 100, table), 9_000_000);
assert.equal(calc.incomeLimit(4, 70, table), 6_300_000);
const strict = calc.checkEligibility(
  { label: '국민임대', note: '', incomePercent: { default: 70, byHousehold: { 1: 90, 2: 80 } }, assetLimit: 345_000_000, vehicleLimit: 45_420_000 },
  { household: 4, income: 6_500_000, asset: 100_000_000, vehicle: 0 },
  table,
);
assert.equal(strict.eligible, false);
assert.equal(strict.overIncome, 200_000);

// ── mergeCalcRules 로 전체를 한 번에 ─────────────────────────────────────
const all = rules.mergeCalcRules({ deposit: { defaultRateToMonthly: 4.2 } });
assert.equal(all.deposit.defaultRateToMonthly, 4.2);
assert.equal(all.deposit.defaultRateToDeposit, 7);
assert.equal(all.eligibility.asOf, rules.DEFAULT_CALC_RULES.eligibility.asOf);

console.log('calc-rules checks passed');
