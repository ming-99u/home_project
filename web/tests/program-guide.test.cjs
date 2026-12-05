// 상세 해설 guide.forms — 관련 서식·공고문 다운로드 목록의 안전한 파싱 (lib/program-guide.ts).
// DB 값은 가공 파이프라인이 넣으므로, 화면에 누를 수 없는 주소(https 아님·모양 깨짐)는 걸러 낸다.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

function load(rel) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  // lib 안의 상대 import("./site"·"./constants")는 tests 기준이 아니라 lib 기준으로 푼다
  const localRequire = (id) =>
    id.startsWith('./') ? load(`../lib/${id.slice(2)}.ts`) : require(id);
  new Function('exports', 'require', 'module', code)(mod.exports, localRequire, mod);
  return mod.exports;
}

const { parseGuide, isFormUrl, isPlaceholderFormName } = load('../lib/program-guide.ts');

// ── 주소 검증 ────────────────────────────────────────────────
assert.equal(isFormUrl('https://www.bokjiro.go.kr/ssis-tbu/CmmFileUtil/a.do?atcflId=1'), true);
assert.equal(isFormUrl('http://www.bokjiro.go.kr/a.hwp'), false, 'https 만');
assert.equal(isFormUrl('https://127.0.0.1/a.hwp'), false, 'IP 주소는 받지 않는다');
assert.equal(isFormUrl('https://user:pass@example.go.kr/a.hwp'), false, '자격증명이 붙은 주소는 받지 않는다');
assert.equal(isFormUrl('javascript:alert(1)'), false);
assert.equal(isFormUrl(''), false);
assert.equal(isFormUrl('not a url'), false);

// ── 목록 파싱 ────────────────────────────────────────────────
const url1 = 'https://www.bokjiro.go.kr/ssis-tbu/CmmFileUtil/siteQnaInfoDownload.do?atcflId=1&atcflSn=1';
const url2 = 'https://www.bokjiro.go.kr/file/조례.hwp';
const guide = parseGuide({
  checklist: ['만 19~34세인가요?', '무주택인가요?'],
  forms: [
    { name: '신청서', url: url1 },
    { name: '', url: url2 },
    { name: '가짜', url: 'http://example.com/b.hwp' },
    { name: '자바스크립트', url: 'javascript:alert(1)' },
    { name: '중복', url: url1 },
    '신청서 https://www.bokjiro.go.kr/a.hwp',
  ],
});
assert.deepEqual(guide.forms, [{ name: '신청서', url: url1 }], '이름·주소가 다 있고 https 인 항목만 남긴다');

// 서식만 있는 해설도 화면에 내보낸다 (다운로드 버튼이 사라지지 않게)
const onlyForms = parseGuide({ forms: [{ name: '신청서', url: url1 }] });
assert.equal(onlyForms && onlyForms.forms.length, 1);

// 너무 많으면 8개까지만
const many = parseGuide({
  forms: Array.from({ length: 12 }, (_, i) => ({ name: `서식${i}`, url: `https://example.go.kr/f${i}.hwp` })),
});
assert.equal(many.forms.length, 8);

// 배열이 아니면 버린다
assert.equal(parseGuide({ forms: '신청서 https://example.go.kr/a.hwp' }), null);

// 이름이 길면 100자에서 자른다
const longName = parseGuide({ forms: [{ name: '가'.repeat(200), url: url2 }] });
assert.equal(longName.forms[0].name.length, 100);

// 자리표시 이름(첨부파일없음.hwp)은 서식 버튼으로 내보내지 않는다 — 눌러도 빈 파일을 받는다
assert.equal(isPlaceholderFormName('첨부파일없음.hwp'), true);
assert.equal(isPlaceholderFormName('첨부파일 없음.pdf'), true);
assert.equal(isPlaceholderFormName('해당없음(1).hwp'), true);
assert.equal(isPlaceholderFormName('2026년 신청서.hwp'), false);
assert.equal(isPlaceholderFormName(''), false);
const placeholder = parseGuide({
  forms: [
    { name: '첨부파일없음.hwp', url: url1 },
    { name: '서식없음', url: 'https://example.go.kr/c.hwp' },
    { name: '신청서', url: url2 },
  ],
});
assert.deepEqual(placeholder.forms, [{ name: '신청서', url: url2 }], '자리표시 이름만 걸러 낸다');
assert.equal(parseGuide({ forms: [{ name: '첨부파일없음.hwp', url: url1 }] }), null, '자리표시만 있으면 해설을 내지 않는다');

// 기존 칸은 그대로 — forms 추가가 다른 해설을 흔들지 않는다
const full = parseGuide({
  quick: { who: '만 19~34세 청년', amount: '월 20만 원', when: '12월 31일까지' },
  forms: [{ name: '신청서', url: url1 }],
});
assert.equal(full.quick.amount, '월 20만 원');
assert.equal(full.forms.length, 1);

// ── 공고문 표 행 조각(`|`) — 옛 해설이 남아 있어도 첫 칸(문장)만 보여 준다 (2026-12-05)
const tabled = parseGuide({
  quick: {
    who: '무주택세대주이며 소득이 기준 이하인 분 | 북한이탈주민등록확인서 | X | 시·군·구청',
    amount: '보증금 1,944만원~3,194만원',
    when: '상시',
  },
  qualification: {
    income: '전년도 도시근로자 월평균소득의 70% 이하인 자 | 북한이탈주민등록확인서 | X',
    asset: '총자산 2억 5,100만원 이하',
  },
  checklist: ['소득 70% 이하인가요?', '확인서 | X | 시·군·구청'],
});
assert.equal(tabled.quick.who, '무주택세대주이며 소득이 기준 이하인 분');
assert.equal(tabled.qualification.income, '전년도 도시근로자 월평균소득의 70% 이하인 자');
assert.deepEqual(tabled.checklist, ['소득 70% 이하인가요?']);
console.log('guide table-row checks passed');
