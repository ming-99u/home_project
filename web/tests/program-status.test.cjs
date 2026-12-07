// lib/program-status.ts — 목록·검색·상세가 어떤 programs.status 를 읽는지 한 곳에서 정한다.
// 마감 정리가 내린 글(status='expired')이 목록·검색·추천·비교·사이트맵에 새어 나가지 않는지 확인한다.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/program-status.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', code)(mod.exports, require, mod);
const { VISIBLE_STATUS, EXPIRED_STATUS, DETAIL_STATUS, isExpired } = mod.exports;

assert.deepEqual([...VISIBLE_STATUS].sort(), ['draft', 'published']);
assert.ok(!VISIBLE_STATUS.includes('expired'), '마감으로 내린 글은 목록·검색 상태에 들어가면 안 된다');
assert.ok(!VISIBLE_STATUS.includes('error'), '수집·발행 실패 글은 화면에 내지 않는다');
// AI 2차 가공 대기(pending)·건너뜀(skipped) 글은 목록에도 상세에도 나오면 안 된다 (docs/ai-refine.md)
for (const hidden of ['pending', 'skipped']) {
  assert.ok(!VISIBLE_STATUS.includes(hidden) && !DETAIL_STATUS.includes(hidden), `${hidden} 글은 화면에 내지 않는다`);
}
assert.equal(EXPIRED_STATUS, 'expired');
// 상세는 마감된 글도 읽는다 — "마감된 지원사업" 안내를 보여 주려고
assert.deepEqual(DETAIL_STATUS, [...VISIBLE_STATUS, 'expired']);
assert.equal(isExpired('expired'), true);
assert.equal(isExpired('published'), false);
assert.equal(isExpired('draft'), false);
assert.equal(isExpired(null), false);
assert.equal(isExpired(undefined), false);
console.log('program-status checks passed');
