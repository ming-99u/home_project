// 페이지 ISR 주기(revalidate) vs DB fetch TTL — 상세 30분 캐시가 후기 5분 fetch 에 깎이지 않는지 지킨다.
//
// PR #74: 상세 페이지가 `revalidate = 1800` 이어도 본문 어딘가의 fetch TTL 이 300 이면
// OpenNext 가 페이지 캐시 TTL 을 더 짧은 쪽(300초)으로 잡아 `s-maxage=300` 으로 내려갔다.
// PR: 후기·게시판만 5분(REVIEW_REVALIDATE)으로 나눴으므로, 상세 본문에서는 그 값을 쓰면 안 된다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');
/** 주석은 빼고 본다 — "5분(REVIEW_REVALIDATE)은 쓰면 안 된다" 설명이 걸리지 않게 */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

// 1) 상수 — 공고는 30분, 후기·게시판은 5분
const supabase = read('lib/supabase.ts');
const publicTtl = Number((supabase.match(/export const PUBLIC_REVALIDATE = (\d+);/) || [])[1]);
const reviewTtl = Number((supabase.match(/export const REVIEW_REVALIDATE = (\d+);/) || [])[1]);
assert.equal(publicTtl, 1800, 'PUBLIC_REVALIDATE 는 1800 이어야 한다(상세 30분)');
assert.equal(reviewTtl, 300, 'REVIEW_REVALIDATE 는 300 이어야 한다(후기 5분)');
// publicDb 는 기본값(PUBLIC_REVALIDATE)으로 부를 수 있어야 한다 — 상세 본문이 이 기본값을 쓴다
assert.match(supabase, /export function publicDb\(revalidate: number = PUBLIC_REVALIDATE\)/, 'publicDb(revalidate = PUBLIC_REVALIDATE)');

// 2) 상세 페이지는 30분 — 후기 5분 상수를 끌어다 쓰지 않는다
const detail = read('app/post/[slug]/page.tsx');
assert.match(detail, /export const revalidate = 1800;/, '상세 페이지 revalidate 는 1800');
assert.doesNotMatch(code(detail), /REVIEW_REVALIDATE/, '상세 본문에서 REVIEW_REVALIDATE(5분)를 쓰면 페이지 캐시가 5분으로 깎인다');
assert.doesNotMatch(
  detail,
  /countReviewsByProgram\(\s*\[[^\]]*\]\s*\)/,
  '상세 본문의 후기 개수는 { revalidate: PUBLIC_REVALIDATE } 를 넘겨야 한다(기본값은 후기용 5분)',
);

// 3) 후기·게시판 공개 읽기는 5분 — 게시판 목록·글·댓글·개수 집계가 publicDb(REVIEW_REVALIDATE) 를 쓴다
const community = read('lib/community.ts');
assert.match(community, /viewer\.fresh \? db\(\) : publicDb\(REVIEW_REVALIDATE\)/, '게시판 공개 읽기는 5분 캐시');
assert.match(community, /publicDb\(opts\.revalidate \?\? REVIEW_REVALIDATE\)/, '후기 개수 집계 기본값은 5분 캐시');

// 4) community_* 를 읽는 파일은 lib/community.ts 하나뿐이다 — 다른 곳에서 캐시 주기를 따로 정하지 않게
const files = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next' || name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (/\.(ts|tsx)$/.test(name)) files.push(path.relative(web, full));
  }
})(web);
const readers = files
  .filter((f) => f !== 'lib/community.ts')
  .filter((f) => /community_(posts|comments)/.test(code(read(f))));
assert.deepEqual(readers, [], `community_* 직접 조회는 lib/community.ts 로 모은다: ${readers.join(', ')}`);

console.log('Cache TTL checks passed (상세 1800 · 후기 300)');
