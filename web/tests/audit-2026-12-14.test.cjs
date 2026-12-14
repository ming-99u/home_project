// 2026-12-14 이용자 점검 — 에이전트 경로(robots·llms·/api/programs)·사이트맵 lastmod·기업 전용 색인.
//
// 1) robots.txt 가 /api/ 를 통째로 막아 llms.txt 의 "여기서 받아 가라"가 무효였다 →
//    읽기 전용 GET API(/api/programs·/api/post·/api/stats)만 연다.
// 2) llms.txt 예시 주소의 한글 값이 인코딩되지 않아 그대로 호출하면 400 + 0바이트였다 →
//    인코딩한 예시 + "한글 값은 인코딩" 안내.
// 3) /api/programs 레코드에 apply_start·conversion_rate·detail_url 이 없었다 → 칸만 더한다.
// 4) 사이트맵 lastmod 가 재가공(refined_at)을 반영하지 않았다.
// 5) 개인 신청 불가(기업체 기숙사) 공고는 목록·사이트맵·llms 에서 빠지는데 상세만 색인됐다 → noindex.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");

// ── 1) robots — 읽기 전용 API 만 허용, 쓰기·인증 경로는 계속 차단 ───────────
const robots = read("app/robots.ts");
assert.match(robots, /const PUBLIC_API = \["\/api\/programs", "\/api\/post", "\/api\/stats"\]/);
assert.match(robots, /allow: \["\/", \.\.\.PUBLIC_API\]/, "허용 목록을 두 규칙(*) 모두에 싣는다");
assert.match(robots, /const PRIVATE = \["\/api\/", "\/mypage", "\/auth\/", "\/admin\/"\]/, "차단 목록은 그대로");
assert.ok(!/PUBLIC_API[\s\S]{0,80}bookmarks/.test(robots), "쓰기 API(찜)는 열지 않는다");

// ── 2) llms.txt — 예시 주소는 인코딩해서만 ────────────────────────────────
const llms = read("app/llms.txt/route.ts");
assert.match(llms, /const CAT_EXAMPLE = encodeURIComponent\("국민임대"\)/);
assert.match(llms, /cat=\$\{CAT_EXAMPLE\}/, "계산기 예시 주소가 인코딩 값을 쓴다");
assert.ok(!/\?cat=국민임대/.test(llms), "한글을 그대로 실은 예시 주소가 남아 있으면 400 이 된다");
assert.match(llms, /퍼센트 인코딩/, "에이전트에게 인코딩 규칙을 알려 준다");
assert.match(llms, /conversion_rate/, "새 API 칸을 llms 에서 안내한다");

// ── 3) /api/programs — 칸만 더하고 기존 모양은 유지 ────────────────────────
const api = read("app/api/programs/route.ts");
assert.match(api, /apply_start: record\.applyStart/, "접수 시작일");
assert.match(api, /conversion_rate: rate/, "전환 이율(있는 경우)");
assert.match(api, /detail_url: `\$\{SITE_URL\}\/post\/\$\{encodeURIComponent\(slug\)\}`/, "상세 주소");
assert.match(api, /\.\.\.record,/, "기존 레코드(id·fields)는 그대로 둔다");
assert.match(api, /records, total: data\.total/, "응답 모양 유지");

// ── 4) 사이트맵 lastmod — refined_at 우선 + KST 날짜 ──────────────────────
const db = read("lib/db.ts");
assert.match(db, /"slug,name,region,district,complex_name,provider_name,extra,collected_at,source_updated_at,created_at,refined_at,apply_end,deadline"/);
assert.match(db, /lastmod: kstDate\(r\.refined_at \|\| r\.collected_at/, "재가공일을 먼저 본다");

// ── 5) 기업 전용 공고 상세는 색인하지 않는다 ──────────────────────────────
const page = read("app/post/[slug]/page.tsx");
assert.match(page, /isEnterpriseOnlyTitle\(data\.제목\)/, "목록에서 빼는 기준과 같은 기준으로 색인도 끈다");
assert.match(db, /export function isEnterpriseOnlyTitle/);

console.log("audit-2026-12-14 tests passed");
