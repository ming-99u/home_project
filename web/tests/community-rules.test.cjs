// 회원 게시판 규칙 — 후기 전체 공개 · 건의·제보 비공개(2026-11-30) · 분류 · 입력 검증 · 방어
// (node tests/community-rules.test.cjs)
//
// 지키려는 것
//  1) 후기·꿀팁 글·댓글은 비로그인 방문자에게도 **전문**이 간다 — 본문을 비우거나 가리는 규칙이 다시 생기지 않게
//  2) **건의·제보는 작성한 본인과 운영자만** — 목록·검색·total·상세·댓글 어디에도 남에게 내려가지 않는다
//  3) 분류는 후기·꿀팁과 건의·제보 둘. 질문(question)은 없앴고 옛 글을 읽을 때만 남는다(새 글은 못 쓴다)
//  4) 025 마이그레이션 전 DB(테이블 없음)에서도 화면이 500 이 되지 않는다 — 오류 코드로 알아본다
//  5) 글·댓글 **쓰기**는 서버가 로그인 회원을 확인한 뒤에만 저장한다
//  6) 마이그레이션은 RLS 를 켜고 정책을 두지 않는다(service_role 전용)
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

/** import 가 없는 순수 모듈을 CommonJS 로 옮겨 실행 */
function loadPure(rel) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const m = { exports: {} };
  new Function('exports', 'require', 'module', code)(m.exports, require, m);
  return m.exports;
}

