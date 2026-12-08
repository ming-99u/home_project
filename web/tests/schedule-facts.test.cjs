// lib/schedule-facts.ts — 모집 일정 값 정리 (node tests/schedule-facts.test.cjs)
//
// 2026-12-08 라이브(sh-314511): 일정 카드에 `당첨자발표일 : 9999.01.01` 이 그대로 나갔다.
//  1) 공고문 표 머리글이 값에 섞여 라벨이 함께 보였다
//  2) 9999.01.01 은 "미정"을 적는 자리표시 날짜다 — 마감 계산에서 D-9999 가 되던 값(2026-12-07)
// 파이프라인(normalize.schedule_value)과 같은 규칙을 화면에서도 적용한다 — 이미 DB 에 들어간 글도 바로 고쳐진다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib } = require('./_load-ts.cjs');

const S = lib('schedule-facts');
const now = new Date('2026-12-08T03:00:00Z'); // KST 12-08 12:00

// ── 라벨 접두 ───────────────────────────────────────────────
assert.equal(S.tidyScheduleValue('당첨자발표일 : 2026.12.05', now), '2026.12.05');
assert.equal(
  S.tidyScheduleValue('계약기간 : 2026.12.08 ~ 2026.12.12', now),
  '2026.12.08 ~ 2026.12.12',
  '라벨을 떼고 날짜 구간은 그대로',
);
assert.equal(S.tidyScheduleValue('접수 : 2026.12.01 ~ 12.09', now), '2026.12.01 ~ 12.09');

// ── 자리표시 날짜 ───────────────────────────────────────────
assert.equal(S.tidyScheduleValue('당첨자발표일 : 9999.01.01', now), '', '자리표시뿐이면 행을 그리지 않는다');
assert.equal(S.tidyScheduleValue('9999.12.31', now), '');
assert.equal(S.tidyScheduleValue('2026.12.01 ~ 9999.12.31', now), '2026.12.01', '좋은 날짜만 남긴다');
assert.equal(S.tidyScheduleValue('9999.01.01 ~ 2026.12.09', now), '2026.12.09');

// ── 날짜 없음 / 연도 없는 표기 ──────────────────────────────
assert.equal(S.tidyScheduleValue('당첨자 발표', now), '', '라벨만 남은 값은 일정이 아니다');
assert.equal(S.tidyScheduleValue('', now), '');
assert.equal(S.tidyScheduleValue(null, now), '');
assert.equal(S.tidyScheduleValue('12.05 ~ 12.09', now), '12.05 ~ 12.09', '연도가 없는 표기는 공고문 그대로');
assert.equal(S.tidyScheduleValue('2026.02 입주예정', now), '2026.02 입주예정');

// ── hasScheduleDate ────────────────────────────────────────
assert.equal(S.hasScheduleDate('2026.12.05'), true);
assert.equal(S.hasScheduleDate('12월 5일'), true);
assert.equal(S.hasScheduleDate('당첨자 발표'), false);
assert.equal(S.hasScheduleDate(''), false);

// ── 컴포넌트가 이 함수를 거쳐 그리는가 ──────────────────────
const rental = fs.readFileSync(path.join(__dirname, '../components/RentalFacts.tsx'), 'utf8');
assert.match(rental, /tidyScheduleValue\(String\(value/, '일정 값은 정리해서 그린다');
assert.match(rental, /isPastMoveIn\(String\(value\), referenceDate\)/, '과거 입주예정은 계속 거른다');

// ── 상세 SSR 에 로딩 문구가 박히지 않는가 (2026-12-08) ─────
// 상세는 배포 때 HTML 로 만들어져 캐시된다 — 처음 그림에 "후기를 불러오고 있어요…"가 들어가면
// 그 문구가 모든 상세 페이지 HTML 에 남는다. 브라우저에서 마운트된 뒤에만 보여 준다(복지모아·비즈모아와 같다).
const community = fs.readFileSync(path.join(__dirname, '../components/CommunityProgramReviews.tsx'), 'utf8');
const loadingBlock = community.slice(community.indexOf('if (!data)'), community.indexOf('const total'));
assert.ok(loadingBlock.length > 0, '로딩 분기를 찾는다');
assert.match(loadingBlock, /mounted &&/, '로딩 문구는 mounted 뒤에만 그린다');
assert.ok(
  !/후기를 불러오고 있어요/.test(loadingBlock.replace(/mounted &&[\s\S]*/, '')),
  'SSR 에서 그리는 부분(첫 화면)에는 로딩 문구가 없다',
);

console.log('schedule-facts: ok');
