// 스크롤 도우미·전역 스크롤 설정 — 화면 전환과 목록 이동이 서로를 방해하지 않게 (node tests/scroll-behavior.test.cjs)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.join(__dirname, '..');
const load = (rel) => {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const m = { exports: {} };
  new Function('exports', 'require', 'module', code)(m.exports, require, m);
  return m.exports;
};

// 1. 도우미 — 브라우저(window)가 없는 곳에서도 터지지 않고, 모션 줄이기가 아니면 smooth
const scroll = load('lib/scroll.ts');
assert.equal(typeof scroll.scrollBehavior, 'function');
assert.equal(scroll.scrollBehavior(), 'auto', 'window 없이 부르면 즉시 이동');

const calls = [];
global.window = {
  matchMedia: () => ({ matches: false }), // 모션 줄이기를 켜지 않은 사용자
  scrollTo: (opts) => calls.push(opts),
};
assert.equal(scroll.scrollBehavior(), 'smooth');
scroll.scrollToTop();
assert.deepEqual(calls.pop(), { top: 0, behavior: 'smooth' });
window.matchMedia = () => ({ matches: true }); // 모션 줄이기 사용자
assert.equal(scroll.scrollBehavior(), 'auto');
scroll.scrollToTop();
assert.deepEqual(calls.pop(), { top: 0, behavior: 'auto' });

// 2. 전역 smooth 는 없다 — 라우트 전환의 즉시 스크롤(0, 0)을 방해하지 않도록
const css = fs.readFileSync(path.join(root, 'app/globals.css'), 'utf8');
assert.ok(!/html\s*\{[^}]*scroll-behavior/.test(css), 'html 에 scroll-behavior 를 다시 넣지 않는다');
// 부드럽게 움직일 곳은 컴포넌트가 직접 요청한다
const home = fs.readFileSync(path.join(root, 'app/HomeClient.tsx'), 'utf8');
const pagination = home.split('results-pagination')[1] || '';
assert.ok(pagination.includes('label="← 이전"') && pagination.includes('label="다음 →"'), '페이지 버튼이 있다');
assert.equal((pagination.match(/\{scroll: true\}/g) || []).length, 2, '이전·다음 모두 목록 위로 올라간다');
const nav = fs.readFileSync(path.join(root, 'components/NavBar.tsx'), 'utf8');
assert.ok(nav.includes('scrollToTop()'), '보고 있는 탭을 다시 누르면 맨 위로');
assert.ok((nav.match(/onClick=\{onTabClick\(l\.href\)\}/g) || []).length === 2, '데스크톱 탭과 모바일 독바 모두');

// 3. 상세 하단 고정 신청 바는 없다 (2026-11-30 제거) — 본문 링크로만
const post = fs.readFileSync(path.join(root, 'app/post/[slug]/page.tsx'), 'utf8');
assert.ok(!post.includes('StickyApplyBar'), '상세에 하단 고정 바를 다시 붙이지 않는다');
assert.ok(!/^\.mobile-cta\s*\{/m.test(css), '.mobile-cta 규칙도 함께 걷었다');

console.log('Scroll behavior checks passed');
