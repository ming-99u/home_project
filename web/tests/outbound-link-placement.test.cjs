// 상세 페이지의 원문·신청(외부) 링크 위치 — 2026-12-08 사용자 지시 (node tests/outbound-link-placement.test.cjs)
//
// 지키려는 것
//  1) 원문·신청으로 바로 나가는 외부 버튼은 첫 화면(제목 카드·요약 카드·플로팅 바)에 두지 않는다
//     — 본문·해설·서류·후기·관련 공고를 다 읽은 글 맨 끝에만 둔다
//  2) 그래도 링크 자체는 지우지 않는다 — 실제 청약은 LH·SH·GH청약센터에서 해야 하므로 글 맨 끝에는 남긴다
//  3) 상단에서 신청 칸으로 가는 길은 내부 이동(#apply / #apply-cta)만 남긴다
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const post = fs.readFileSync(path.join(ROOT, "app/post/[slug]/page.tsx"), "utf8");

// ── 1) 첫 화면에 외부로 나가는 버튼이 없다 ──────────────────────
assert.doesNotMatch(post, /place: "top"/, "제목 카드(place: top)에 외부 신청 버튼을 두지 않는다");
assert.doesNotMatch(post, /place: "header"/, "제목 카드(place: header)에도 두지 않는다");

// ── 2) 외부 버튼은 글 맨 끝 한 곳에만 있다 ──────────────────────
assert.equal((post.match(/event="official_click"/g) || []).length, 1, "외부 신청 클릭 이벤트는 글 맨 끝 한 곳");
assert.match(post, /place: "body"/, "그 한 곳은 글 맨 끝 신청 카드다");

const trustIdx = post.indexOf("<TrustBox");
const ctaIdx = post.indexOf('<Card id="apply-cta"');
assert.ok(trustIdx > 0, "신뢰 박스가 있다");
assert.ok(ctaIdx > trustIdx, "신청 카드는 신뢰 박스(출처·확인일) 뒤 — 본문의 맨 끝에 둔다");

// ── 3) 상단에서 신청 칸으로 가는 길은 내부 이동만 ───────────────
assert.match(post, /const applyAnchor = bodyB \? "#apply" : "#apply-cta";/, "내부 이동 앵커는 그대로 둔다");
assert.match(post, /label="신청 방법 보기 ↓" variant="ghost" width="100%" href=\{applyAnchor\}/, "오른쪽 카드의 '신청 방법 보기 ↓'는 내부 이동이라 남긴다");

// ── 4) 정리 안 된 글 안내 문구에도 외부 링크를 달지 않는다 ──────
const banner = post.split("공고 원문 그대로 보여 드려요")[1] || "";
assert.ok(banner.length > 0, "안내 배너가 있다");
assert.ok(!banner.slice(0, 600).includes("endContent"), "배너 끝에 '원문 보기' 외부 링크를 달지 않는다");
assert.ok(banner.slice(0, 600).includes("맨 끝"), "원문 주소는 글 맨 끝에 있다고 알려 준다");

console.log("outbound-link-placement (home): ok");
