// 2026-12-13 통합 점검 — 공공임대모아 4건.
//
// 1) 같은 사이트에서 38 / 37 / 36 / 35 네 숫자가 동시에 보였다
//    (홈·stats 38 · /api/programs total 37 · records 36 · /open 35).
//    원인: stats RPC 는 마감 지난 글까지 세고, total 은 head count 라 정정공고를 병합하지 않았고,
//    /open 은 '일정 확인' 글을 총수에서 뺐다. 이제 모두 **마감 지난 글 제외 + 정정공고 병합** 한 기준.
// 2) pitfalls 가 있으면 guide.mistakes 가 화면에서 사라졌다 — 두 목록을 합쳐 최대 5개.
// 3) 모바일 '지금 신청 가능한 공고 보기' 가 '보기' 로만 남았다 — 좁은 화면 라벨을 짧게 유지.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib } = require('./_load-ts.cjs');

const web = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(web, rel), 'utf8');

// ── 1) 한 기준으로 센다 ────────────────────────────────────────────────
const db = read('lib/db.ts');

// 총계는 목록 레코드와 같은 기준 — head count 쿼리를 다시 쓰지 않는다
const listPrograms = db.slice(db.indexOf('export async function listPrograms('));
const totalBlock = listPrograms.slice(listPrograms.indexOf('if (params.withTotal)'), listPrograms.indexOf('return result;'));
assert.match(totalBlock, /result\.records\.length/, '총계는 records(정정공고 병합 후)와 같은 기준이어야 한다');
assert.doesNotMatch(totalBlock, /totalCount\(/, 'head count 로 따로 세면 records 와 갈린다');
assert.doesNotMatch(db, /const totalCount = async/, '정정공고를 병합하지 않는 head count 는 걷어낸다');

// 목록을 만드는 같은 함수를 통계도 쓴다
assert.match(db, /export async function listOpenCandidates/, '통계가 쓸 공개 후보 목록 함수');
const candidates = db.slice(db.indexOf('export async function listOpenCandidates'));
assert.match(candidates.slice(0, 700), /listPrograms\(/, '후보 목록은 목록 함수를 그대로 지나야 한다(규칙이 갈리지 않게)');

const stats = read('lib/stats.ts');
assert.match(stats, /listOpenCandidates/, '통계는 목록과 같은 모집단을 써야 한다');
assert.doesNotMatch(stats, /fetchProgramStats\(|\b\.rpc\(/, 'RPC 를 다시 쓰면 마감 지난 글이 섞인다');

// /open 총수는 카드 수(정정 병합 후) 전체
const openPage = read('app/open/page.tsx');
assert.match(openPage, /const total = records\.length/, '/open 총수는 목록 전체여야 한다');
assert.doesNotMatch(openPage, /const total = soon\.length \+ open\.length/, '일정 확인 글을 빼면 홈·API 와 갈린다');
assert.match(openPage, /일정 확인[\s\S]{0,80}건 포함/, "'일정 확인 N건 포함' 으로 총수에 들어 있음을 밝힌다");

// 통계 계산 — 중복 세지 않고 분류·지역 이름을 정규화한다
const { statsFromRecords, summarizeStats } = lib('stats');
const fromRecords = statsFromRecords([
  { fields: { 카테고리: '국민임대', 시도: '서울특별시' } },
  { fields: { 카테고리: '국민임대', 시도: '서울' } },
  { fields: { 카테고리: '매입임대', 시도: '경기' } },
]);
assert.equal(fromRecords.total, 3);
assert.equal(fromRecords.byCategory['국민임대'], 2, '옛 분류 이름도 6종으로 맞춘다');
assert.equal(fromRecords.byRegion['서울'], 2, '서울특별시·서울은 한 지역');
assert.equal(
  Object.values(fromRecords.byCategory).reduce((a, b) => a + b, 0),
  fromRecords.total,
  '탭 건수 합 = 전체 건수',
);
assert.equal(summarizeStats([{ category: '복리시설', region: '서울', cnt: 1 }]).total, 0, '6종 밖 분류는 세지 않는다');

// ── 2) pitfalls + guide.mistakes 병합 ────────────────────────────────
const detail = lib('detail-blocks');
const merged = detail.resolveDetailBlocks(
  { pitfalls: [{ title: '무주택 요건', detail: '세대구성원 전원 무주택' }] },
  { mistakes: ['무주택 요건', '소득 기준 초과', '자산 한도 초과', '자동차 기준', '거주 기간', '여섯번째'] },
);
assert.ok(merged.pitfalls.length >= 3, 'db 와 guide 를 합쳐 보여 준다');
assert.equal(merged.pitfalls.length, 5, '최대 5개');
assert.equal(merged.pitfalls.filter((p) => p.title === '무주택 요건').length, 1, '같은 제목은 한 번만');
assert.equal(merged.pitfalls[0].title, '무주택 요건', 'db 항목이 앞에 온다');
assert.equal(merged.pitfallsSource, 'mixed', '두 곳에서 왔으면 화면 문구도 그렇게');
// db 만 있을 때는 예전 그대로
const dbOnly = detail.resolveDetailBlocks({ pitfalls: [{ title: '무주택 요건' }] }, { mistakes: ['무주택 요건'] });
assert.equal(dbOnly.pitfalls.length, 1);
assert.equal(dbOnly.pitfallsSource, 'db');
// guide 만 있을 때
const guideOnly = detail.resolveDetailBlocks({}, { mistakes: ['소득 기준 초과'] });
assert.equal(guideOnly.pitfallsSource, 'guide');
assert.equal(guideOnly.pitfalls.length, 1);

const pitfallsBlock = read('components/PitfallsBlock.tsx');
assert.match(pitfallsBlock, /"mixed"/, 'PitfallsBlock 이 mixed 출처를 받는다');

// ── 3) 모바일 '이번 주 소식' 라벨 ──────────────────────────────────
const home = read('app/HomeClient.tsx');
assert.match(home, /week-link-long/, '넓은 화면 라벨');
assert.match(home, /week-link-short[\s\S]{0,40}공고 전체/, "'보기' 만 남지 않게 짧은 라벨을 둔다");
const css = read('app/globals.css');
assert.doesNotMatch(css, /\.hero-week \.week-link span \{ display: none; \}/, "'보기'만 남기던 규칙은 걷어낸다");
assert.match(css, /\.hero-week \.week-link-short \{ display: inline; \}/, '좁은 화면에서 짧은 라벨을 보여 준다');

// 상단 안내 바 구분점 — '접수·자격' 이 줄 끝/줄 머리에서 쪼개지지 않게 한 덩어리
const notice = read('components/NotOfficialNotice.tsx');
assert.match(notice, /whitespace-nowrap[\s\S]{0,40}접수·자격/, '구분점 앞뒤를 한 덩어리로 묶는다');

console.log('audit 2026-12-13 checks passed');
