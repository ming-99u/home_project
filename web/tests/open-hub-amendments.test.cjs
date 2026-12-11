// `/open` 도 정정공고를 한 장으로 합치는지 지킨다 — 2026-12-11 실측.
//
// PR #47 이 게시일 병기(`(12.07 공고)`·`(12.10 공고)`)를 묶음 키에서 떼어 내
// 부천 행복주택 원·정정 글(lh:…1172·…1191)이 합쳐지게 했는데, 라이브 `/open` 에는 두 장이
// 그대로 남았다. `/latest`·홈 목록은 `collapseAmendments` 를 거치지만
// `listOpenProgramsHub` 만 빠져 있었기 때문이다. 화면마다 규칙이 다르면 다음에도 같은 일이 생긴다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const amendments = lib("amendments");

// ── 1) 배선 — /open 이 쓰는 함수가 합치기를 거친다 ─────────────────────
const web = path.join(__dirname, "..");
const db = fs.readFileSync(path.join(web, "lib/db.ts"), "utf8");
const start = db.indexOf("export async function listOpenProgramsHub");
assert.ok(start > 0, "listOpenProgramsHub 를 찾지 못했다");
const body = db.slice(start, db.indexOf("\n}\n", start));

assert.match(body, /collapseAmendments\(/, "listOpenProgramsHub 은 collapseAmendments 를 거쳐야 한다 — /open 에 원·정정 글이 두 장으로 뜬다");
assert.match(body, /withReviewCounts\(\s*\/\/|withReviewCounts\(/, "후기 수는 그대로 붙인다");
assert.ok(
  body.indexOf("collapseAmendments(") < body.indexOf("toProgramRecord(") + 400,
  "합치기는 카드 레코드(toProgramRecord)를 만든 뒤에 한다",
);

// 홈 목록·/latest 도 같은 규칙을 쓴다(한쪽만 고치면 또 갈라진다)
for (const fn of ["export async function listPrograms(", "export async function listRecentPrograms("]) {
  const at = db.indexOf(fn);
  if (at < 0) continue;
  const chunk = db.slice(at, at + 12000);
  assert.match(chunk, /collapseAmendments\(/, `${fn} 도 collapseAmendments 를 거쳐야 한다`);
}

// ── 2) 동작 — 허브 레코드(applicationEnd·dday 가 붙은 모양)도 합쳐진다 ──
// 라이브 /open 이 넘기는 값 그대로: 두 글의 사업명만 게시일 병기와 [정정공고] 표시가 다르다.
const hub = amendments.collapseAmendments([
  {
    id: "lh:2015122300021172",
    fields: {
      사업명: "20261207_부천시 행복주택 예비입주자 모집공고 (12.07 공고)",
      카테고리: "행복주택",
      지원대상: "대학생, 청년, 신혼부부, 한부모가족, 일반",
      지원금액: "보증금 2,491만원~1억 2,286만원 · 월 10만원~51만원",
      시도: "경기",
      공사: "LH",
      단지: "20261207_부천시 행복주택",
    },
    applicationEnd: "2026-12-23",
    dday: 12,
  },
  {
    id: "lh:2015122300021191",
    fields: {
      사업명: "[정정공고]20261207_부천시 행복주택 예비입주자 모집공고 (12.10 공고)",
      카테고리: "행복주택",
      지원대상: "대학생, 청년, 신혼부부, 한부모가족, 일반",
      지원금액: "보증금 2,491만원~1억 2,286만원 · 월 10만원~51만원",
      시도: "경기",
      공사: "LH",
      단지: "20261207_부천시 행복주택",
    },
    applicationEnd: "2026-12-23",
    dday: 12,
  },
]);

assert.equal(hub.length, 1, "/open 카드도 한 장으로 합쳐야 한다");
assert.equal(hub[0].id, "lh:2015122300021172", "원 공고 자리를 남긴다(/latest 와 같다)");
assert.equal(hub[0].fields.정정, true, "합친 카드에는 '정정' 배지가 붙는다");
assert.equal(hub[0].fields.정정횟수, 1);
assert.equal(hub[0].applicationEnd, "2026-12-23", "허브가 쓰는 마감·D-day 는 그대로 남는다");
assert.equal(hub[0].dday, 12);

// 정정과 무관한 글은 허브에서도 그대로 — 합치기가 목록을 줄이지 않는다
const untouched = amendments.collapseAmendments([
  { id: "a", fields: { 사업명: "서울 청년 매입임대 예비입주자 모집", 시도: "서울", 공사: "LH" }, applicationEnd: "2026-12-20", dday: 9 },
  { id: "b", fields: { 사업명: "부산 행복주택 예비입주자 모집", 시도: "부산", 공사: "LH" }, applicationEnd: null, dday: null },
]);
assert.equal(untouched.length, 2);
assert.equal(untouched[0].fields.정정, undefined, "정정 표시가 없는 카드에는 배지를 달지 않는다");

// 다른 공사의 같은 제목은 /open 에서도 합치지 않는다
const agencies = amendments.collapseAmendments([
  { id: "lh", fields: { 사업명: "2026년 3차 매입임대 예비입주자 모집", 시도: "서울", 공사: "LH" }, applicationEnd: "2026-12-20", dday: 9 },
  { id: "sh", fields: { 사업명: "[정정공고]2026년 3차 매입임대 예비입주자 모집", 시도: "서울", 공사: "SH" }, applicationEnd: "2026-12-20", dday: 9 },
]);
assert.equal(agencies.length, 2);

console.log("open-hub-amendments: OK");
