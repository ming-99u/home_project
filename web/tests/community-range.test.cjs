// 회원 게시판 목록의 빈 구간 — offset 이 총 건수를 넘어도 500 이 아니라 "더 볼 글 없음" 이어야 한다
// (2026-11-24 PR #55 프로덕션: GET /api/community/posts?offset=1 이 PGRST103(416) 으로 500)
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
function loadPure(rel) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const m = { exports: {} };
  new Function('exports', 'require', 'module', code)(m.exports, require, m);
  return m.exports;
}

const R = loadPure('lib/community-rules.ts');

// ── 빈 구간 판정 ─────────────────────────────────────────────
assert.equal(R.isEmptyRange(0, 0), false, 'offset 0 은 첫 페이지 — 빈 구간이 아니다');
assert.equal(R.isEmptyRange(0, 5), false);
assert.equal(R.isEmptyRange(1, 0), true, '글 0건에서 offset 1 은 빈 구간');
assert.equal(R.isEmptyRange(20, 20), true, 'offset 이 총 건수와 같으면 이미 끝');
assert.equal(R.isEmptyRange(19, 20), false, '마지막 글은 보여 준다');
assert.equal(R.isEmptyRange(5, undefined), false, '총 건수를 모르면 단정하지 않는다');
assert.equal(R.isEmptyRange(NaN, 3), false);

// ── 416 / PGRST103 인식 ─────────────────────────────────────
assert.equal(R.isRangeNotSatisfiable({ code: 'PGRST103', message: 'Requested range not satisfiable' }), true);
assert.equal(R.isRangeNotSatisfiable({ message: 'HTTP 416 Range Not Satisfiable' }), true);
assert.equal(R.isRangeNotSatisfiable({ details: 'range not satisfiable' }), true);
assert.equal(R.isRangeNotSatisfiable({ code: '42P01', message: 'relation does not exist' }), false);
assert.equal(R.isRangeNotSatisfiable(null), false);

// ── listBoardPosts 가 둘 다 쓰는지 (DB 없이 소스로 확인) ─────
const src = fs.readFileSync(path.join(root, 'lib/community.ts'), 'utf8');
const body = src.slice(src.indexOf('export async function listBoardPosts'));
const fn = body.slice(0, body.indexOf('\n}\n'));
assert.ok(/isEmptyRange\(offset, total\)/.test(fn), '조회 전에 offset >= total 을 거른다');
assert.ok(/isRangeNotSatisfiable\(error\)/.test(fn), '경합(416)이 나도 빈 목록으로 끝낸다');
assert.ok(/countBoardPosts\(/.test(fn), '빈 목록과 함께 실제 총 건수를 돌려준다');
console.log('Community range checks passed');

// ── 026 이전 DB(source_type 칸 없음)에서도 게시판이 뜨는지 ─────
assert.equal(R.isMissingColumn({ code: 'PGRST204', message: "Could not find the 'source_type' column of 'community_posts' in the schema cache" }, 'source_type'), true);
assert.equal(R.isMissingColumn({ code: '42703', message: 'column community_posts.source_type does not exist' }, 'source_type'), true);
assert.equal(R.isMissingColumn({ code: '42P01', message: 'relation does not exist' }, 'source_type'), false);
assert.equal(R.isMissingColumn({ code: '42501', message: 'permission denied' }, 'source_type'), false);
assert.equal(R.isMissingColumn(null, 'source_type'), false);

// ── 카드의 "후기 쓰기" 링크 → 게시판 작성 폼 ─────────────────
const uuid = 'cbe_welfare:1569968';
const intent = R.parseWriteIntent(`?write=1&program_id=cbe_welfare%3A1569968&name=%EC%B2%AD%EB%85%84%20%EC%9B%94%EC%84%B8`);
assert.equal(intent.write, true);
assert.equal(intent.programId, uuid);
assert.equal(intent.programName, '청년 월세');
assert.deepEqual(R.parseWriteIntent(''), { write: false, programId: null, programName: null });
// 주소에 실린 값은 검증한다 — UUID 가 아니면 사업을 물리지 않는다
assert.equal(R.parseWriteIntent('?write=1&program_id=../etc&name=x').programId, null);
assert.equal(R.parseWriteIntent(`?write=1&program_id=${uuid}`).programName, null);
assert.equal(R.parseWriteIntent('?write=0').write, false);
console.log('Write intent checks passed');

// ── 게시판이 칸 없음 칩을 빼고 다시 읽는지 (DB 없이 소스로 확인) ──
const src2 = fs.readFileSync(path.join(root, 'lib/community.ts'), 'utf8');
assert.ok(/POST_COLS_FULL\s*=\s*`\$\{POST_COLS_BASE\},source_type`/.test(src2), 'source_type 칸은 따로 붙인다');
assert.ok(/isMissingColumn\(err, "source_type"\)/.test(src2), '칸이 없으면 그 칸만 빼고 다시 읽는다');
console.log('Community column fallback checks passed');

// ── 게시판이 카드의 후기 쓰기 링크를 실제로 여는지 (DB·브라우저 없이 소스로 확인) ──
const board = fs.readFileSync(path.join(root, 'components/CommunityBoard.tsx'), 'utf8');
assert.ok(/parseWriteIntent\(search\)/.test(board), '주소의 write 의도를 읽는다');
assert.ok(/setWriting\(true\)/.test(board), '작성 폼을 바로 연다');
assert.ok(/allowProgramChange/.test(board), '지원사업을 검색해 고를 수 있게 넘긴다');
assert.ok(/programId=\{composerProgram\?\.id \?\? null\}/.test(board), '골라 둔 사업을 폼에 넘긴다');
console.log('Community write-intent wiring checks passed');
