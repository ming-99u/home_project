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

// ── 접수 기간을 접수 시작·마감(apply_start/apply_end)에 맞춘다 (2026-12-12) ─────────
// 라이브 lh-2015122300021156: 표의 `접수 기간` 2026.12.18 · 같은 화면 `접수 마감` 2026-12-16 이
// 한 글에서 어긋났다 — 표에서 서류제출대상자 발표일을 집어 온 값이라 날짜 원본에 맞춘다.
assert.equal(
  S.alignApplyPeriod('2026.12.18', '2026-12-14', '2026-12-16'),
  '2026.12.14 ~ 2026.12.16',
  '다른 일정 날짜를 집어 온 접수 기간은 접수 시작·마감으로 바꾼다',
);
assert.equal(
  S.alignApplyPeriod('2026. 12. 14.(월) 10:00 ~ 12. 16.(수) 16:00', '2026-12-14', '2026-12-16'),
  '2026. 12. 14.(월) 10:00 ~ 12. 16.(수) 16:00',
  '같은 날을 가리키면 공고문 표기(요일·시각)를 그대로 둔다',
);
assert.equal(S.alignApplyPeriod('2026-12-14 ~ 2026-12-16', '2026-12-14', '2026-12-16'), '2026-12-14 ~ 2026-12-16');
assert.equal(S.alignApplyPeriod('12. 14. ~ 12. 16.', '2026-12-14', '2026-12-16'), '2026.12.14 ~ 2026.12.16', '연도가 없는 표기는 접수 시작·마감으로 채운다');
assert.equal(S.alignApplyPeriod('2026.12.18', null, '2026-12-16'), '2026.12.18', '접수 시작이 없으면 맞출 기준이 없다');
assert.equal(S.alignApplyPeriod('2026.12.18', '2026-12-14', '상시'), '2026.12.18', 'ISO 날짜가 아니면 건드리지 않는다');
assert.equal(S.alignApplyPeriod('', '2026-12-14', '2026-12-16'), '2026.12.14 ~ 2026.12.16', '값이 비면 접수 시작·마감으로 채운다');
assert.equal(S.applyPeriodText('2026-12-14', '2026-12-16'), '2026.12.14 ~ 2026.12.16');
assert.equal(S.applyPeriodText('2026-12-14', null), '');

// 행 묶음 — 접수 행이 있으면 그 값만, 없으면 맨 앞에 붙인다
assert.deepEqual(
  S.alignScheduleRows(
    [
      ['접수', '2026.12.18'],
      ['서류제출', '2026.12.21 ~ 2026.12.23'],
      ['마감', '2026-12-16'],
    ],
    '2026-12-14',
    '2026-12-16',
  ),
  [
    ['접수', '2026.12.14 ~ 2026.12.16'],
    ['서류제출', '2026.12.21 ~ 2026.12.23'],
    ['마감', '2026-12-16'],
  ],
  '접수 행은 고치고 다른 일정은 그대로 둔다',
);
assert.deepEqual(
  S.alignScheduleRows([['당첨자발표', '2027.04.14']], '2026-12-14', '2026-12-16'),
  [
    ['접수', '2026.12.14 ~ 2026.12.16'],
    ['당첨자발표', '2027.04.14'],
  ],
  '접수 행이 없으면 맨 앞에 붙인다',
);
assert.deepEqual(
  S.alignScheduleRows([['당첨자발표', '2027.04.14']], null, '2026-12-16'),
  [['당첨자발표', '2027.04.14']],
  '접수 시작·마감이 없으면 그대로',
);

