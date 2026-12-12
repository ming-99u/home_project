// 2026-12-12 이용자 점검 — 공공임대모아 계산기 SSR 요약·목록 API 총계.
//
// 1) 계산기 두 화면: 주소에 조건이 실려 와도 서버 HTML 은 기본값만 담고 있었다 → 엣지가 채우는 자리와
//    규칙 JSON 을 페이지에 실어 두고, worker.ts 가 그 값으로 요약 문단을 넣는다(lib/calc-summary.ts).
// 2) `/api/programs`: `?limit=100` 도 30건만 왔고 총계가 없어 에이전트가 30건을 전부로 읽었다.
//    이제 `limit`·`total`·`limit`·`hasMore` 를 돌려준다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib } = require('./_load-ts.cjs');

const web = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(web, rel), 'utf8');

// ── 1) 계산기 페이지가 요약 자리·규칙 JSON 을 서버 HTML 에 둔다 ──────────────
const depositPage = read('app/calculator/deposit/page.tsx');
const eligibilityPage = read('app/calculator/eligibility/page.tsx');
for (const [name, page, slug] of [
  ['보증금 계산기', depositPage, 'deposit'],
  ['자격 체크기', eligibilityPage, 'eligibility'],
]) {
  assert.match(page, /id="calc-url-summary"/, `${name}: 엣지가 요약을 넣을 자리가 서버 HTML 에 있어야 한다`);
  assert.match(
    page,
    new RegExp(`id="calc-rules-data"[\\s\\S]{0,200}slug: "${slug}"`),
    `${name}: 규칙 값을 페이지에 실어야 엣지가 같은 숫자로 계산한다`
  );
}

// 헤더(제목·안내)는 서버 페이지가 그린다 — 요약 문단이 제목 아래 계산기 위에 오도록
assert.match(depositPage, /<Heading level=\{1\}>보증금 ↔ 월세 전환 계산기<\/Heading>/);
assert.match(eligibilityPage, /<Heading level=\{1\}>소득·자산 자격 체크기<\/Heading>/);

// worker.ts 가 계산기 경로에서만, 실패하면 원본을 그대로 보내도록 감싼다
const worker = read('worker.ts');
assert.match(worker, /withCalcSummary/, 'worker 가 요약을 넣는 경로를 거친다');
assert.match(worker, /"\/calculator\/deposit"[\s\S]{0,100}"\/calculator\/eligibility"/, '계산기 두 경로만');
assert.match(worker, /#calc-url-summary/, '요약을 넣을 요소');
assert.match(worker, /#calc-rules-data/, '규칙 JSON 을 읽는다');
assert.match(worker, /content-encoding/, '압축된 본문은 손대지 않고 그대로 보낸다');

// ── 2) 목록 API 한 장 크기 ────────────────────────────────────────────
const page = lib('program-page');
assert.equal(page.programPageSize(null), 30, '기본 한 장은 예전과 같다');
assert.equal(page.programPageSize('100'), 100, 'limit 을 받는다(예전에는 30건 상한)');
assert.equal(page.programPageSize('200'), 200);
assert.equal(page.programPageSize('500'), 200, '상한을 넘으면 200건까지');
assert.equal(page.programPageSize('0'), 30);
assert.equal(page.programPageSize('abc'), 30);

const route = read('app/api/programs/route.ts');
assert.match(route, /searchParams\.get\("limit"\)/, 'limit 파라미터를 받는다');
assert.match(route, /programPageSize\(/, '한 장 크기는 lib/program-page 와 같은 규칙');
assert.match(route, /withTotal: true/, '총계를 함께 센다');
assert.match(route, /total: data\.total \?\? 0/, '응답에 total 을 넣는다');
assert.match(route, /hasMore/, '다음 장이 있는지도 알려 준다');

const db = read('lib/db.ts');
assert.match(db, /withTotal/, 'listPrograms 가 withTotal 일 때만 센다(화면은 안 센다)');
assert.match(db, /MAX_PROGRAM_PAGE_SIZE/, '상한은 lib/program-page 한 곳');

// llms.txt — 에이전트에게 전체 목록 JSON 과 total 을 알려 준다
const llms = read('app/llms.txt/route.ts');
assert.match(llms, /\/api\/programs\?limit=100/, 'llms.txt 가 전체 목록 API 를 안내한다');
assert.match(llms, /total/, 'total 이 전체 건수라고 알려 준다');

console.log('program-api checks passed');
