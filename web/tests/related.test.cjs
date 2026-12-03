// 유사 공고 추천 — 4개 사이트 공통 점수제(2026-12-03): 같은 지역·분야·낱말, 마감임박 가점.
// 마감된 글(expired·마감일 지남)은 후보에서 빠지고, 모자라면 지금 신청 가능한 글로 채워 최소 limit 을 지킨다.
const assert = require('node:assert/strict');
const { lib } = require('./_load-ts.cjs');

const related = lib('related');
const TODAY = '2026-12-03';

function make(slug, overrides = {}) {
  return {
    slug,
    name: `공고 ${slug}`,
    summary: '',
    target: '',
    category: '행복주택',
    region: '서울',
    district: '관악구',
    apply_end: '2026-12-31',
    deadline: null,
    views: 0,
    created_at: '2026-11-30 10:00:00',
    status: 'published',
    ...overrides,
  };
}

// ── 점수 가중치 ─────────────────────────────────────────────
assert.equal(related.scoreRelated(make('a'), { region: '서울', today: TODAY }), 3, '같은 시·도 +3');
assert.equal(related.scoreRelated(make('a'), { region: '부산', today: TODAY }), 0, '다른 시·도는 가점 없음');
assert.equal(related.scoreRelated(make('a'), { region: '서울', district: '노원구', today: TODAY }), 0, '같은 시·도라도 시군구가 다르면 지역 가점 없음');
assert.equal(related.scoreRelated(make('b', { region: '전국', district: null }), { region: '서울', today: TODAY }), 1, '전국 공통 +1');
assert.equal(related.scoreRelated(make('c'), { category: '행복주택', today: TODAY }), 2, '같은 분야 +2');
assert.equal(
  related.scoreRelated(make('d', { name: '청년 행복주택 추가모집', summary: '신혼부부 우선' }), { keywords: ['청년', '신혼부부', '없는말'], today: TODAY }),
  4,
  '겹치는 낱말마다 +2',
);
assert.equal(related.scoreRelated(make('e', { apply_end: '2026-12-08' }), { today: TODAY }), 1, '7일 안 마감 +1');
assert.equal(related.scoreRelated(make('f', { apply_end: '2026-12-20' }), { today: TODAY }), 0, '8일 남으면 가점 없음');
assert.equal(related.scoreRelated(make('g', { apply_end: null, deadline: '상시' }), { today: TODAY }), 0, '상시는 마감임박 가점 없음');

// 합산 — 지역(3) + 분야(2) + 낱말(2) + 마감임박(1)
const full = make('h', { name: '관악 행복주택', apply_end: '2026-12-05' });
assert.equal(related.scoreRelated(full, { region: '서울', district: '관악구', category: '행복주택', keywords: ['관악'], today: TODAY }), 8);

// ── 후보 필터 (이중 방어) ────────────────────────────────────
const pool = [
  make('open', { apply_end: '2026-12-20' }),
  make('soon', { apply_end: '2026-12-06' }),
  make('past', { apply_end: '2026-12-01' }),
  make('expired', { apply_end: '2026-12-30', status: 'expired' }),
  make('always', { apply_end: null, deadline: '상시' }),
  make('text-past', { apply_end: null, deadline: '2026-11-10 ~ 2026-11-30' }),
];
const ids = related.pickRelated(pool, { today: TODAY, limit: 8 }).map((r) => r.slug);
assert.ok(!ids.includes('past'), '마감일이 지난 글은 빠진다');
assert.ok(!ids.includes('text-past'), '마감 문구만 있어도 지난 날짜면 빠진다');
assert.ok(!ids.includes('expired'), 'status=expired 는 빠진다');
assert.ok(ids.includes('always'), '상시는 후보에 들어간다');

// ── 최소 보장 ────────────────────────────────────────────────
const fill = related.pickRelated(
  [make('x1', { apply_end: '2026-12-20' }), make('x2', { apply_end: '2026-12-10' }), make('x3', { apply_end: null, deadline: '상시' })],
  { today: TODAY, keywords: ['전혀없는말'] },
);
assert.equal(fill.length, 3, '점수가 0이어도 3건까지 채운다');
assert.deepEqual(fill.map((r) => r.slug), ['x2', 'x1', 'x3'], '빈칸은 마감임박순(상시는 뒤)으로 채운다');

// ── 동점 정렬: 마감 임박 → 인기 → 최신 ───────────────────────
const tie = [
  make('t1', { apply_end: '2026-12-15', views: 5 }),
  make('t2', { apply_end: '2026-12-10', views: 1 }),
  make('t3', { apply_end: '2026-12-10', views: 9 }),
  make('t4', { apply_end: '2026-12-10', views: 9, created_at: '2026-11-01 00:00:00' }),
  make('t5', { apply_end: null, deadline: '상시', views: 999 }),
];
assert.deepEqual(
  related.pickRelated(tie, { today: TODAY, limit: 5 }).map((r) => r.slug),
  ['t3', 't4', 't2', 't1', 't5'],
  '마감일 → 조회수 → 최신, 상시는 뒤',
);

// ── 제외·중복·상한 ──────────────────────────────────────────
const ranked = related.rankRelated([make('a'), make('a'), make('b')], { today: TODAY });
assert.equal(ranked.length, 2, '같은 slug 는 한 번만');
assert.ok(!related.pickRelated(pool, { excludeSlug: 'open', today: TODAY, limit: 8 }).some((r) => r.slug === 'open'));
assert.ok(related.pickRelated(pool, { today: TODAY, limit: 100 }).length <= 8);

// ── 제목 낱말 뽑기 ──────────────────────────────────────────
assert.deepEqual(related.keywordsFromText('2026년 행복주택 추가모집 공고'), ['2026년', '행복주택', '추가모집']);
assert.deepEqual(related.keywordsFromText(null), []);

console.log('related checks passed');
