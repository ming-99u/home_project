// components/NavBar.tsx — 모바일에서도 로그인 버튼이 늘 보이는지, 복지모아 잔재가 없는지
//
// 2026-12-01 공공임대모아를 만들 때 복지모아 코드를 가져오면서 로고·이름이 '복지모아' 로 남아 있었고,
// 모바일에서 로그인 버튼이 숨는 회귀가 있었다. 화면을 직접 보지 않고도 잡히도록 소스를 검사한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const read = (...p) => fs.readFileSync(path.join(root, ...p), 'utf8');

// ── NavBar: 로그인 버튼은 endContent 안에 있고, hidden 으로 감싸지 않는다 ──
const nav = read('components', 'NavBar.tsx');
assert.ok(/endContent=\{/.test(nav), '로그인·시작하기 버튼은 endContent 에 있다');
const end = nav.slice(nav.indexOf('endContent={'), nav.indexOf('endContent={') + 700);
assert.ok(/label="로그인"/.test(end), 'endContent 에 로그인 버튼이 있다');
assert.ok(/label="시작하기"/.test(end), 'endContent 에 시작하기 버튼이 있다');
assert.equal(/hidden[^"]*"[^>]*label="로그인"/.test(end), false, '로그인 버튼을 hidden 처리하지 않는다');
// 모바일 메뉴(하단)는 별도로 늘 떠 있어야 한다 — 데스크톱 탭만 hidden 이다
assert.ok(/<div className="hidden md:contents">/.test(nav), '데스크톱 탭만 md 미만에서 숨는다');
assert.ok(/className="mobile-nav"/.test(nav), '모바일 하단 메뉴가 있다');

// globals.css 가 로그인 버튼(또는 상단 내비 오른쪽 영역)을 모바일에서 숨기지 않는지
const css = read('app', 'globals.css');
const mobileBlock = css.slice(css.indexOf('@media(max-width:767px)'));
assert.equal(/top-nav|endContent/i.test(mobileBlock), false, '모바일 미디어쿼리가 상단 내비 오른쪽 영역을 건드리지 않는다');

// ── 복지모아 잔재 ────────────────────────────────────────────
for (const [file, text] of [
  ['components/AuthShell.tsx', read('components', 'AuthShell.tsx')],
  ['public/sw.js', read('public', 'sw.js')],
  ['lib/site.ts', read('lib', 'site.ts')],
]) {
  assert.equal(/복지모아|복지알리미|gov\.mmiinngg\.com/.test(text), false, `${file} 에 복지모아 잔재가 없다`);
}
assert.ok(/공공임대모아/.test(read('components', 'AuthShell.tsx')), 'AuthShell 로고는 공공임대모아');
assert.ok(/>공<span/.test(read('components', 'AuthShell.tsx')), "AuthShell 로고 글자는 '공'");

console.log('nav-login checks passed');
