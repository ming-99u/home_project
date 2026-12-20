// 2026-12-20 이용자 점검 — 웹 쪽 배선.
//
// · lh:…1154·1186: 보증금 100만원~200만원 조합 + 월 15,000원(전환 예시)을 임대조건으로 쓰지 않는다
//   (카드·JSON-LD·계산기 딥링크가 '월 1만원'을 보여 주지 않게).
// · lh:…1186: 시군구 '외'(대전광역시 외)는 화면에 시군구로 내보내지 않는다.
// · /admin: 공개 수는 목록과 같은 기준(마감 지난 글·대체 글 제외 + 정정공고 합치기),
//   수집 기록은 home_collect_runs, gov-daily 문구 제거, CF 토큰 없으면 패널 숨김.
// · /open: 복지모아(gov #178)와 같은 검색창 + 섹션별 첫 12장 + '더 보기' (487KB → 경량화).
// · /latest: 첫 12장 + '더 보기' (465KB → 경량화).
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");

const R = lib("rental-terms");
const REG = lib("regions");

// ── 1) 전환 예시 조합 (100·200만원 / 15,000원) ──────────────────────────────
assert.equal(
  R.isTransitionExampleRent({ deposit: "100만원 ~ 200만원", monthly: "1만 5,000원" }),
  true,
  "보증금 100~200만원 + 월 15,000원은 매입임대 전환 예시다",
);
assert.equal(R.isTransitionExampleRent({ deposit: "100만원 ~ 200만원", monthly: "15,000원" }), true);
assert.equal(
  R.isTransitionExampleRent({ deposit: "100만원 ~ 200만원", monthly: "1만원" }),
  false,
  "100~200만원 / 월 1만원은 실제 임대조건으로 본다(기존 기준 유지)",
);
assert.equal(R.isTransitionExampleRent({ deposit: "100만원 ~ 200만원", monthly: "15만원" }), false);
assert.equal(R.isTransitionExampleRent({ deposit: "100만원 ~ 200만원" }), false, "월세가 없으면 예시라고 단정하지 않는다");

assert.equal(
  R.isTransitionExampleTerms({ depositMin: 1_000_000, depositMax: 2_000_000, rentMin: 15_000, rentMax: 15_000 }),
  true,
);
assert.equal(
  R.isTransitionExampleTerms({ depositMin: 1_000_000, depositMax: 2_000_000, rentMin: 150_000, rentMax: 150_000 }),
  false,
);
assert.deepEqual(
  R.dropTransitionExampleTerms({ depositMin: 1_000_000, depositMax: 2_000_000, rentMin: 15_000, rentMax: 15_000 }),
  { depositMin: 1_000_000, depositMax: 2_000_000 },
  "예시 조합이면 월세 칸을 비운다",
);
assert.deepEqual(
  R.dropTransitionExampleTerms({ depositMin: 50_000_000, rentMin: 300_000 }),
  { depositMin: 50_000_000, rentMin: 300_000 },
  "실제 임대조건은 그대로 둔다",
);
// 계산기 딥링크: 월세가 비면 calculatorHref 는 빈 문자열 → 보증금 마련 링크(monthly=0)로 간다
assert.equal(R.calculatorHref({ depositMin: 1_000_000 }), "");
assert.equal(
  R.depositPlanHref({ depositMin: 1_000_000 }, "매입·전세임대"),
  "/calculator/deposit?deposit=1000000&monthly=0&cat=%EB%A7%A4%EC%9E%85%C2%B7%EC%A0%84%EC%84%B8%EC%9E%84%EB%8C%80",
  "15,000원을 싣지 않고 monthly=0 으로 계산기 기본 월세(15만원)를 막는다",
);
// 해설 글자 쪽도 같은 규칙
assert.deepEqual(
  R.termsFromGuideRent({ deposit: "100만원 ~ 200만원", monthly: "1만 5,000원 (월)" }, { category: "매입·전세임대" }),
  {},
  "해설의 예시 월세도 임대조건으로 쓰지 않는다",
);

