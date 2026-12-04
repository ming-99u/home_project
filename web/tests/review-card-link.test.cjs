// 후기 카드 전체 클릭 — 카드를 눌러도 그 글로 가게 (2026-12-04)
// (node tests/review-card-link.test.cjs)
//
// 지키려는 것
//  1) 카드 목록·상세 후기 칸 모두 카드 전체를 덮는 링크(stretched link)를 쓴다 — 제목·"전체 보기" 글자만
//     링크이던 모양으로 되돌아가지 않게. 안쪽 버튼(수정·삭제)은 z-20 으로 위에 있어 눌린다
//  2) 지원사업 상세의 후기·사례 카드도 그 글로 간다
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");

const card = read("components/CommunityPostCard.tsx");
assert.match(card, /absolute inset-0 z-10/, "카드 전체를 덮는 링크가 있어야 한다");
assert.match(card, /relative z-20[^"]*"[\s\S]{0,300}(수정|삭제)/, "수정·삭제 버튼은 덮은 링크 위(z-20)에 둔다");
assert.equal(/<Heading[\s\S]{0,200}<Link/.test(card), false, "제목 안에 링크를 넣지 않는다(카드 링크와 겹친다)");
assert.match(card, /href\?: string/, "상세 주소를 받으면 카드 전체가 링크가 된다");

const programReviews = read("components/CommunityProgramReviews.tsx");
assert.match(
  programReviews,
  /<CommunityPostCard[\s\S]{0,200}href=\{`\/community\/\$\{post\.id\}`\}/,
  "지원사업 상세의 후기 카드도 그 글로 가야 한다",
);

console.log("review-card-link: ok");
