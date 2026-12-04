// 목록 카드 요약·정정공고 합치기 — 2026-12-04 이용자 보고서 항목의 회귀 방지.
const assert = require("node:assert/strict");
const { lib } = require("./_load-ts.cjs");

const summary = lib("card-summary");
const amendments = lib("amendments");

// ── 카드 요약 ─────────────────────────────────────────────
const boiler = "‘19.9.27일 이후 입주자모집 공고 신청 시 동일유형의 임대주택 예비 입주자로 중복선정이 되지 않으며";
assert.equal(summary.isBoilerplateSummary(boiler), true);
assert.equal(summary.isBoilerplateSummary("본 공고는 공공 마이데이터 서비스와 연계되어 있습니다"), true);

// 상투 문구면 대상으로 바꾼다
assert.equal(
  summary.cardSummary(boiler, "무주택세대구성원으로서 청년(만 19~39세)"),
  "무주택세대구성원으로서 청년(만 19~39세)",
);

// 정상 요약은 그대로 둔다
assert.equal(summary.cardSummary("청년·신혼부부를 위한 행복주택 예비입주자 모집", "청년"), "청년·신혼부부를 위한 행복주택 예비입주자 모집");

// 대상도 상투 문구도 없으면 빈 문자열 — 카드가 그 줄을 숨긴다
assert.equal(summary.cardSummary("", ""), "");

// ── 정정공고 합치기 ────────────────────────────────────────
const records = [
  { id: "1", fields: { 사업명: "수원시지역 호매실21단지, 고등2단지 행복주택 입주자격완화", 시도: "경기", 단지: "호매실21" } },
  { id: "2", fields: { 사업명: "[정정공고]수원시지역 호매실21단지, 고등2단지 행복주택 입주자격완화", 시도: "경기", 단지: "호매실21" } },
  { id: "3", fields: { 사업명: "대전 유성타워 국민임대 예비입주자 모집", 시도: "대전", 단지: "유성타워" } },
  { id: "4", fields: { 사업명: "[정정공고][정정공고]대전 유성타워 국민임대 예비입주자 모집", 시도: "대전", 단지: "유성타워" } },
  { id: "5", fields: { 사업명: "서울 청년 매입임대 예비입주자 모집", 시도: "서울" } },
];

const merged = amendments.collapseAmendments(records);
assert.equal(merged.length, 3, "같은 단지 정정공고는 한 장으로 합친다");
assert.equal(merged[0].id, "1", "원 공고 자리를 남긴다");
assert.equal(merged[0].fields.정정, true);
assert.equal(merged[0].fields.정정횟수, 1);
assert.equal(merged[1].id, "3");
assert.equal(merged[1].fields.정정횟수, 1, "정정공고 글이 하나면 1회 — 제목의 표시가 두 번이어도 한 번이다");
assert.equal(merged[2].id, "5", "정정과 무관한 공고는 그대로");

// 단지 칸에 정정 표시가 붙어 있어도 합친다 — 라이브 데이터가 이 모양이었다(2026-12-04)
const siteMarked = amendments.collapseAmendments([
  {
    id: "p1",
    fields: {
      사업명: "수원시지역 호매실21단지, 고등2단지 행복주택 입주자격완화[선계약 후검증] 입주자 모집(2026.11.23)",
      시도: "경기",
      단지: "수원시지역 호매실21단지, 고등2단지 행복주택",
    },
  },
  {
    id: "p2",
    fields: {
      사업명: "[정정공고]수원시지역 호매실21단지, 고등2단지 행복주택 입주자격완화[선계약 후검증] 입주자 모집(2026.11.23)",
      시도: "경기",
      단지: "[정정공고]수원시지역 호매실21단지, 고등2단지 행복주택",
    },
  },
]);
assert.equal(siteMarked.length, 1, "단지 칸의 [정정공고] 표시 때문에 두 장으로 갈리지 않는다");
assert.equal(siteMarked[0].id, "p1");
assert.equal(siteMarked[0].fields.정정횟수, 1);

// 정정 글만 있고 원 공고가 없으면 정정 글을 남긴다
const onlyAmend = amendments.collapseAmendments([
  { id: "a", fields: { 사업명: "[정정공고] OO단지 국민임대 모집", 시도: "서울", 단지: "OO" } },
]);
assert.equal(onlyAmend.length, 1);
assert.equal(onlyAmend[0].id, "a");
assert.equal(onlyAmend[0].fields.정정, true);

// 이름 정리
assert.equal(amendments.baseName("[정정공고][정정공고]대전 유성구 국민임대"), "대전 유성구 국민임대");
assert.equal(amendments.isAmendment("재공고 OO단지"), true);
assert.equal(amendments.isAmendment("OO단지 입주자 모집"), false);

console.log("amendments·card-summary: OK");
