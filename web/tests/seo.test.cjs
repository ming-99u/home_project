// lib/seo.ts — title·description 규칙 확인 (node tests/seo.test.cjs)
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

function load(file) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  const req = (id) => (id.startsWith('./') ? load(id.slice(2) + '.ts') : require(id));
  new Function('exports', 'require', 'module', code)(mod.exports, req, mod);
  return mod.exports;
}
const seo = load('seo.ts');
const endsSentence = (s) => /[.?!]$/.test(s);

// 조사
assert.equal(seo.josa('행복주택', '은', '는'), '행복주택은');
assert.equal(seo.josa('국민임대', '은', '는'), '국민임대는');
assert.equal(seo.josa('GH', '은', '는'), 'GH은(는)');

// title — 공고 꼬리말
assert.equal(seo.programTitle('안양냉천 경기행복주택 입주자 모집 공고', '2026-11-25'), '안양냉천 경기행복주택 입주자 모집 공고 대상·기간·보증금 (2026)');
assert.equal(seo.programTitle('다산메트로3단지 국민임대주택 예비입주자 모집공고', '2026-11-13', '프로그램/서비스(서비스) / 년'), '다산메트로3단지 국민임대주택 예비입주자 모집공고 대상·기간·보증금 (2026)');
assert.equal(seo.isCashBenefit(''), true, '유형을 모르면 기존 제목 유지');

// description — 원문 필드가 지저분한 공고
const raw = seo.programDescription({
  name: '서울가좌,휘경 행복주택 예비입주자 모집공고', category: '행복주택', region: '서울',
  amount: '보증금 3,990만원 · 월 15만원\n* 주택형별 상이', deadline: '2026-12-15',
});
assert.ok(endsSentence(raw), raw);
assert.ok(raw.length >= seo.DESC_MIN && raw.length <= seo.DESC_MAX, `${raw.length}: ${raw}`);
assert.ok(!raw.includes('*'), raw);

// 요약이 있으면 그 문장으로 시작한다
const refined = seo.programDescription({
  name: '다산메트로3단지 국민임대주택 예비입주자 모집공고',
  summary: '남양주 다산메트로3단지 국민임대 예비입주자를 모집해요.',
  category: '국민임대', region: '경기', district: '남양주시', deadline: '2026-11-13 ~ 2026-11-23',
});
assert.ok(endsSentence(refined) && refined.length <= seo.DESC_MAX, refined);
assert.match(refined, /^남양주 다산메트로3단지/);
assert.match(refined, /2026-11-13부터 2026-11-23까지예요/);

// 아주 긴 요약 문장은 건너뛰고 틀 문장으로 채운다 (자르지 않는다)
const long = seo.programDescription({ name: '긴 공고', summary: '가'.repeat(200) + '요.', category: '영구임대' });
assert.ok(!long.includes('가가가') && endsSentence(long), long);

// 고정 문구 맞추기
const fit = seo.fitDescription('첫 문장이에요. ' + '두 번째 문장은 꽤 길어요 '.repeat(12) + '끝이에요.');
assert.equal(fit, '첫 문장이에요.');

// 이미 문장인 금액에는 "이에요"를 붙이지 않는다
const sent = seo.programDescription({
  name: '신내의료안심주택 잔여세대 모집공고', summary: '신내의료안심주택 잔여세대 입주자를 모집해요.',
  category: '장기전세·안심주택', region: '서울', amount: '보증금은 주택형에 따라 달라요.', deadline: '2026-12-17',
});
assert.ok(!/요예요|요이에요/.test(sent), sent);

// 시·도로 알아볼 수 없는 지역 값은 쓰지 않는다
const bad = seo.programDescription({ name: '이상한 공고', category: '행복주택', region: '2026년', deadline: '상시' });
assert.ok(!bad.includes('2026년 '), bad);

// 허브 title/description
assert.equal(seo.hubTitle('경기', 17, 2026), '경기 공공임대 공고 2026 — 17건');
assert.equal(seo.hubTitle('행복주택', 0, 2026), '행복주택 공공임대 공고 2026');
const hd = seo.hubDescription({ name: '경기', count: 17, byCategory: { 행복주택: 12, 국민임대: 3, 영구임대: 2 } });
assert.ok(hd.length >= seo.DESC_MIN && hd.length <= seo.DESC_MAX && endsSentence(hd), hd);
assert.match(hd, /17건.*행복주택 12건·국민임대 3건·영구임대 2건/);
const hd0 = seo.hubDescription({ name: '행복주택', count: 0, intro: '행복주택 공고를 모았어요.' });
assert.ok(hd0.startsWith('행복주택 공고를') && hd0.length <= seo.DESC_MAX, hd0);

console.log('SEO title/description checks passed');
