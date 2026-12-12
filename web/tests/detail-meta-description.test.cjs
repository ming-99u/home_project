// 상세 페이지 메타 영역의 상투 안내문 (app/post/[slug]/page.tsx · 2026-12-12 점검)
//
// 지키려는 것
//  1) <meta name="description">·og:description·twitter:description·JSON-LD description 이
//     화면 리드·카드와 **같은 정리 규칙**(stripBoilerplateLead)을 쓴다.
//     lh:…1156·1157·1160 은 요약이 "□ LH에서는 마이홈센터(☏1600-1004…)를 통해 … 상담을 실시하고
//     있습니다." 로 시작해, 화면은 정리됐는데 메타 영역에만 이 문장이 남아 있었다(HTML 내 8회 = 메타 4곳 ×2).
//  2) 요약이 안내문뿐이라 정리하면 빈 값이 되는 공고에서도 메타설명으로 안내문이 새지 않는다
//     — 이 경우가 메타설명을 원본 summary 로 두었을 때 실제로 새던 자리다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const ROOT = path.join(__dirname, "..");
const page = fs.readFileSync(path.join(ROOT, "app/post/[slug]/page.tsx"), "utf8");

// ── 1) page.tsx 가 요약을 한 번만 정리해 요약·메타설명에 같이 쓴다 ──────────────
assert.match(
  page,
  /const cleanSummary = stripBoilerplateLead\(program\.summary\) \|\| undefined;/,
  "요약은 stripBoilerplateLead 로 한 번만 정리한다"
);
assert.match(page, /요약: cleanSummary,/, "화면 리드·카드 요약은 정리된 값");
assert.match(page, /메타설명: cleanSummary,/, "메타설명도 같은 정리된 값 — 원본 summary 를 쓰지 않는다");
assert.doesNotMatch(page, /메타설명:\s*program\.summary/, "메타설명에 원본 summary 를 그대로 넣지 않는다");

// ── 2) 실제 문장으로 확인 ────────────────────────────────────────────────
const seo = lib("seo");
const site = lib("site");
const card = lib("card-summary");

const LEAD =
  "□ LH에서는 마이홈센터(☏1600-1004, 내선번호 2번→3번)를 통해 모집공고의 내용과 관련하여 " +
  "자세한 안내가 이루어질 수 있도록 상담을 실시하고 있습니다.";

const NAME = "[서울지역본부] 26년 4차 신혼·신생아 매입임대Ⅰ 예비입주자 모집공고";
const BASE = { name: NAME, category: "housing", region: "서울", district: "", amount: "", deadline: "2026-12-16" };

/** page.tsx 의 getPost → postDescription → generateMetadata 와 같은 순서로 메타 설명을 만든다 */
function metaDescriptionOf(summary) {
  const cleanSummary = card.stripBoilerplateLead(summary) || undefined;
  const post = { 제목: NAME, 요약: cleanSummary, 메타설명: cleanSummary, 지원대상: "" };
  return (
    seo.programDescription({ ...BASE, summary: post.요약 || post.메타설명 }) ||
    site.metaDescription(post.메타설명 || post.지원대상)
  );
}

// (a) 안내문 + 실제 내용 — 뒤 문장은 살리고 안내문만 뺀다 (lh:…1156 의 실제 요약 모양)
const mixed = `${LEAD} 서울 매입·전세임대 공고이에요. 임대조건은 보증금 300만원이에요.`;
const mixedDesc = metaDescriptionOf(mixed);
assert.doesNotMatch(mixedDesc, /마이홈센터|상담을 실시하고 있/, "메타 설명에 LH 상투 안내문이 남지 않는다");
assert.match(mixedDesc, /서울 매입·전세임대 공고이에요/, "정리 뒤 남은 문장은 그대로 쓴다");

// (b) 안내문 한 문장뿐 — 정리하면 빈 요약이 되므로 메타설명도 비운다
const bareDesc = metaDescriptionOf(LEAD);
assert.doesNotMatch(bareDesc, /마이홈센터|상담을 실시하고 있/, "요약이 안내문뿐이어도 메타 설명에 새지 않는다");
assert.ok(bareDesc.length > 0, "설명 자체는 다른 칸(제목·기간)으로 채운다");

// 픽스처가 예전 버그를 실제로 재현하는지 — 원본 요약을 그대로 넘기면 안내문이 들어온다
const rawDesc = seo.programDescription({ ...BASE, summary: mixed });
assert.match(rawDesc, /마이홈센터/, "정리하지 않은 요약은 안내문을 그대로 메타 설명에 넣는다(회귀 감지용)");

// (c) 상투 문구가 없는 요약은 메타 설명에서 한 글자도 바뀌지 않는다
const plain = "서울 강서구 화곡동 사회주택 1호의 입주자를 모집합니다.";
assert.match(metaDescriptionOf(plain), /서울 강서구 화곡동 사회주택 1호의 입주자를 모집합니다\./, "일반 요약은 그대로");

console.log("detail-meta-description (home): ok");
