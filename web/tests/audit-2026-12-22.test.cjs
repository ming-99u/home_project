// 2026-12-22 이용자 점검 — 웹 쪽 충주 정정공고 합치기('자격완화' 수식어)와 llms.txt 대표 질문.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");
const amendments = lib("amendments");

// ── 1) '자격완화' 수식어가 원 공고와 정정판을 가르지 않는다 ────────────────────
assert.equal(
  amendments.baseName("충주시지역 국민(매입)임대주택 자격완화 입주자 모집 공고('26.12.18)"),
  amendments.baseName("충주시지역 국민(매입)임대주택 입주자 모집 공고('26.12.18)"),
  "'자격완화' 수식어는 기본 이름에서 뺀다",
);

const merged = amendments.collapseAmendments([
  {
    id: "lh-2015122300021229",
    fields: { 사업명: "충주시지역 국민(매입)임대주택 입주자 모집 공고('26.12.18)", 시도: "충북", 공사: "LH" },
  },
  {
    id: "lh-2015122300021233",
    fields: {
      사업명: "[정정공고]충주시지역 국민(매입)임대주택 자격완화 입주자 모집 공고('26.12.18)",
      시도: "충북",
      공사: "LH",
    },
  },
]);
assert.equal(merged.length, 1, "충주 원 공고와 자격완화 정정공고는 목록에서 한 장으로 합친다");
assert.equal(merged[0].fields.정정, true);

// ── 2) llms.txt 대표 질문 — 오늘 신규 4건 ────────────────────────────────────
const llms = read("app/llms.txt/route.ts");
assert.match(llms, /FEATURED_QUESTIONS/);
assert.match(llms, /## 대표 질문/);
for (const slug of ["sh-315155", "sh-315160", "lh-2015122300021233", "lh-2015122300021231"]) {
  assert.match(llms, new RegExp(slug), `대표 질문에 ${slug} 공고가 들어간다`);
}
assert.match(llms, /listedSlugs\.has\(item\.slug\)/, "내려간 공고는 대표 질문에서 뺀다");

console.log("audit-2026-12-22 checks passed");
