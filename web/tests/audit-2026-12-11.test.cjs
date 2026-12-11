// 2026-12-11 4개 사이트 통합 점검 — 공공임대모아 항목의 회귀 테스트.
//
// 1) 정보 확인일: 상세 조회 칸에 refined_at 이 빠져 있어 화면이 collected_at 만 보았다.
//    내용이 그대로라 upsert 의 'unchanged' 로 빠진 글은 오늘 다시 훑어도 전날 날짜가 찍혔다
//    (lh:…1191·…0974 가 2026-12-10). 다운로드 안내도 collected_at 앞 10자(UTC)를 그대로 썼다.
// 2) `/search` 404 → 301 `/?q=` (복지모아와 같은 주소 규칙).
// 3) 상세 후기 칸: 웹 후기·현장 팁이 함께 실린 글에서 "아직 회원이 남긴 후기가 없어요"가
//    같이 떠 모순이었다 — 엮은 글이 있으면 "회원 후기는 아직 없어요"로 구분한다.
// 4) JSON-LD Offer 에 접수 시작(validFrom)·끝(validThrough)을 적는다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");

// 1) 상세 칸에 refined_at 이 있어야 '정보 확인일'이 멈추지 않는다
const db = read("lib/db.ts");
const detailColumns = db.slice(db.indexOf("const PROGRAM_DETAIL_COLUMNS"), db.indexOf("export async function findProgramBySlug"));
assert.match(detailColumns, /refined_at/, "상세 조회 칸에 refined_at 이 있어야 확인일이 오늘로 나온다");

const post = read("app/post/[slug]/page.tsx");
assert.match(post, /laterIso\(program\.refined_at, program\.collected_at\)/, "확인일은 refined_at·collected_at 중 늦은 쪽");
assert.match(post, /kstDate\(latestCheckedAt\)/, "UTC 시각은 kstDate 로 한국 날짜로 바꾼다");

const download = read("app/post/[slug]/download/page.tsx");
assert.match(download, /kstDate\(program\.refined_at \?\? program\.collected_at/, "다운로드 안내 확인일도 refined_at + kstDate");
assert.doesNotMatch(download, /collected_at \?\? program\.source_updated_at \?\? ""\)\.slice\(0, 10\)/, "UTC 앞 10자를 그대로 쓰지 않는다");

// 2) /search → 301 /?q=
const search = read("app/search/route.ts");
assert.match(search, /NextResponse\.redirect\(target, 301\)/, "/search 는 301 로 넘긴다");
assert.match(search, /\?q=\$\{encodeURIComponent\(q\)\}/, "검색어(q)를 들고 홈으로 간다");

// 3) 후기·팁 빈 상태 모순
const communityReviews = read("components/CommunityProgramReviews.tsx");
assert.match(communityReviews, /otherReviews\?: number/, "엮은 후기 수를 받아 문구를 가른다");
assert.match(communityReviews, /otherReviews > 0 \? "회원 후기는 아직 없어요"/, "엮은 글이 있으면 '회원 후기는 아직 없어요'");
assert.match(post, /otherReviews=\{fieldTips\.length \+ \(post\.해설\?\.reviews\?\.length \?\? 0\)\}/, "상세가 실제 후기 수를 넘긴다");

const board = read("components/CommunityBoard.tsx");
assert.match(board, /hasOtherPosts\?: boolean/, "게시판도 위에 읽을 거리가 있는지 받는다");
assert.match(board, /hasOtherPosts\s*\? "회원 글은 아직 없어요"/, "엮은 팁이 있으면 '회원 글은 아직 없어요'");
const communityPage = read("app/community/page.tsx");
assert.match(communityPage, /hasOtherPosts=\{fieldTips\.length > 0\}/, "게시판 페이지가 현장 후기 유무를 넘긴다");

// 4) JSON-LD 접수 시작·끝
assert.match(post, /validFrom: post\.신청시작일\.slice\(0, 10\)/, "Offer.validFrom (접수 시작)");
assert.match(post, /validThrough: post\.신청마감일\.slice\(0, 10\)/, "Offer.validThrough (접수 끝)");
assert.match(post, /validThrough: end/, "GovernmentService.validThrough 는 그대로");

console.log("audit-2026-12-11 (home): ok");
