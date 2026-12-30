// 2026-12-30 점검 — 공공임대모아 웹.
//
// ① llms.txt: 목록·API·사이트맵·canonical 은 정정공고를 한 장으로 합치는데 llms.txt 만 옛 주소를 함께 실었다
//    (sh-315688 96행 → 대표 sh-315784 90행). listProgramsForLlms 가 같은 규칙(collapseAmendments)으로
//    대표만 남기는지, 대표 줄이 묶음의 첫 자리에 오는지 확인한다.
// ② /open 대상 칩: 칩 필터가 주소(?audience=)에도 반영되는지 — 전에는 클라이언트 상태만이라
//    공유·인용 주소가 전체 목록으로 열렸다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── ① llms.txt 정정공고 합치기 ──────────────────────────────
const db = read("lib/db.ts");
const llmsStart = db.indexOf("export async function listProgramsForLlms");
assert.ok(llmsStart >= 0, "listProgramsForLlms 가 있다");
const llmsBlock = db.slice(llmsStart, llmsStart + 2600);
assert.match(llmsBlock, /collapseAmendments\(/, "llms 목록도 정정공고를 한 장으로 합친다");
assert.match(llmsBlock, /provider_name/, "묶음 키에 공사(provider_name)를 넣는다 — LH·SH·GH 같은 제목을 합치지 않는다");
assert.match(llmsBlock, /공사: row\.provider_name/, "groupRecord 와 같은 칸 이름을 쓴다");
assert.match(llmsBlock, /\.map\(\(item\) => item\.row\)/, "합친 뒤 원래 행을 돌려준다");

const { collapseAmendments } = lib("amendments");
const record = (slug, name, extra = {}) => ({
  id: slug,
  fields: { 사업명: name, 시도: "서울", 단지: "청년안심주택", 공사: "SH", ...extra },
});
// 라이브 두 행 — 이름·단지·지역이 같고 slug 만 다르다(sh:315688 = 옛 행, sh:315784 = 대표)
const collapsed = collapseAmendments([
  record("sh-315784", "2026년 3차 청년안심주택(공공임대) 입주자 모집공고"),
  record("sh-315688", "2026년 3차 청년안심주택(공공임대) 입주자 모집공고"),
]);
assert.equal(collapsed.length, 1, "같은 공고는 한 줄만 남는다");
assert.equal(collapsed[0].id, "sh-315784", "먼저 나온(대표) 행을 남긴다");
// 사이트맵(listSitemapPrograms)도 같은 함수를 쓴다 — 두 화면의 대표가 갈리지 않게
assert.match(db.slice(db.indexOf("export async function listSitemapPrograms"), db.indexOf("export async function listSitemapPrograms") + 900), /groupHeads\(/);

// ── ② /open 대상 칩 ↔ 주소 ─────────────────────────────────
const openHub = read("components/OpenHub.tsx");
assert.match(openHub, /useEffect/, "처음 그릴 때 주소를 읽는다(서버 HTML 은 전체 목록 그대로)");
assert.match(openHub, /new URLSearchParams\(window\.location\.search\)\.get\("audience"\)/, "?audience= 를 읽는다");
assert.match(openHub, /AUDIENCES\.some\(\(audience\) => audience\.id === value\)/, "아는 대상 id 만 받는다");
assert.match(openHub, /url\.searchParams\.set\("audience", next\)/, "칩을 고르면 주소에 싣는다");
assert.match(openHub, /url\.searchParams\.delete\("audience"\)/, "'전체'를 고르면 주소에서 뺀다");
assert.match(openHub, /history\.replaceState/, "히스토리를 쌓지 않고 주소만 바꾼다");
assert.match(openHub, /import \{ AUDIENCES, audiencesOf \} from "@\/lib\/audience"/);
// 서버 페이지(/open)의 metadata·canonical 은 그대로 /open — 주소 파라미터는 화면 상태일 뿐이다
const openPage = read("app/open/page.tsx");
assert.match(openPage, /canonical: `\$\{SITE_URL\}\/open`/, "canonical 은 /open 하나");

console.log("audit-2026-12-30 checks passed");