// ── 2) 시군구 '외' 정제 ─────────────────────────────────────────────────────
assert.equal(REG.districtLabel("외"), undefined);
assert.equal(REG.districtLabel(" 대전 "), "대전");
assert.equal(REG.districtLabel(""), undefined);
assert.equal(REG.districtLabel("전국"), undefined);
assert.equal(REG.districtLabel("양산시"), "양산시");

// ── 3) 상세·목록 어댑터가 같은 규칙을 쓴다 ───────────────────────────────────
const db = read("lib/db.ts");
assert.match(db, /dropTransitionExampleTerms\(/, "toProgramRecord 가 전환 예시 월세를 비운다");
assert.match(db, /시군구: districtLabel\(row\.district\)/, "목록 레코드의 시군구 '외' 정제");
const post = read("app/post/[slug]/page.tsx");
assert.match(post, /dropTransitionExampleTerms\(/, "상세 임대조건이 전환 예시 월세를 비운다");
assert.match(post, /시군구: districtLabel\(program\.district\)/, "상세의 시군구 '외' 정제");

// ── 4) /admin — 공개 수 라이브 기준·수집 기록 패널·CF 패널 ─────────────────────
assert.match(db, /from\("home_collect_runs"\)/, "수집 기록은 파이프라인이 쓰는 home_collect_runs 에서 읽는다");
assert.doesNotMatch(db, /from\("home_program_staging"\)|from\("home_sync_state"\)/, "옛 빈 표(staging·sync_state)를 읽지 않는다");
assert.match(db, /getAdminOverview[\s\S]*collapseAmendments\(/, "운영자 공개 수는 정정공고를 합친다");
assert.match(db, /getAdminOverview[\s\S]*isPastEnd\(r\.apply_end, r\.deadline\)/, "운영자 공개 수는 마감 지난 글을 뺀다");
assert.match(db, /getAdminOverview[\s\S]*supersededBy\(r\.extra\)/, "운영자 공개 수는 대체된 옛 공고를 뺀다");
const admin = read("app/admin/page.tsx");
assert.doesNotMatch(admin, /gov-daily/, "옛 수동 리필 안내 문구(gov-daily)를 뺀다");
assert.doesNotMatch(admin, /수집 창고|staging/, "옛 staging 카드를 뺀다");
assert.match(admin, /home_collect_runs/, "최근 수집 기록 카드");
assert.match(admin, /if \(!cf\.ok && cf\.reason === "not_configured"\) return null;/, "CF 토큰 없으면 패널을 숨긴다");
assert.doesNotMatch(admin, /CLOUDFLARE_ANALYTICS_TOKEN 이 없어/, "토큰 없음 경고 배너를 남기지 않는다");

// ── 5) /open — 검색창 + 경량 목록 ────────────────────────────────────────────
const open = read("app/open/page.tsx");
assert.match(open, /<OpenSearch \/>/, "/open 에 검색창");
assert.match(open, /<OpenHub\b/, "/open 목록은 OpenHub(첫 12장 + 더 보기)로 그린다");
const openSearch = read("components/OpenSearch.tsx");
assert.match(openSearch, /action="\/" method="get" role="search"/, "검색은 홈의 ?q= 로 보낸다");
assert.match(openSearch, /name="sort" value="deadline"/, "마감임박순으로 보낸다");
const openHub = read("components/OpenHub.tsx");
assert.match(openHub, /initial = 12/, "/open 첫 화면 카드 수 12");
assert.match(openHub, /더 보기/, "'더 보기' 버튼");
assert.match(openHub, /active=\{active\} onChange=\{selectAudience\}/, "대상 칩은 부모 상태로 목록을 직접 거른다");

// ── 6) /latest — 첫 12장 + '더 보기' ─────────────────────────────────────────
const latest = read("app/latest/page.tsx");
assert.match(latest, /<MoreGrid items=\{closing\} \/>/);
assert.match(latest, /<MoreGrid items=\{fresh\} freshBadge \/>/);
assert.doesNotMatch(latest, /closing\.map\(\(p\)/, "closing 카드를 전부 서버 HTML 에 그리지 않는다");
const moreGrid = read("components/MoreGrid.tsx");
assert.match(moreGrid, /initial = 12/);
assert.match(moreGrid, /더 보기/);

console.log("audit-2026-12-20: ok");