const R = loadPure('lib/community-rules.ts');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// ── 잠금·블러 규칙은 없다 (전체 공개) ─────────────────────────
assert.equal(R.PREVIEW_LIMIT, undefined, '비로그인 맛보기 제한은 없앴다');
assert.equal(R.gateByIndex, undefined, '앞 N건만 전문으로 두던 게이팅 함수는 없앴다');
for (const file of ['lib/community.ts', 'lib/community-types.ts', 'components/CommunityProgramReviews.tsx', 'components/CommunityPostView.tsx', 'components/CommunityBoard.tsx']) {
  const src = read(file);
  assert.equal(/locked:/.test(src), false, `${file} 에 글을 잠그는(locked) 필드가 남아 있으면 안 된다`);
  assert.equal(/\.locked\b/.test(src), false, `${file} 가 잠금 상태를 읽어 화면을 가르면 안 된다`);
}
for (const file of ['components/CommunityProgramReviews.tsx', 'components/CommunityPostView.tsx']) {
  assert.equal(/blur-\[/.test(read(file)), false, `${file} 에 블러 자리표시가 남아 있으면 안 된다`);
}
const communitySrc = read('lib/community.ts');
assert.ok(/function toPost\(row: PostRow, viewer: Viewer\): CommunityPost/.test(communitySrc), '글 변환은 잠금 인자 없이 하나로');
assert.ok(/body: content/.test(communitySrc), '본문은 언제나 전문을 내보낸다');
assert.ok(/tips: \{ outcome: row.tip_outcome, duration: row.tip_duration, docs: row.tip_docs \}/.test(communitySrc), '꿀팁도 언제나 내보낸다');

// ── 분류: 후기·꿀팁 + 건의·제보 (질문은 없앴다) ─────────────────
assert.deepEqual(R.COMMUNITY_CATEGORIES.map((c) => c.value), ['review', 'suggestion'], '고를 수 있는 분류는 둘');
assert.equal(R.COMMUNITY_CATEGORIES.some((c) => c.value === 'question'), false, '질문 분류는 새 글·탭에 없다');
assert.equal(R.CATEGORY_LABEL.question, '질문', '옛 질문 글은 라벨이 남아 있어야 읽을 때 깨지지 않는다');
assert.equal(R.isCategory('question'), true, '옛 글 읽기는 그대로');
assert.equal(R.isWritableCategory('question'), false, '질문으로는 새로 쓸 수 없다');
assert.equal(R.isWritableCategory('review'), true);
assert.equal(R.isWritableCategory('suggestion'), true);
assert.equal(R.isWritableCategory('etc'), false);

// ── 앞 2줄 미리보기(검색·공유 카드 설명글) ──────────────────
assert.deepEqual(R.excerpt('첫 줄\n\n둘째 줄\n셋째 줄'), { text: '첫 줄\n둘째 줄', truncated: true }, '빈 줄은 세지 않는다');
assert.deepEqual(R.excerpt('한 줄짜리 짧은 글'), { text: '한 줄짜리 짧은 글', truncated: false });
assert.equal(R.excerpt('').text, '');
const long = R.excerpt('가'.repeat(500), 2);
assert.equal(long.truncated, true);
assert.ok(long.text.length <= R.LIMITS.previewChars + 1, '아주 긴 한 줄은 목록 길이 상한에서 자른다');
assert.ok(long.text.endsWith('…'));

// ── 작성자 이름은 가린다 ─────────────────────────────────────
assert.equal(R.maskAuthor('강민구'), '강○○');
assert.equal(R.maskAuthor('김'), '김');
assert.equal(R.maskAuthor(''), '회원');
assert.equal(R.maskAuthor(null), '회원');
assert.equal(R.maskAuthor(undefined), '회원');
assert.ok(!R.maskAuthor('강민구').includes('민구'), '실명이 그대로 나가지 않는다');

// ── 수정·삭제 권한 ───────────────────────────────────────────
assert.equal(R.canEdit({ member_id: 'm1' }, 'm1'), true);
assert.equal(R.canEdit({ member_id: 'm1' }, 'm2'), false);
assert.equal(R.canEdit({ member_id: 'm1' }, null), false);
assert.equal(R.canEdit({}, 'm1'), false);

// ── 테이블 없음 방어 (025 실행 전) ───────────────────────────
assert.equal(R.isMissingTable({ code: '42P01' }), true, 'undefined_table');
assert.equal(R.isMissingTable({ code: 'PGRST205' }), true, 'PostgREST 스키마 캐시에 없는 테이블');
assert.equal(R.isMissingTable({ message: 'relation "public.community_posts" does not exist' }), true);
assert.equal(R.isMissingTable({ message: "Could not find the table 'public.community_posts' in the schema cache" }), true);
assert.equal(R.isMissingTable({ code: '23505', message: 'duplicate key value' }), false, '다른 오류를 테이블 없음으로 삼키지 않는다');
assert.equal(R.isMissingTable(null), false);

// ── 글 입력 검증 ─────────────────────────────────────────────
const good = R.validatePostInput({ category: 'review', title: '서울 청년월세 3주 만에 입금', content: '신청부터 입금까지 3주 걸렸고 재직증명서가 걸렸어요.' });
assert.equal(good.ok, true);
assert.equal(good.value.tipOutcome, null, '비워 두면 null');
assert.equal(
  R.validatePostInput({ category: 'suggestion', title: '마감일이 지난 공고 제보', content: '목록에 마감 지난 공고가 아직 있어요', tipOutcome: '승인' }).value.tipOutcome,
  null,
  '건의·제보에는 결과 칸이 붙지 않는다',
);
assert.equal(R.validatePostInput({ category: 'question', title: '재직증명서 질문', content: '최근 1개월 것만 되나요?' }).ok, false, '질문 분류는 없앴다 — 새 글은 거절');
assert.equal(R.validatePostInput({ category: 'review', title: '짧', content: '내용입니다 충분히 길게' }).ok, false);
assert.equal(R.validatePostInput({ category: 'review', title: '제목입니다', content: '짧음' }).ok, false, '내용 10자 미만');
assert.equal(R.validatePostInput({ category: 'etc', title: '제목입니다', content: '내용입니다 충분히 길게' }).ok, false, '분류는 정해진 것만');
assert.equal(R.validatePostInput({ category: 'review', title: 'ㄱ'.repeat(200), content: '내용입니다 충분히 길게' }).ok, false, '제목 길이 상한');
assert.equal(R.validatePostInput(null).ok, false);
const trimmed = R.validatePostInput({ category: 'review', title: '  제목  ', content: '  내용입니다 충분히 길게  ' });
assert.equal(trimmed.value.title, '제목');
assert.equal(trimmed.value.content, '내용입니다 충분히 길게');
assert.equal(R.validatePostInput({ category: 'review', title: '제목', content: '가'.repeat(6000) }).ok, false, '본문 길이 상한');

// ── 댓글 입력 검증 ───────────────────────────────────────────
assert.equal(R.validateCommentInput({ content: '좋은 정보 감사해요' }).ok, true);
assert.equal(R.validateCommentInput({ content: 'ㄱ' }).ok, false);
assert.equal(R.validateCommentInput({ content: '답글입니다', parentId: 'p1' }).value.parentId, 'p1');
assert.equal(R.validateCommentInput({ content: '답글입니다' }).value.parentId, null);

// ── 주소 값 ─────────────────────────────────────────────────
assert.equal(R.isUuid('3f2504e0-4f89-11d3-9a0c-0305e82c3301'), true);
assert.equal(R.isUuid('community'), false, 'UUID 가 아니면 DB 에 넘기지 않는다');
assert.equal(R.isUuid('3f2504e0-4f89-11d3-9a0c'), false);
assert.equal(R.isUuid(null), false);
assert.equal(R.shortDate('2026-11-24T12:34:56Z'), '2026.11.24');
assert.equal(R.shortDate(null), '');
assert.equal(R.validatePostInput({ category: 'suggestion', title: '오타 제보', content: '마감일이 지난 공고가 목록에 있어요' }).value.category, 'suggestion');

// 「문의·오류 제보 → 게시판 건의·제보」 안내가 넘기는 주소 (2026-11-30)
assert.equal(R.parseCategoryParam('?category=suggestion'), 'suggestion', '문의 안내는 건의·제보 탭을 바로 연다');
assert.equal(R.parseCategoryParam('category=review'), 'review');
assert.equal(R.parseCategoryParam('?write=1&category=suggestion'), 'suggestion');
assert.equal(R.parseCategoryParam('?category=question'), null, '없앤 질문 분류로는 열지 않는다');
assert.equal(R.parseCategoryParam('?category=../etc'), null);
assert.equal(R.parseCategoryParam(''), null, '분류가 없으면 전체 목록');

// ── 건의·제보는 작성자·운영자만 (2026-11-30) ─────────────────
const AUTHOR = '3f2504e0-4f89-11d3-9a0c-0305e82c3301';
const OTHER = '8b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d';
assert.equal(R.canReadPost({ category: 'suggestion', memberId: AUTHOR }, { memberId: AUTHOR }), true, '내 건의는 보인다');
assert.equal(R.canReadPost({ category: 'suggestion', memberId: AUTHOR }, { memberId: OTHER }), false, '남의 건의는 안 보인다');
assert.equal(R.canReadPost({ category: 'suggestion', memberId: AUTHOR }, { memberId: null }), false, '비로그인은 안 보인다');
assert.equal(R.canReadPost({ category: 'suggestion', memberId: AUTHOR }, { memberId: null, isAdmin: true }), true, '운영자는 본다');
assert.equal(R.canReadPost({ category: 'review', memberId: AUTHOR }, { memberId: null }), true, '후기는 누구나');
assert.equal(R.canReadPost({ category: 'question', memberId: AUTHOR }, { memberId: null }), true, '옛 질문 글도 누구나');
assert.equal(R.canReadPost({ category: 'suggestion', memberId: null }, { memberId: null }), false, '주인 없는 건의는 닫힌 쪽으로');

// SQL 필터도 같은 판단이어야 한다
assert.deepEqual(R.visibleFilter({ memberId: null }), { notCategory: 'suggestion' }, '비로그인 목록은 건의 제외');
assert.equal(R.visibleFilter({ memberId: null, isAdmin: true }), null, '운영자 목록은 전부');
const memberFilter = R.visibleFilter({ memberId: AUTHOR });
assert.ok(/category\.neq\.suggestion/.test(memberFilter.or), '회원 목록은 후기 전부');
assert.ok(memberFilter.or.includes(`member_id.eq.${AUTHOR}`), '내 건의만 더한다');
assert.equal(R.visibleFilter({ memberId: 'not-a-uuid' }).notCategory, 'suggestion', 'UUID 가 아니면 비로그인과 같이 본다');
assert.equal(memberFilter.or.includes(OTHER), false, '다른 회원 id 는 들어가지 않는다');

// 문의 창구는 이메일 빈칸 안내가 아니라 게시판 링크다
const legal = read('components/LegalPage.tsx');
assert.ok(legal.includes('/community?category=suggestion'), '문의 링크는 건의·제보 분류로 간다');
assert.equal(/문의 이메일 주소를 준비하고 있어요/.test(legal), false, '이메일 빈칸 안내는 없앴다');
for (const file of ['app/about/page.tsx', 'app/contact/page.tsx', 'app/privacy/page.tsx', 'app/terms/page.tsx']) {
  const src = read(file);
  assert.equal(/ContactEmail/.test(src), false, `${file} 은 빈칸 안내 컴포넌트를 더 쓰지 않는다`);
  assert.ok(/CONTACT_BOARD_HREF|ContactChannel/.test(src), `${file} 은 문의 창구로 게시판을 가리킨다`);
}

// ── 마이그레이션: RLS 켜고 정책 없음 ──────────────────────────
const sql = fs.readFileSync(path.join(root, '..', 'pipeline', 'sql', '002_community.sql'), 'utf8');
const sqlCode = sql.replace(/--.*$/gm, '');
assert.ok(/CREATE TABLE IF NOT EXISTS home_community_posts/.test(sqlCode), '글 테이블');
assert.ok(/CREATE TABLE IF NOT EXISTS home_community_comments/.test(sqlCode), '댓글 테이블');
assert.ok(/ALTER TABLE home_community_posts\s+ENABLE ROW LEVEL SECURITY/.test(sqlCode), '글 테이블 RLS');
assert.ok(/ALTER TABLE home_community_comments\s+ENABLE ROW LEVEL SECURITY/.test(sqlCode), '댓글 테이블 RLS');
assert.equal(/CREATE\s+POLICY/i.test(sqlCode), false, '정책을 두지 않아 service_role 전용이 된다');
assert.ok(/CHECK \(category IN \('review', 'question', 'suggestion'\)\)/.test(sqlCode), '옛 글(question)은 DB 에 남아 있다 — 읽기 호환이 필요하다');
assert.ok(/program_id\s+TEXT\s+REFERENCES home_programs\(id\) ON DELETE SET NULL/.test(sqlCode), '사업이 내려가도 회원 글은 남긴다');

// ── 서버 라우트: 읽기는 누구나, 쓰기는 로그인 확인 ────────────
const postsRoute = read('app/api/community/posts/route.ts');
assert.ok(/currentMember\(\)/.test(postsRoute), '글 쓰기는 세션 회원을 확인한다');
assert.ok(/status: 401/.test(postsRoute), '비로그인 글쓰기는 401');
const detailRoute = read('app/api/community/posts/[id]/route.ts');
assert.ok(/const comments = await listComments\(id, viewer\);/.test(detailRoute), '댓글은 비로그인 응답에도 내려간다');
assert.equal(/member \? await listComments/.test(detailRoute), false, '로그인한 회원에게만 댓글을 주던 분기는 없앴다');
assert.ok(/eq\("member_id", memberId\)/.test(read('lib/community.ts')), '수정·삭제는 작성자 조건을 SQL 에 함께 건다');

const commentsRoute = read('app/api/community/posts/[id]/comments/route.ts');
const commentsGet = commentsRoute.slice(commentsRoute.indexOf('export async function GET'), commentsRoute.indexOf('export async function POST'));
assert.equal(/unauthorized\(\)/.test(commentsGet), false, '댓글 읽기는 비로그인도 된다 — 후기 글에서는');
assert.ok(/isPrivate\(\)/.test(commentsGet), '건의·제보 댓글은 작성자·운영자가 아니면 403');
assert.ok(commentsGet.indexOf('canReadPostComments(id, viewer)') < commentsGet.indexOf('listComments(id, viewer)'), '권한 확인 뒤에 댓글을 읽는다');
assert.ok((commentsRoute.match(/unauthorized\(\)/g) || []).length >= 2, '댓글 쓰기·삭제는 로그인 필요');

// ── 건의·제보 비공개 (2026-11-30) ─────────────────────────────
assert.ok(/isAdmin: !!admin/.test(postsRoute), '목록 API 는 운영자 여부를 뷰어에 싣는다');
assert.ok(/currentAdmin\(\)/.test(postsRoute), '운영자 판별은 서버가 한다');
assert.ok(/private: true/.test(read('app/api/community/posts/[id]/route.ts')), '상세 API 는 비공개 건의를 403 으로 돌려준다');
assert.ok(/found\.restricted/.test(read('app/api/community/posts/[id]/route.ts')), '상세 API 는 restricted 면 본문을 내리지 않는다');
assert.ok(/isAdmin: !!admin/.test(read('app/api/community/posts/[id]/route.ts')), '상세 API 도 운영자를 통과시킨다');
assert.ok(/withVisibility\(/.test(read('lib/community.ts')), '목록·집계 쿼리에는 가시성 필터가 걸린다');
assert.ok(/canReadPost\(/.test(read('lib/community.ts')), '상세도 같은 판단을 쓴다');
const postPage = read('app/community/[id]/page.tsx');
assert.ok(/PrivateSuggestionView/.test(postPage), '비공개 건의 상세는 브라우저 확인 셸로 그린다');
assert.ok(/robots: \{ index: false/.test(postPage), '비공개 글은 검색에 남기지 않는다');
const shell = read('components/PrivateSuggestionView.tsx');
assert.ok(/작성한 본인과 관리자만 볼 수 있어요/.test(shell), '비공개 안내 문구');
assert.equal(/from "@\/lib\/community"/.test(shell), false, '셸 컴포넌트는 서버 전용 모듈을 임포트하지 않는다');

// ── 화면: 읽기는 막지 않고, 쓰기 버튼만 로그인으로 보낸다 ──────
const board = read('components/CommunityBoard.tsx');
assert.ok(/로그인하고 글쓰기/.test(board), '비로그인 작성 버튼은 그대로');
assert.equal(/전체 내용과 댓글은 로그인하면/.test(board), false, '읽기를 막는 안내는 없앴다');
assert.ok(/parseCategoryParam\(search\)/.test(board), '문의 안내가 보낸 ?category= 로 분류를 열어 준다');
assert.ok(/건의·제보 글은 작성한 본인과 관리자만 볼 수 있어요\./.test(board), '건의 탭에 비공개 안내');
const composer = read('components/CommunityComposer.tsx');
assert.ok(/건의·제보 글은 작성한 본인과 관리자만 볼 수 있어요\./.test(composer), '작성 폼에서 건의를 고르면 비공개 안내');
const reviews = read('components/CommunityProgramReviews.tsx');
assert.ok(/로그인하고 쓰기/.test(reviews), '상세 후기 칸의 작성 버튼은 그대로');
const detailView = read('components/CommunityPostView.tsx');
assert.ok(/댓글은 누구나 읽을 수 있어요/.test(detailView), '상세 댓글은 누구나 읽는다는 안내');
assert.equal(/댓글은 로그인한 회원에게만/.test(detailView), false, '댓글 잠금 안내는 없앴다');
assert.ok(/후기·사례/.test(reviews) && !/후기·사례 &amp; 질문/.test(reviews), '상세 후기 칸 제목에서 질문을 뺐다');

// ── 클라이언트 컴포넌트가 서버 전용 모듈을 끌어오지 않는다 ────
for (const file of ['components/CommunityBoard.tsx', 'components/CommunityPostView.tsx', 'components/CommunityProgramReviews.tsx', 'components/CommunityComposer.tsx']) {
  const src = read(file);
  assert.equal(/from "@\/lib\/community"/.test(src), false, `${file} 는 supabase 클라이언트를 가진 lib/community 를 임포트하면 안 된다`);
}

console.log('community-rules: all assertions passed');
