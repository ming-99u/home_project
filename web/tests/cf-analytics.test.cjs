// lib/cf-analytics.ts summarize — Cloudflare GraphQL 응답을 /admin 화면용으로 묶는다.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/cf-analytics.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', code)(mod.exports, require, mod);
const { summarize, FREE_DAILY_REQUESTS, FREE_CPU_MS } = mod.exports;

const row = (date, scriptName, status, requests, errors = 0, p50 = 0, p99 = 0) => ({
  dimensions: { date, scriptName, status }, sum: { requests, errors }, quantiles: { cpuTimeP50: p50, cpuTimeP99: p99 },
});
const rows = [
  row('2026-11-24', 'home-project', 'success', 500, 1, 9000, 200000),
  row('2026-11-25', 'home-project', 'success', 734, 0, 11672, 362046),
  row('2026-11-25', 'home-project', 'clientDisconnected', 7),
  row('2026-11-25', 'home-project', 'exceededCpu', 3, 3),
  row('2026-11-25', '__unknown__', 'success', 928, 0, 665, 1825),
  row('2026-11-25', 'home-project-preview', 'success', 8, 0, 96754, 278075),
];
const zone = [
  { dimensions: { date: '2026-11-25' }, sum: { requests: 357, cachedRequests: 62, pageViews: 27, threats: 2 }, uniq: { uniques: 22 } },
  { dimensions: { date: '2026-11-24' }, sum: { requests: 100, cachedRequests: 10, pageViews: 5, threats: 0 }, uniq: { uniques: 4 } },
];
const m = summarize(rows, zone, '2026-11-25', 'T');

// 운영 → 미리보기 → 정적 순서, 사람이 읽는 이름
assert.deepEqual(m.workers.map((w) => w.name), ['home-project', 'home-project-preview', '__unknown__']);
assert.equal(m.workers[0].label, '운영');
assert.equal(m.workers[2].label, '정적 파일·기타');

const prod = m.workers[0];
// 오늘만 오늘 칸에, 7일 칸은 전부
assert.equal(prod.today.requests, 744);
assert.equal(prod.week.requests, 1244);
assert.equal(prod.today.errors, 3);
assert.equal(prod.week.errors, 4);
// CPU 는 마이크로초 → ms(소수 한 자리), 정상 응답 묶음 기준
assert.equal(prod.today.cpuP50Ms, 11.7);
assert.equal(prod.today.cpuP99Ms, 362);
// 정상 말고는 상태별로 센다
assert.deepEqual(prod.today.problems, { clientDisconnected: 7, exceededCpu: 3 });

// 무료 한도는 계정 전체 — 모든 Worker 오늘 합
assert.equal(m.todayRequests, 744 + 8 + 928);
assert.equal(FREE_DAILY_REQUESTS, 100000);
assert.equal(FREE_CPU_MS, 10);

// 도메인 일별은 날짜 오름차순
assert.deepEqual(m.zone.daily.map((d) => d.date), ['2026-11-24', '2026-11-25']);
assert.equal(m.zone.daily[1].uniques, 22);

// 빈 응답
const e = summarize([], [], '2026-11-25');
assert.deepEqual(e.workers, []);
assert.equal(e.todayRequests, 0);

console.log('cf-analytics summarize checks passed');
