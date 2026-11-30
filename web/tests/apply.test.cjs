const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
function load(rel) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, rel), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const mod = { exports: {} }; new Function('exports', 'require', 'module', code)(mod.exports, require, mod); return mod.exports;
}
const { applyMode, extractApplyUrl, linkifyHtml } = load('../lib/apply.ts');
const { deadlineDisplay, untilSuffix } = load('../lib/deadline.ts');

// 신청 방식 — 방문 전용 사업에 "공식 사이트에서 신청하기" 가 붙지 않게
assert.equal(applyMode('1. 제출서류를 챙긴 다음 부부 중 한 명이 직접 방문해서 신청하면 돼요.'), 'visit');
assert.equal(applyMode('1. 정부24에서 온라인으로 신청하면 돼요.'), 'online');
assert.equal(applyMode('1. 정부24에서 온라인으로 신청하거나 직접 방문해서 신청하면 돼요.'), 'mixed');
assert.equal(applyMode('1. 횡성군 일자리 안심공제 홈페이지(https://gwwell.kr/hoengseong)에서 신청하면 돼요.'), 'online');
assert.equal(applyMode(''), 'unknown');

// 실제 신청 주소 — 공고 목록 사이트(복지로·K-Startup)는 빼고 본문에 적힌 신청 페이지
const bokjiro = 'https://www.bokjiro.go.kr/ssis-tbu/twataa/wlfareInfo/moveTWAT52011M.do?wlfareInfoId=WLF00006734';
assert.equal(extractApplyUrl('1. 횡성군 일자리 안심공제 홈페이지(https://gwwell.kr/hoengseong)에서 신청하면 돼요.', bokjiro), 'https://gwwell.kr/hoengseong');
assert.equal(extractApplyUrl('1. 온라인 신청 주소(https://www.startup-plus.kr/project/PRJ007656)에서 신청하면 돼요.', 'https://www.k-startup.go.kr/x'), 'https://www.startup-plus.kr/project/PRJ007656');
assert.equal(extractApplyUrl('1. 온라인 신청 주소(https://m.site.naver.com/29ex4)에서 신청하면 돼요.', 'https://www.k-startup.go.kr/x'), 'https://m.site.naver.com/29ex4');
assert.equal(extractApplyUrl('1. 정부24에서 온라인으로 신청하면 돼요.', 'https://plus.gov.kr/x'), null, '주소가 글자로 없으면 null');
assert.equal(extractApplyUrl('복지로(https://www.bokjiro.go.kr/a)에서 신청', bokjiro), null, '공고 목록과 같은 호스트는 제외');

// 본문 링크화 — 기존 <a> 와 태그 속성은 건드리지 않는다
const html = '<p>홈페이지(https://gwwell.kr/hoengseong)에서 신청해요.</p><p class="source-link"><a href="https://www.bokjiro.go.kr/x" target="_blank">정부 사이트 원문 보기</a></p>';
const out = linkifyHtml(html);
assert.match(out, /<a href="https:\/\/gwwell\.kr\/hoengseong" target="_blank" rel="noopener noreferrer">https:\/\/gwwell\.kr\/hoengseong<\/a>\)/);
assert.equal((out.match(/bokjiro\.go\.kr/g) || []).length, 1, '기존 링크 속 주소를 다시 감싸지 않는다');
assert.equal(linkifyHtml('<p>사회통합정보망 www.socinet.go.kr 도 참고</p>'), '<p>사회통합정보망 <a href="https://www.socinet.go.kr" target="_blank" rel="noopener noreferrer">www.socinet.go.kr</a> 도 참고</p>');
assert.equal(linkifyHtml('<p>주소 없음</p>'), '<p>주소 없음</p>');

// 신청 기간 표시 — 원문 "2026-10-02 ~ 2026-11-20" → 읽기 쉬운 날짜 + D-day
const now = new Date('2026-11-07T03:00:00Z'); // KST 11-07 12:00
assert.deepEqual(deadlineDisplay('2026-10-02 ~ 2026-11-20', '2026-11-20', now), { text: '10월 2일 ~ 11월 20일', days: 13, dday: 'D-13', closed: false });
assert.deepEqual(deadlineDisplay('상시', null, now), { text: '상시 신청 가능', days: null, dday: '상시', closed: false });
assert.equal(deadlineDisplay('2026-11-03 ~ 2026-11-09', null, now).dday, 'D-2');
assert.equal(deadlineDisplay('2026-09-16 ~ 2026-10-09', null, now).closed, true);
assert.equal(deadlineDisplay('연초 공고', null, now).text, '연초 공고');

// 카드 마감 문구 — 원문이 이미 "까지·이내"로 끝나면 "까지"를 또 붙이지 않는다 ("예산 소진 시까지까지")
assert.equal(untilSuffix('사업 공고일 ~ 예산 소진 시까지'), '예산 소진 시까지');
assert.equal(untilSuffix('육아휴직 종료일 ~ 종료일 이후 12개월 이내'), '종료일 이후 12개월 이내');
assert.equal(untilSuffix('연초 공고'), '연초 공고까지');
assert.equal(untilSuffix('2026-11-02 ~ 2026-11-22'), '2026-11-22까지');
assert.equal(untilSuffix('2026-11-02 ~ 2026-11-20 마감'), '2026-11-20 마감까지');
console.log('Apply/deadline checks passed');
