// lib/adsense-report.ts — AdSense Management API v2 응답을 /admin/analytics 화면용으로 묶는 순수 함수 검사.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/adsense-report.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', code)(mod.exports, require, mod);
const {
  cellObjects, metricsOf, sumMetrics, isoDate, shiftDate, siteFilter, fillDays, buildReport, accountFromEnv, zeroMetrics,
} = mod.exports;

// ── 헤더 순서대로 cells 를 키로 바꾼다 ───────────────────────────────────────────
const report = (dimensions, metrics, rows, extra = {}) => ({
  headers: [
    ...dimensions.map((name) => ({ name, type: 'DIMENSION' })),
    ...metrics.map((name) => ({
      name,
      type: name === 'ESTIMATED_EARNINGS' ? 'METRIC_CURRENCY' : 'METRIC_TALLY',
      ...(name === 'ESTIMATED_EARNINGS' ? { currencyCode: 'KRW' } : {}),
    })),
  ],
  rows: rows.map((cells) => ({ cells: cells.map((value) => ({ value: String(value) })) })),
  ...extra,
});

const daily = report(
  ['DATE'],
  ['ESTIMATED_EARNINGS', 'PAGE_VIEWS', 'IMPRESSIONS', 'CLICKS'],
  [
    ['2026-11-30', 30, 100, 40, 2], // 오늘
    ['2026-11-29', 100, 200, 100, 5], // 어제
    ['2026-11-28', 0, 0, 0, 0],
    ['2026-11-25', 70, 300, 140, 7], // 7일 창(11-24~11-30) 안
    ['2026-11-10', 500, 1000, 500, 50], // 30일 안이지만 7일 밖
    ['2026-10-01', 9999, 9999, 9999, 999], // 기간 밖 — 합계에서 빠져야 한다
  ],
  { endDate: { year: 2026, month: 11, day: 30 } },
);

const objs = cellObjects(daily);
assert.equal(objs.length, 6);
assert.equal(objs[1].ESTIMATED_EARNINGS, '100');
assert.equal(objs[1].DATE, '2026-11-29');
// 헤더가 없으면 빈 배열
assert.deepEqual(cellObjects(undefined), []);
assert.deepEqual(cellObjects({}), []);

// ── 한 행의 지표: CTR = 클릭/노출, RPM = 수익/페이지뷰×1000, CPC = 수익/클릭 ─────
const m = metricsOf(objs[1]);
assert.equal(m.earnings, 100);
assert.equal(m.pageViews, 200);
assert.equal(m.impressions, 100);
assert.equal(m.clicks, 5);
assert.equal(m.ctr, 0.05);
assert.equal(m.rpm, 500); // 100 / 200 * 1000
assert.equal(m.cpc, 20); // 100 / 5
// 0 으로 나누지 않는다
assert.deepEqual(zeroMetrics(), { earnings: 0, pageViews: 0, impressions: 0, clicks: 0, ctr: 0, rpm: 0, cpc: 0 });
// 페이지뷰가 없는 표(광고 단위 등)는 노출 기준 RPM
const adUnit = metricsOf({ ESTIMATED_EARNINGS: '3', IMPRESSIONS: '1000', CLICKS: '2' });
assert.equal(adUnit.rpm, 3);

// ── 합계: 수치는 더하고 비율은 합계에서 다시 계산 (비율을 더하면 안 된다) ─────────
const s = sumMetrics([m, metricsOf(objs[0])]);
assert.equal(s.earnings, 130);
assert.equal(s.pageViews, 300);
assert.equal(s.clicks, 7);
assert.equal(s.impressions, 140);
assert.equal(s.ctr, 7 / 140);
assert.equal(s.rpm, (130 / 300) * 1000);
assert.equal(s.cpc, 130 / 7);
assert.deepEqual(sumMetrics([]), zeroMetrics());

// ── 날짜 ────────────────────────────────────────────────────────────────────
assert.equal(isoDate({ year: 2026, month: 1, day: 5 }), '2026-01-05');
assert.equal(isoDate({}), '');
assert.equal(isoDate(undefined), '');
assert.equal(shiftDate('2026-11-30', -6), '2026-11-24');
assert.equal(shiftDate('2026-11-01', -1), '2026-10-31');
assert.equal(shiftDate('2026-12-31', 1), '2027-01-01');

// ── 사이트 필터: URL 로 나갈 때 == 가 %3D%3D 로 인코딩된다 ──────────────────────
assert.equal(siteFilter('gov.mmiinngg.com'), 'OWNED_SITE_DOMAIN_NAME==gov.mmiinngg.com');
const q = new URLSearchParams();
q.append('filters', siteFilter('gov.mmiinngg.com'));
assert.equal(q.toString(), 'filters=OWNED_SITE_DOMAIN_NAME%3D%3Dgov.mmiinngg.com');

