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

// 공고문 머리말이 요약으로 나가던 카드 — 대상으로 바꿔 무슨 공고인지 보이게 (2026-12-11)
for (const head of [
  "(기준일) 모집공고일은 2026.11.26(목)이며, 이는 입주자격 판단 기준일이 됩니다.",
  "자세한 활용 방법은 공고문을 참고하시기 바랍니다.",
  "세부적인 사항은 아래 공고문 숙지사항과 [예비입주자 발표 및 계약 안내]를 참조하시기 바랍니다.",
]) {
  assert.equal(summary.isBoilerplateSummary(head), true, head);
}
assert.equal(
  summary.cardSummary("(기준일) 모집공고일은 2026.11.26(목)이며, 이는 입주자격 판단 기준일이 됩니다.", "청년, 신혼부부"),
  "청년, 신혼부부",
  "머리말 요약은 대상으로 바꾼다",
);

// 대괄호가 낀 머리말 — /open 카드에 남아 있던 실제 문장(2026-12-11 실측)
const bracketHead = "세부적인 사항은 아래 [공고문 숙지사항] 및 [당첨 발표 및 계약안내] 내용을 참조하시기 바랍니다.";
assert.equal(summary.isBoilerplateSummary(bracketHead), true, "아래 [공고문 처럼 대괄호가 끼어도 머리말이다");
assert.equal(summary.cardSummary(bracketHead, "서울, 경기, 인천"), "서울, 경기, 인천");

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

// 같은 제목이라도 공사가 다르면 다른 공고 — 한 공사의 정정공고가 다른 공사 글을 삼키면 안 된다
const agencies = amendments.collapseAmendments([
  { id: "lh-1", fields: { 사업명: "2026년 3차 매입임대 예비입주자 모집", 시도: "서울", 공사: "LH" } },
  { id: "sh-1", fields: { 사업명: "[정정공고]2026년 3차 매입임대 예비입주자 모집", 시도: "서울", 공사: "SH" } },
]);
assert.equal(agencies.length, 2, "공사가 다르면 합치지 않는다");
assert.equal(agencies[0].fields.정정, undefined);

// ── 정정공고로 대체된 글 (2026-12-05) ────────────────────────
// 파이프라인이 원 공고를 내리며 extra.superseded_by 에 정정판 slug 를 남긴다(006).
assert.deepEqual(amendments.supersededBy({ superseded_by: "lh-2015122300021111", superseded_name: "[정정공고]대전 유성타워" }), {
  slug: "lh-2015122300021111",
  name: "[정정공고]대전 유성타워",
});
assert.equal(amendments.supersededBy({ superseded_by: "" }), null, "slug 가 비면 대체된 글이 아니다");
assert.equal(amendments.supersededBy({}), null);
assert.equal(amendments.supersededBy(null), null);
assert.equal(amendments.supersededBy("문자열"), null);

// ── 단지 빈칸 정정공고 (2026-12-06 유성타워 lh:…1075 + …1111) ──
// 정정 글은 상세 공급정보가 비어 단지 칸이 빈 채로 들어온다 — 같은 이름의 원 공고 단지를 쓴다.
const emptySite = amendments.collapseAmendments([
  {
    id: "lh-2015122300021075",
    fields: { 사업명: "대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대 입주자격완화", 시도: "대전", 단지: "대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대", 공사: "LH" },
  },
  {
    id: "lh-2015122300021111",
    fields: { 사업명: "[정정공고]대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대 입주자격완화", 시도: "대전", 단지: null, 공사: "LH" },
  },
]);
assert.equal(emptySite.length, 1, "단지가 비어도 같은 공고의 정정판은 한 장으로 합친다");
assert.equal(emptySite[0].fields.정정, true);

// 같은 이름의 단지가 둘이면 어느 쪽인지 모른다 — 합치지 않는다
const ambiguous = amendments.collapseAmendments([
  { id: "a", fields: { 사업명: "같은 이름 공고", 시도: "대전", 단지: "가 단지 국민임대", 공사: "LH" } },
  { id: "b", fields: { 사업명: "같은 이름 공고", 시도: "대전", 단지: "나 단지 국민임대", 공사: "LH" } },
  { id: "c", fields: { 사업명: "[정정공고]같은 이름 공고", 시도: "대전", 공사: "LH" } },
]);
assert.equal(ambiguous.length, 3);

// ── 제목 끝 게시일 병기 (2026-12-11 부천 행복주택 …1172 / …1191) ──
// 같은 배치에 원·정정 글이 함께 오면 파이프라인이 `(12.07 공고)`·`(12.10 공고)`를 붙인다.
// 이 표시를 키에 남기면 같은 공고가 목록에 두 장으로 보인다.
const roundSuffix = amendments.collapseAmendments([
  {
    id: "lh-2015122300021172",
    fields: { 사업명: "20261207_부천시 행복주택 예비입주자 모집공고 (12.07 공고)", 시도: "경기", 시군구: "부천시", 단지: "부천시 행복주택", 공사: "LH" },
  },
  {
    id: "lh-2015122300021191",
    fields: { 사업명: "[정정공고]20261207_부천시 행복주택 예비입주자 모집공고 (12.10 공고)", 시도: "경기", 시군구: "부천시", 단지: "부천시 행복주택", 공사: "LH" },
  },
]);
assert.equal(roundSuffix.length, 1, "게시일 병기만 다른 원·정정 글은 한 장으로 합친다");
assert.equal(roundSuffix[0].fields.정정, true);
assert.equal(amendments.baseName("대전 유성구 국민임대 예비입주자모집공고(2026.11.16)"), "대전 유성구 국민임대 예비입주자모집공고(2026.11.16)", "공고일 괄호는 이름의 일부라 남긴다");

console.log("amendments·card-summary: OK");
