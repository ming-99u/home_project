// 2026-12-20 /admin 공개 수 불일치 — 기업 전용(기업체 기숙사) 공고는 라이브 목록처럼 운영자 집계에서도 뺀다.
//
// gh:811 "연천BIX 경기행복주택 기업체 기숙사 추가모집 공고" 는 개인이 신청할 수 없어 목록 쿼리
// (dropEnterpriseOnly)에서 빠지지만, getAdminOverview 는 상태만 세어 47건 라이브 목록을 48건으로 셌다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");
const DB = lib("db");

// ── 1) 기업 전용 제목 판정 ───────────────────────────────────────────────────
const enterpriseName = "연천BIX 경기행복주택 기업체 기숙사 추가모집 공고";
assert.equal(DB.isEnterpriseOnlyTitle(enterpriseName), true, "gh:811 은 기업 전용 공고다");
assert.equal(DB.isEnterpriseOnlyTitle("기숙사형 청년주택 입주자 모집"), false, "기숙사형 청년주택은 개인 신청 공고다");

// ── 2) 운영자 집계 필터 — 라이브 목록과 같은 기준 ─────────────────────────────
const rows = [
  { id: "gh:811", name: enterpriseName, apply_end: "2099-12-31", deadline: null, extra: null },
  { id: "lh:1", name: "2027년 청년매입임대 입주자 모집", apply_end: "2099-12-31", deadline: null, extra: null },
  { id: "sh:2", name: "기숙사형 청년주택 입주자 모집", apply_end: "2099-12-31", deadline: null, extra: null },
  { id: "lh:past", name: "마감 지난 공고", apply_end: "2020-01-01", deadline: null, extra: null },
  {
    id: "sh:314244",
    name: "정정 전 공고",
    apply_end: "2099-12-31",
    deadline: null,
    extra: { superseded_by: "fixed", superseded_name: "정정 공고" },
  },
];
assert.deepEqual(
  DB.adminLiveProgramRows(rows).map((r) => r.id),
  ["lh:1", "sh:2"],
  "기업 전용·마감 지난 글·대체된 옛 글은 빠지고 개인 신청 공고만 남는다",
);

// ── 3) getAdminOverview 가 이 필터를 실제로 쓴다 ───────────────────────────────
const db = read("lib/db.ts");
assert.match(
  db,
  /export function adminLiveProgramRows[\s\S]*!isEnterpriseOnlyTitle\(r\.name\)/,
  "필터는 라이브 목록과 같은 isEnterpriseOnlyTitle 을 쓴다",
);
assert.match(db, /getAdminOverview[\s\S]*adminLiveProgramRows\(allRows\)/, "운영자 공개 수는 adminLiveProgramRows 로 거른다");

console.log("admin-overview-enterprise: ok");
