// lib/rental-calc.ts — 보증금·월세 전환과 소득·자산 자격 (node tests/rental-calc.test.cjs)
const assert = require('node:assert/strict');
const { lib } = require('./_load-ts.cjs');

const calc = lib('rental-calc');

// ── 보증금 → 월세: 3.5% 로 1,000만원 올리면 월 29만원 정도 줄어든다
const toMonthly = calc.convertRent({
  deposit: 190_000_000, monthly: 150_000, moveAmount: 10_000_000, rate: 3.5, mode: 'toMonthly',
});
assert.equal(toMonthly.newDeposit, 200_000_000);
assert.equal(toMonthly.monthlyDelta, -30_000, '10,000,000 × 3.5% ÷ 12 = 29,166 → 1만원 단위 3만원');
assert.equal(toMonthly.yearlySaving, 360_000);
assert.equal(toMonthly.capped, false);

// ── 전환 한도가 있으면 그만큼만 계산하고 표시한다
const capped = calc.convertRent({
  deposit: 190_000_000, monthly: 150_000, moveAmount: 30_000_000, rate: 3.5, mode: 'toMonthly', maxTransfer: 10_000_000,
});
assert.equal(capped.moved, 10_000_000);
assert.equal(capped.capped, true);
assert.equal(capped.newDeposit, 200_000_000);

// ── 월세 → 보증금: 월 15만원을 없애려면 15만×12÷7% ≈ 2,571만원
const toDeposit = calc.convertRent({
  deposit: 100_000_000, monthly: 150_000, moveAmount: 150_000, rate: 7, mode: 'toDeposit',
});
assert.equal(toDeposit.newMonthly, 0);
assert.ok(toDeposit.newDeposit >= 125_000_000 && toDeposit.newDeposit <= 126_000_000, String(toDeposit.newDeposit));

// 보증금이 모자라면 옮길 수 있는 만큼만
const short = calc.convertRent({
  deposit: 10_000_000, monthly: 150_000, moveAmount: 150_000, rate: 7, mode: 'toDeposit',
});
assert.ok(short.moved < 150_000);
assert.ok(short.invalid && short.invalid.includes('낮출 수 없어요'), short.invalid);

// 이율 0이면 계산하지 않는다(0으로 나누지 않는다)
const zero = calc.convertRent({ deposit: 10_000_000, monthly: 100_000, moveAmount: 1_000_000, rate: 0, mode: 'toDeposit' });
assert.ok(Number.isFinite(zero.newDeposit));

// ── 도시근로자 월평균소득 표 (2026년 공고 기준)
assert.equal(calc.incomeLimit(1, 100), 3_813_363);
assert.equal(calc.incomeLimit(2, 100), 5_866_270);
assert.equal(calc.incomeLimit(3, 70), Math.round(8_168_429 * 0.7));
assert.equal(calc.incomeLimit(7, 100), 9_906_263 + 579_278);

// ── 자격 판정: 국민임대 2인 가구, 소득 4,000,000 → 80% 한도 안
const rule = {
  label: '국민임대', note: '', incomePercent: { default: 70, byHousehold: { 1: 90, 2: 80 } },
  assetLimit: 345_000_000, vehicleLimit: 45_420_000,
};
const ok = calc.checkEligibility(rule, { household: 2, income: 4_000_000, asset: 150_000_000, vehicle: 20_000_000 });
assert.equal(ok.eligible, true);
assert.equal(ok.percent, 80);
assert.equal(ok.incomeLimit, 4_693_016);

// 소득이 넘으면 이유에 초과 금액이 나온다
const over = calc.checkEligibility(rule, { household: 2, income: 5_000_000, asset: 150_000_000, vehicle: 0 });
assert.equal(over.eligible, false);
assert.ok(over.overIncome > 0);
assert.match(over.reason, /월평균소득/);

// 자산·자동차도 각각 본다
const assetOver = calc.checkEligibility(rule, { household: 2, income: 3_000_000, asset: 400_000_000, vehicle: 0 });
assert.equal(assetOver.assetOk, false);
assert.equal(assetOver.incomeOk, true);
const carOver = calc.checkEligibility(rule, { household: 1, income: 2_000_000, asset: 0, vehicle: 50_000_000 });
assert.equal(carOver.vehicleOk, false);

// 금액 표기
assert.equal(calc.formatKrw(345_000_000), '3억 4,500만원');
assert.equal(calc.formatKrw(3_813_363), '381만 3,363원');
assert.equal(calc.formatKrw(150_000), '15만원');

// 입력 파싱
assert.equal(calc.parseWon('39,000,000'), 39_000_000);
assert.equal(calc.parseWon('3억 9천'), 300_009_000);
assert.equal(calc.parseWon('150만원'), 1_500_000);
assert.equal(calc.parseWon(''), 0);

// ── 월세를 0으로 만드는 보증금 (화면 "월세를 없애려면 보증금 약 …") ──
// 월 15만원 · 3.5% → 150,000 × 12 ÷ 0.035 = 51,428,571 → 1만원 단위 5,143만원
assert.equal(calc.depositToRemoveRent(150_000, 3.5), 51_430_000);
// 월 15만원 · 7%(월세→보증금 전환 이율) → 150,000 × 12 ÷ 0.07 = 25,714,285 → 2,571만원
assert.equal(calc.depositToRemoveRent(150_000, 7), 25_710_000);
// 월세 0원·이율 0%는 계산할 수 없다(문구를 숨긴다)
assert.equal(calc.depositToRemoveRent(0, 3.5), null);
assert.equal(calc.depositToRemoveRent(150_000, 0), null);
// 예전 버그: 월세 인하액(15만원)이 보증금처럼 나오지 않는지
assert.notEqual(calc.depositToRemoveRent(150_000, 3.5), 150_000);

// ── 방향별 기준 이율 (2026-12-05 이율 모순 수정) ──
// 한 화면에 "5,143만원"(입력 3.5%)과 "2,571만원"(안내 7%)이 같이 보이던 문제.
const rules = { defaultRateToMonthly: 3.5, defaultRateToDeposit: 7 };
assert.equal(calc.defaultRateFor('toMonthly', rules), 3.5);
assert.equal(calc.defaultRateFor('toDeposit', rules), 7);
// 보증금 → 월세 화면(input 3.5%)에서 "월세를 없애려면"은 월세 → 보증금 이율(7%)로 계산한다
assert.equal(calc.depositRateFor('toMonthly', 3.5, rules), 7);
assert.equal(calc.depositToRemoveRent(150_000, calc.depositRateFor('toMonthly', 3.5, rules)), 25_710_000);
// 월세 → 보증금 화면에서는 입력한 이율을 그대로 쓴다
assert.equal(calc.depositRateFor('toDeposit', 7, rules), 7);
assert.equal(calc.depositRateFor('toDeposit', 5.5, rules), 5.5);
assert.equal(calc.depositRateFor('toDeposit', 0, rules), 7, '빈 이율은 기준값');

console.log('rental-calc checks passed');