// ── 접수 시작일이 DB 에 없을 때 — 한눈에 보기 '언제'에서 읽는다 (2026-12-12) ─────
// 라이브 lh:…1156·1157·1160·1163·1186·1154 는 apply_start 가 비어 있고, 표에는
// 서류제출대상자 발표일이 접수로 들어가 있었다. 같은 화면 '언제'는 접수 12.14~16 이라고 적힌다.
const BAD = [
  ['접수', '2026.12.18'],
  ['서류제출', '2026.12.21 ~ 2026.12.23'],
  ['당첨자발표', '2027.04.14'],
  ['마감', '2026-12-16'],
];
assert.deepEqual(S.applyRangeFromWhen('접수 2026. 12. 14.(월) 10:00 ~ 12. 16.(수) 16:00 · 서류접수 12. 21.~23.', '2026-12-16'), [
  '2026-12-14',
  '2026-12-16',
]);
assert.deepEqual(S.applyRangeFromWhen('2026.12.21.(월) 10:00 ~ 12.23.(수) 16:00 접수, 서류제출 12.28.~12.30.', '2026-12-23'), [
  '2026-12-21',
  '2026-12-23',
]);
assert.equal(S.applyRangeFromWhen('접수 2026. 12. 14. ~ 12. 16.', '2026-12-15'), null, '끝 날짜가 마감일과 다르면 쓰지 않는다');
assert.equal(S.applyRangeFromWhen('서류접수 12. 28.~12.30.', '2026-12-30'), null, '서류 접수 기간을 신청 기간으로 읽지 않는다');
assert.equal(S.applyRangeFromWhen('오늘부터 접수', '2026-12-16'), null);
assert.equal(S.applyRangeFromWhen('접수 2026. 12. 14. ~ 12. 16.', null), null, '마감일이 없으면 맞출 기준이 없다');
assert.deepEqual(
  S.alignScheduleRows(BAD, null, '2026-12-16', '접수 2026. 12. 14.(월) 10:00 ~ 12. 16.(수) 16:00 · 서류접수 12. 21.~23.'),
  [
    ['접수', '2026.12.14 ~ 2026.12.16'],
    ['서류제출', '2026.12.21 ~ 2026.12.23'],
    ['당첨자발표', '2027.04.14'],
    ['마감', '2026-12-16'],
  ],
  '접수 시작일이 비어도 요약의 접수 구간으로 고친다',
);
assert.deepEqual(
  S.alignScheduleRows(BAD, null, '2026-12-16', '오늘부터 접수'),
  [
    ['서류제출', '2026.12.21 ~ 2026.12.23'],
    ['당첨자발표', '2027.04.14'],
    ['마감', '2026-12-16'],
  ],
  '맞출 값이 없으면 마감일과 맞서는 접수 행은 그리지 않는다',
);
assert.deepEqual(
  S.alignScheduleRows(BAD, null, null, '오늘부터 접수'),
  BAD,
  '접수 마감도 없으면 표 값을 그대로 둔다',
);
assert.deepEqual(
  S.alignScheduleRows([['접수', '12. 18.']], null, '2026-12-16', ''),
  [['접수', '12. 18.']],
  '연도가 없는 표기만 있으면 섬불리 걸러내지 않는다',
);
assert.deepEqual(
  S.alignScheduleRows([['접수', '2026.12.09 ~ 2026.12.12'], ['마감', '2026-12-15']], null, '2026-12-15', ''),
  [
    ['접수', '2026.12.09 ~ 2026.12.12'],
    ['마감', '2026-12-15'],
  ],
  '마감보다 앞서는 접수 기간은 공고문 표기대로 둔다',
);

// ── 컴포넌트·페이지가 이 함수를 거쳐 그리는가 ──────────────
const post = fs.readFileSync(path.join(__dirname, '../app/post/[slug]/page.tsx'), 'utf8');
assert.match(rental, /alignScheduleRows\(/, '모집 일정은 접수 시작·마감에 맞춘 뒤 그린다');
assert.match(rental, /applyStart=\{applyStart\}|applyStart,/, '접수 시작을 받는다');
assert.match(post, /<RentalFacts[\s\S]{0,400}applyStart=\{post\.신청시작일\}/, '상세는 접수 시작일을 넘긴다');
assert.match(post, /<RentalFacts[\s\S]{0,400}applyEnd=\{post\.신청마감일\}/, '상세는 접수 마감일을 넘긴다');

console.log('schedule-facts: ok');
