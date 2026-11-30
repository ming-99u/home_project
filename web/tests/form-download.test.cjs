// 서식 다운로드 안내 페이지 — 서식 번호 고르기·주소 만들기(lib/form-download.ts)와
// 광고 지면 정책(lib/ad-policy.ts)을 확인한다 (node tests/form-download.test.cjs).
//
// 이 페이지는 쿼리로 파일 주소를 받지 않는다. 글(slug)+서식 번호(i)만 받아 DB 목록에서 고르므로,
// 번호 해석이 느슨하면("1abc" → 1) 다른 파일을 조용히 보여 주게 된다 — 그 경계를 여기서 못 박는다.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

function load(rel) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  const localRequire = (id) => (id.startsWith('./') ? load(`../lib/${id.slice(2)}.ts`) : require(id));
  new Function('exports', 'require', 'module', code)(mod.exports, localRequire, mod);
  return mod.exports;
}

const { parseFormIndex, pickForm, otherForms, downloadPath, MAX_FORM_INDEX } = load('../lib/form-download.ts');
const { allowedSurfaces, isAllowed, showsNotOfficialNotice } = load('../lib/ad-policy.ts');

// ── ?i= 해석 ────────────────────────────────────────────────
assert.equal(parseFormIndex(undefined), 0, 'i 가 없으면 첫 번째 서식');
assert.equal(parseFormIndex(''), 0);
assert.equal(parseFormIndex('0'), 0);
assert.equal(parseFormIndex('3'), 3);
assert.equal(parseFormIndex(String(MAX_FORM_INDEX)), MAX_FORM_INDEX);
assert.equal(parseFormIndex(['2', '5']), 2, 'i 가 여러 번 오면 첫 값만 ( Next 는 배열로 준다 )');
for (const bad of ['8', '9', '-1', '1.5', '1abc', ' 1', '+1', '01', 'x', 'null']) {
  assert.equal(parseFormIndex(bad), null, `범위 밖·모양이 다른 번호는 null: ${bad}`);
}

// ── 서식 고르기 ─────────────────────────────────────────────
const url = (n) => `https://www.bokjiro.go.kr/ssis-tbu/CmmFileUtil/siteQnaInfoDownload.do?atcflId=${n}`;
const forms = [
  { name: '신청서.hwp', url: url(1) },
  { name: '조례.pdf', url: url(2) },
  { name: '개인정보동의서.hwp', url: url(3) },
];
assert.deepEqual(pickForm(forms, 0), forms[0]);
assert.deepEqual(pickForm(forms, 2), forms[2]);
assert.equal(pickForm(forms, 3), null, '범위 밖 번호');
assert.equal(pickForm(forms, -1), null);
assert.equal(pickForm(undefined, 0), null, '서식이 없는 글');
assert.equal(pickForm([{ name: '신청서.hwp', url: 'http://example.com/a.hwp' }], 0), null, 'https 가 아니면 내보내지 않는다');
assert.equal(pickForm([{ name: '', url: url(9) }], 0), null, '이름이 없는 서식');

// ── 같은 글의 다른 서식 ─────────────────────────────────────
const others = otherForms(forms, 1);
assert.deepEqual(others.map((o) => o.index), [0, 2], '지금 보는 서식은 빼고 원래 번호를 유지한다');
assert.deepEqual(others.map((o) => o.form.name), ['신청서.hwp', '개인정보동의서.hwp']);
assert.deepEqual(otherForms(forms, 0).map((o) => o.index), [1, 2]);
assert.deepEqual(otherForms([forms[0]], 0), [], '서식이 하나면 다른 서식 칸이 없다');
assert.deepEqual(otherForms(undefined, 0), []);

// ── 다운로드 안내 주소 ──────────────────────────────────────
assert.equal(downloadPath('abc-123', 0), '/post/abc-123/download?i=0');
assert.equal(downloadPath('하동형-육아수당-지원사업-85521f9c', 2), `/post/${encodeURIComponent('하동형-육아수당-지원사업-85521f9c')}/download?i=2`);
assert.ok(downloadPath('a/b', 1).startsWith('/post/a%2Fb/download'), '슬러그에 들어간 / 도 주소를 흔들지 않는다');

// ── 광고 지면 정책 ─────────────────────────────────────────
assert.deepEqual(allowedSurfaces('/post/abc/download'), ['in-article', 'side', 'footer'], '서식 안내는 세 지면을 모두 쓴다');
assert.deepEqual(allowedSurfaces('/post/abc/download/'), ['in-article', 'side', 'footer']);
assert.ok(isAllowed('/post/abc/download', 'footer'));
assert.deepEqual(allowedSurfaces('/post/abc'), ['in-article', 'side'], '상세는 푸터 배너를 쓰지 않는다(3개 제한)');
assert.deepEqual(allowedSurfaces('/post/abc/downloadx'), ['in-article', 'side'], '비슷한 이름의 다른 경로를 삼키지 않는다');
assert.deepEqual(allowedSurfaces('/post/abc/download/extra'), ['in-article', 'side']);
assert.equal(showsNotOfficialNotice('/post/abc/download'), true, '광고가 나오면 공식 사이트 아님 고지를 붙인다');

console.log('Form download page checks passed');