// ── 계정 이름 찾기: ADSENSE_ACCOUNT_ID → NEXT_PUBLIC_ADSENSE_ID(ca-pub-…) ──────
assert.equal(accountFromEnv({ accountId: 'pub-123' }), 'accounts/pub-123');
assert.equal(accountFromEnv({ accountId: 'accounts/pub-123' }), 'accounts/pub-123');
assert.equal(accountFromEnv({ pubId: 'ca-pub-1234567890123456' }), 'accounts/pub-1234567890123456');
assert.equal(accountFromEnv({}), null);

// ── 14일 채우기: 자료 없는 날은 0, 날짜는 오름차순 ──────────────────────────────
const filled = fillDays(
  [{ date: '2026-11-30', ...metricsOf(objs[1]) }, { date: '2026-11-28', ...metricsOf(objs[0]) }],
  '2026-11-30',
  14,
);
assert.equal(filled.length, 14);
assert.equal(filled[0].date, '2026-11-17');
assert.equal(filled[13].date, '2026-11-30');
assert.equal(filled[13].earnings, 100);
assert.equal(filled[11].earnings, 30); // 11-28
assert.equal(filled[12].earnings, 0); // 11-29 는 넘기지 않았다
assert.equal(filled[0].rpm, 0);

// ── 전체 묶기: 오늘·어제·7일·30일, 통화, 기간 밖 제외 ───────────────────────────
const built = buildReport({
  daily,
  adUnits: report(['AD_UNIT_NAME'], ['ESTIMATED_EARNINGS', 'IMPRESSIONS', 'CLICKS'], [
    ['상세 하단', 50, 500, 4],
    ['홈 상단', 150, 500, 9],
  ]),
  countries: report(['COUNTRY_NAME'], ['ESTIMATED_EARNINGS', 'IMPRESSIONS', 'CLICKS'], [['대한민국', 200, 1000, 13]]),
  platforms: report(['PLATFORM_TYPE_NAME'], ['ESTIMATED_EARNINGS', 'IMPRESSIONS', 'CLICKS'], [['휴대전화', 120, 800, 8], ['컴퓨터', 80, 200, 5]]),
  account: 'accounts/pub-123',
  domain: 'gov.mmiinngg.com',
  siteFiltered: true,
  fetchedAt: 'T',
});

assert.equal(built.currency, 'KRW');
assert.equal(built.account, 'accounts/pub-123');
assert.equal(built.domain, 'gov.mmiinngg.com');
assert.equal(built.siteFiltered, true);
assert.equal(built.fetchedAt, 'T');

// 오늘 = 기간 끝날(endDate) 행
assert.equal(built.periods.today.earnings, 30);
assert.equal(built.periods.yesterday.earnings, 100);
// 7일 = 11-24~11-30 → 30 + 100 + 0 + 70
assert.equal(built.periods.last7.earnings, 200);
assert.equal(built.periods.last7.pageViews, 600);
// 30일 = 11-01~11-30 → 7일 + 11-10 행 (기간 밖 10-01 은 빠진다)
assert.equal(built.periods.last30.earnings, 700);
assert.equal(built.periods.last30.impressions, 780); // 40+100+0+140+500
// 비율은 합계에서 다시
assert.equal(built.periods.last7.ctr, 14 / 280);

// 추이는 14일 고정
assert.equal(built.trend.length, 14);
assert.equal(built.trend[13].date, '2026-11-30');

// 상위 표는 수익 내림차순
assert.deepEqual(built.adUnits.map((r) => r.label), ['홈 상단', '상세 하단']);
assert.equal(built.adUnits[0].earnings, 150);
assert.equal(built.platforms.length, 2);
assert.deepEqual(built.platforms.map((r) => r.label), ['휴대전화', '컴퓨터']);
assert.equal(built.countries[0].label, '대한민국');

// 자료가 하나도 없을 때 (승인만 되고 광고가 아직 안 뜨는 날) — 0 으로, 깨지지 않는다
const empty = buildReport({
  daily: { headers: [{ name: 'DATE', type: 'DIMENSION' }, { name: 'ESTIMATED_EARNINGS', type: 'METRIC_CURRENCY', currencyCode: 'KRW' }], rows: [], endDate: { year: 2026, month: 11, day: 30 } },
  adUnits: {},
  countries: {},
  platforms: {},
  account: 'accounts/pub-123',
  domain: 'gov.mmiinngg.com',
  siteFiltered: false,
});
assert.equal(empty.periods.last30.earnings, 0);
assert.equal(empty.trend.length, 14);
assert.deepEqual(empty.adUnits, []);
assert.equal(empty.currency, 'KRW');
assert.equal(empty.siteFiltered, false);

// 기간 끝날도, 행도 없으면 추이는 비고 기간은 0
const bare = buildReport({ daily: {}, adUnits: {}, countries: {}, platforms: {}, account: 'a', domain: 'd', siteFiltered: true });
assert.deepEqual(bare.trend, []);
assert.equal(bare.periods.today.earnings, 0);
assert.equal(bare.currency, 'USD');

console.log('AdSense report checks passed');
