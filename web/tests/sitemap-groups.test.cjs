// 같은 공고 묶음의 대표 — 사이트맵·상세 canonical 이 목록과 같은 한 장을 고른다 (node tests/sitemap-groups.test.cjs)
// 2026-12-12 서치콘솔: 옥류서원 `sh-314619`·`sh-314244` 가 같은 제목으로 둘 다 색인 대상이었다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const { groupHeads, collapseAmendments } = lib("amendments");

const rec = (id, 사업명, extra = {}) => ({ id, fields: { 사업명, 시도: "서울", 공사: "SH", ...extra } });

// 1) 같은 제목 두 글 — 먼저 나온 글(목록 순서: 마감 가까운 순)이 대표
const okryu = [
  rec("sh-314619", "[토지임대부 사회주택] 옥류서원 입주자 모집 공고문"),
  rec("sh-314244", "[토지임대부 사회주택] 옥류서원 입주자 모집 공고문"),
];
let heads = groupHeads(okryu);
assert.equal(heads.get("sh-314619"), "sh-314619");
assert.equal(heads.get("sh-314244"), "sh-314619", "뒤에 나온 같은 공고는 대표를 가리킨다");
// 목록이 남기는 한 장과 같다
assert.deepEqual(collapseAmendments(okryu).map((r) => r.id), ["sh-314619"]);

// 2) 정정공고 — 원 공고가 대표(목록과 같은 규칙)
heads = groupHeads([
  rec("a2", "[정정공고] 호매실21단지 행복주택", { 공사: "LH", 시도: "경기" }),
  rec("a1", "호매실21단지 행복주택", { 공사: "LH", 시도: "경기" }),
]);
assert.equal(heads.get("a2"), "a1");
assert.equal(heads.get("a1"), "a1");

// 3) 다른 공사의 같은 제목은 합치지 않는다
heads = groupHeads([rec("lh-1", "매입임대 입주자 모집", { 공사: "LH" }), rec("sh-1", "매입임대 입주자 모집")]);
assert.equal(heads.get("lh-1"), "lh-1");
assert.equal(heads.get("sh-1"), "sh-1");

// 4) 사이트맵·상세가 이 규칙을 쓰는지 (배선 확인)
const dbCode = fs.readFileSync(path.join(__dirname, "..", "lib", "db.ts"), "utf8");
const sitemapFn = dbCode.slice(dbCode.indexOf("export async function listSitemapPrograms"), dbCode.indexOf("export async function listDetailSlugs"));
assert.match(sitemapFn, /supersededBy\(r\.extra\)/, "정정대체(noindex) 글은 사이트맵에서 뺀다");
assert.match(sitemapFn, /groupHeads\(/, "묶음 대표만 사이트맵에 넣는다");
const detail = fs.readFileSync(path.join(__dirname, "..", "app", "post", "[slug]", "page.tsx"), "utf8");
assert.match(detail, /programGroupHead\(/, "상세 canonical 이 묶음 대표를 본다");
assert.match(detail, /canonical: canonicalUrl/);

console.log("sitemap-groups: ok");
