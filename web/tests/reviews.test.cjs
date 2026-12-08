// lib/reviews.ts — 화면에 붙는 순수 함수 (node tests/reviews.test.cjs)
//
// 지키려는 것
//  1) 주제 코드 → 화면 이름이 pipeline/src/home_data/reviews.py 의 주제와 어긋나지 않는다
//  2) 카드 미리보기는 문장 중간에서 끊지 않는다 (말이 되게 자른다)
//  3) "청약·입주 경험을 정리한 글" 안내 문구에 출처·블로그·"다시 쓴" 같은 말이 없다
//  4) 상세·게시판에 그리는 후기 목록은 5분 캐시(REVIEW_REVALIDATE)를 쓰지 않는다 — 화면 캐시 보호
//     (2026-12-03 부터 화면은 배포 때 만든다 — docs/isr-cache.md)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib } = require('./_load-ts.cjs');

const R = lib('reviews');

// ── 주제 이름 ───────────────────────────────────────────────
assert.equal(R.reviewTopicLabel('haengbok'), '행복주택');
assert.equal(R.reviewTopicLabel('national-rental'), '국민임대');
assert.equal(R.reviewTopicLabel('maeip-rental'), '매입임대');
assert.equal(R.reviewTopicLabel('jeonse-rental'), '전세임대');
assert.equal(R.reviewTopicLabel('youth-safe'), '청년안심주택');
assert.equal(R.reviewTopicLabel('long-term-rental'), '10년 공공임대');
assert.equal(R.reviewTopicLabel('documents'), '서류·심사');
assert.equal(R.reviewTopicLabel('unknown-code'), '현장 팁', '모르는 주제는 기본 이름');
assert.equal(R.reviewTopicLabel(null), '현장 팁');

// ── 미리보기 ────────────────────────────────────────────────
const long =
  '작년 3월에 SH 행복주택 공고를 보고 청약을 넣었어요. 경쟁률이 12대 1이었는데 1순위로 당첨됐고, 보증금 6,800만원에 월세 17만원 조건으로 계약했어요. 서류는 계좌 거래내역까지 챙기라고 해서 은행에 다녀왔어요.';
const cut = R.tipExcerpt(long, 80);
assert.ok(cut.length <= 82, `80자 근처로 잘린다 (${cut.length})`);
assert.ok(cut.endsWith('…'), '잘렸으면 말줄임표');
assert.ok(!/\s$/.test(cut.replace('…', '')), '공백으로 끝나지 않는다: ' + cut);
assert.equal(R.tipExcerpt('짧은 팁이에요.', 80), '짧은 팁이에요.');
assert.equal(R.tipExcerpt('  여러   칸   공백  ', 80), '여러 칸 공백');

// ── 안내 문구 ───────────────────────────────────────────────
// 2026-12-08: "공개된 신청자 글을 읽고 다시 쓴 경험이에요"는 이 글의 출처가 공개 글이라는 것을 드러내고,
// 이미 남의 글을 고쳐 썼다는 인상을 줬다 — 우리가 쓴 경험이라는 중립 문구로 바꿨다.
assert.ok(R.FIELD_TIPS_NOTE.includes('경험을 정리한'));
for (const word of ['다시 쓴', '공개된', '블로그', '출처', '요약', '네이버', 'http']) {
  assert.ok(!R.FIELD_TIPS_NOTE.includes(word), `안내 문구에 '${word}' 가 없어야 한다`);
}

// ── 캐시 ────────────────────────────────────────────────────
const source = fs.readFileSync(path.join(__dirname, '../lib/reviews.ts'), 'utf8');
const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
// 후기 5분 캐시는 카드 배지 집계(countFieldTips) 한 곳에서만 — 화면에 그리는 목록 조회에 섞이면
// 페이지 캐시 TTL 이 5분으로 깎여 배포 전 캐시가 STALE 이 된다.
const reviewUses = code
  .split('\n')
  .filter((line) => line.includes('REVIEW_REVALIDATE'))
  .filter((line) => !/^import\b/.test(line.trim())); // import 줄은 값이 아니라 이름만 가져온다
assert.equal(reviewUses.length, 1, `REVIEW_REVALIDATE 는 카드 집계 한 곳에서만: ${reviewUses.join(' / ')}`);
assert.match(reviewUses[0], /opts\.revalidate \?\? REVIEW_REVALIDATE/, '카드 집계는 기본 5분 + opts.revalidate');
assert.match(code, /publicDb\(PUBLIC_REVALIDATE\)/, '후기 목록 조회는 PUBLIC_REVALIDATE(배포 전까지)를 쓴다');

// ── 고정 안내문 제거 (2026-12-05) ───────────────────────────
// 예전에는 모든 후기 끝에 같은 문구가 붙어 AI 티가 났다 — 화면에서도 한 번 더 떼어 낸다.
assert.equal(
  R.stripTipBoilerplate('계약까지 두 달 걸렸어요. 금액·기한은 공고문 재확인 권장.'),
  '계약까지 두 달 걸렸어요.',
);
assert.equal(
  R.stripTipBoilerplate('서류는 미리 챙겨야 해요. 금액이나 기한은 공고문을 한 번 더 확인하는 게 안전해요.'),
  '서류는 미리 챙겨야 해요.',
);
assert.equal(R.stripTipBoilerplate('그냥 본문만 있어요.'), '그냥 본문만 있어요.');
assert.equal(R.stripTipBoilerplate(''), '');

console.log('reviews: ok');
