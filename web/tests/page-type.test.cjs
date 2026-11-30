// lib/page-type.ts — 측정용 페이지 유형 구분 (node tests/page-type.test.cjs)
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const code = ts.transpileModule(fs.readFileSync(require('node:path').join(__dirname, '../lib/page-type.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const m = { exports: {} };
new Function('exports', 'require', 'module', code)(m.exports, require, m);
const t = m.exports.pageType;
const cases = {
  '/': 'home', '/post/cbe-welfare-1569968': 'detail',
  '/category/welfare': 'category', '/region/경기': 'region', '/latest': 'latest',
  '/privacy': 'trust', '/mypage': 'account', '/auth/login': 'account', '/menu': 'other',
};
for (const [path, want] of Object.entries(cases)) assert.equal(t(path), want, path);
console.log('Page type checks passed');
