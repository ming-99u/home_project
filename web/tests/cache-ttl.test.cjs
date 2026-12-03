// 화면 캐시 주기(revalidate) vs DB fetch TTL 을 지킨다.
//
// PR #74: 상세 페이지가 `revalidate = 1800` 이어도 본문 어딘가의 fetch TTL 이 300 이면
// OpenNext 가 페이지 캐시 TTL 을 더 짧은 쪽(300초)으로 잡아 `s-maxage=300` 으로 내려갔다.
//
// 2026-12-03: 시간 갱신(ISR) 자체를 껐다(`revalidate = false`, docs/isr-cache.md).
// 캐시가 지난 뒤의 재생성이 Workers 무료 CPU 10ms 를 넘겨 죽으면 Next 의 요청 간 중복제거
// 프로미스가 남아 그 화면이 500 으로 굳었다. 여기서는 **숫자 revalidate 가 다시 들어오지 않는지**를 지킨다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');
/** 주석은 빼고 본다 — "5분(REVIEW_REVALIDATE)은 쓰면 안 된다" 설명이 걸리지 않게 */
const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');

// 1) 상수 — 공고는 배포 전까지(사실상 무기한), 후기·게시판 API 는 5분
const supabase = read('lib/supabase.ts');
const publicTtl = Number((supabase.match(/export const PUBLIC_REVALIDATE = (\d+);/) || [])[1]);
const reviewTtl = Number((supabase.match(/export const REVIEW_REVALIDATE = (\d+);/) || [])[1]);
assert.ok(publicTtl >= 86400, 'PUBLIC_REVALIDATE 는 배포 주기보다 길어야 한다 — 짧으면 STALE 재생성이 CPU 10ms 를 넘겨 500 이 된다');
assert.equal(publicTtl, 31536000, 'PUBLIC_REVALIDATE 는 365일(배포 전까지)이어야 한다');
assert.equal(reviewTtl, 300, 'REVIEW_REVALIDATE 는 300 이어야 한다(후기 5분)');
// publicDb 는 기본값(PUBLIC_REVALIDATE)으로 부를 수 있어야 한다 — 상세 본문이 이 기본값을 쓴다
assert.match(supabase, /export function publicDb\(revalidate: number = PUBLIC_REVALIDATE\)/, 'publicDb(revalidate = PUBLIC_REVALIDATE)');

// 2) 상세 페이지도 시간 갱신 없음 — 후기 5분 상수를 끌어다 쓰지 않는다
const detail = read('app/post/[slug]/page.tsx');
assert.match(detail, /export const revalidate = false;/, '상세 페이지는 시간 갱신을 쓰지 않는다(revalidate = false)');
assert.doesNotMatch(code(detail), /REVIEW_REVALIDATE/, '상세 본문에서 REVIEW_REVALIDATE(5분)를 쓰면 페이지 캐시가 5분으로 깎인다');
assert.doesNotMatch(
  detail,
  /countReviewsByProgram\(\s*\[[^\]]*\]\s*\)/,
  '상세 본문의 후기 개수는 { revalidate: PUBLIC_REVALIDATE } 를 넘겨야 한다(기본값은 후기용 5분)',
);

// 2-1) 숫자 revalidate 는 다시 들어오지 않는다 (2026-12-03 간헐 500 의 원인)
const pages = [];
(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next' || name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full);
    else if (/(page|layout|route)\.tsx?$/.test(name)) pages.push(path.relative(web, full));
  }
})(path.join(web, 'app'));
const numeric = pages.filter((f) => /export const revalidate = \d+/.test(read(f)));
assert.deepEqual(numeric, [], `화면·라우트는 revalidate = false 여야 한다(docs/isr-cache.md): ${numeric.join(', ')}`);

// 2-2) 게시판 화면(ISR)은 배포 때 그림 — 5분 fetch TTL 로 페이지 캐시가 깎이지 않게 viewer.revalidate 를 넘긴다
for (const p of ['app/community/page.tsx', 'app/community/[id]/page.tsx']) {
  assert.match(read(p), /revalidate: PUBLIC_REVALIDATE/, `${p} 는 서버 렌더에 PUBLIC_REVALIDATE 를 넘겨야 한다`);
}

// 3) 후기·게시판 공개 읽기는 5분 — 게시판 목록·글·댓글·개수 집계가 기본 5분 캐시를 쓴다
const community = read('lib/community.ts');
assert.match(community, /viewer\.fresh \? db\(\) : publicDb\(viewer\.revalidate \?\? REVIEW_REVALIDATE\)/, '게시판 공개 읽기는 기본 5분 캐시(화면 렌더는 viewer.revalidate 로 길게)');
assert.match(community, /publicDb\(opts\.revalidate \?\? REVIEW_REVALIDATE\)/, '후기 개수 집계 기본값은 5분 캐시');

// 3-1) 카드 후기 수는 한 규칙으로 센다 — 서버 렌더와 /api/community/counts 가 같은 숫자를 내야 한다
const db = read('lib/db.ts');
assert.match(db, /export async function countCardReviews\(/, '카드 후기 수는 countCardReviews 하나로 센다');
assert.match(db, /countCardReviews\(records\.map\(\(r\) => r\.id\), \{ revalidate: PUBLIC_REVALIDATE \}\)/, '서버 렌더의 카드 후기 수는 PUBLIC_REVALIDATE 로 센다');
assert.match(read('lib/reviews.ts'), /publicDb\(opts\.revalidate \?\? REVIEW_REVALIDATE\)/, '현장 후기 집계도 기본 5분 캐시 + opts.revalidate');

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

console.log(`Cache TTL checks passed (화면 정적 · 공고 fetch ${publicTtl} · 후기 ${reviewTtl})`);
