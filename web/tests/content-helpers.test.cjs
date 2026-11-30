// lib/program-guide.ts — 해설(guide) 파싱: 후기·체크리스트·팁 (node tests/content-helpers.test.cjs)
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
function load(file) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib', file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const m = { exports: {} };
  new Function('exports', 'require', 'module', code)(m.exports, (id) => (id.startsWith('./') ? load(id.slice(2) + '.ts') : require(id)), m);
  return m.exports;
}
// 후기(reviews) — https·작성 연월·최대 3개, 단축·광고 링크 거부
const pg = load('program-guide.ts');
const parsed = pg.parseGuide({
  reviews: [
    { summary: '주민센터 방문 신청 후 약 2주 만에 첫 지급을 받았다는 후기예요.', site: '네이버 블로그', url: 'https://blog.naver.com/a/1', date: '2026-09' },
    { summary: '단축 링크', site: 'x', url: 'https://bit.ly/abc', date: '2026-09' },
    { summary: '날짜 없음', site: 'x', url: 'https://blog.example.com/2' },
    { summary: 'http 링크', site: 'x', url: 'http://blog.example.com/3', date: '2026-01' },
    { summary: '둘', site: '티스토리', url: 'https://a.tistory.com/1', date: '2025-12-03' },
    { summary: '셋', site: '티스토리', url: 'https://b.tistory.com/1', date: '2026-02' },
    { summary: '넷', site: '티스토리', url: 'https://c.tistory.com/1', date: '2026-03' },
  ],
});
assert.equal(parsed.reviews.length, 3);

// 체크리스트 관계 — any 는 "이 중 하나", 모르면 all. 항목 없으면 mode 도 없다
assert.equal(pg.parseGuide({ checklist: ['외국인등록증이 있나요?', '귀화했나요?'], checklist_mode: 'any' }).checklistMode, 'any');
assert.equal(pg.parseGuide({ checklist: ['만 19~34세인가요?'] }).checklistMode, 'all');
assert.equal(pg.parseGuide({ checklist: ['a'], checklist_mode: 'weird' }).checklistMode, 'all');
assert.equal(pg.parseGuide({ faq: [{ q: 'q', a: 'a' }] }).checklistMode, undefined);
assert.deepEqual(parsed.reviews.map((r) => r.site), ['네이버 블로그', '티스토리', '티스토리']);
assert.equal(parsed.reviews[1].date, '2025-12');
console.log('Review parsing checks passed');

// 회원 후기 팁(site_tips) — 사이트 후기에서 정리한 문장만, 최대 4개, 문자열·{text} 둘 다 받는다
const siteTips = pg.parseGuide({
  site_tips: ['등본은 미리 떼어 두세요', { text: '신청부터 입금까지 3주 걸렸어요' }, { text: '  ' }, '다섯'],
});
assert.deepEqual(siteTips.siteTips, ['등본은 미리 떼어 두세요', '신청부터 입금까지 3주 걸렸어요', '다섯']);
assert.equal(pg.parseGuide({ site_tips: [1, null, {}] }), null); // 쓸 만한 문장이 없으면 칸도 없다
assert.equal(pg.parseGuide({ site_tips: Array.from({ length: 6 }, (_, i) => `팁 ${i}`) }).siteTips.length, 4);
console.log('Site tip parsing checks passed');
