// scripts/community-ids.mjs + lib/community-static-ids.json — 배포 때 구울 게시판 글 목록
// node tests/community-static-ids.test.cjs
//
// 2026-12-04: /community/[id] 는 배포 때 구운 글만 서버 HTML 로 내보내고, 그 밖의 id 는 DB 를 읽지 않는
// 껍데기(CommunityPostShell)로 보낸다. 구울 목록과 화면이 보는 목록이 갈라지면 "구웠는데 껍데기가 나가거나
// 안 구웠는데 서버 렌더가 도는" 조용한 버그가 되므로, 목록을 만드는 규칙을 여기서 고정한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.join(__dirname, "..");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID = "7b657075-72e3-4b1f-a915-61ba5f7c2ade";

(async () => {
  const mod = await import(pathToFileURL(path.join(ROOT, "scripts", "community-ids.mjs")).href);

  // 화면과 같은 표를 본다 — 접두사가 있는 사이트는 이 값만 바꾼다
  assert.equal(mod.TABLE, "home_community_posts");
  assert.ok(mod.LIMIT >= 100, "구울 글 수 상한이 너무 작으면 대부분의 글이 껍데기로 열린다");

  // uuid 모양만, 소문자로, 중복 없이
  assert.deepEqual(
    mod.idsFromRows([{ id: ID }, { id: ID.toUpperCase() }, { id: ID }, { id: "not-a-uuid" }, { id: null }, {}, "x"]),
    [ID],
    "uuid 가 아닌 값·중복은 버린다",
  );
  assert.deepEqual(mod.idsFromRows(null), []);
  assert.deepEqual(mod.idsFromRows([]), []);

  // 저장소에 들어 있는 목록은 항상 읽을 수 있어야 한다(빌드가 이 파일을 그대로 번들한다)
  const baked = JSON.parse(fs.readFileSync(path.join(ROOT, "lib", "community-static-ids.json"), "utf8"));
  assert.ok(Array.isArray(baked), "목록은 배열이어야 한다");
  for (const id of baked) assert.match(id, UUID, `목록에 uuid 가 아닌 값이 있다: ${id}`);

  // 화면은 이 목록으로 '구운 글 / 껍데기' 를 가른다 — 목록 파일과 껍데기 컴포넌트를 함께 보고 있어야 한다
  const page = fs.readFileSync(path.join(ROOT, "app", "community", "[id]", "page.tsx"), "utf8");
  assert.ok(page.includes("community-static-ids.json"), "상세 화면이 구운 글 목록을 읽지 않는다");
  assert.ok(page.includes("generateStaticParams"), "배포 때 글 HTML 을 미리 그리지 않는다");
  assert.ok(page.includes("CommunityPostShell"), "목록에 없는 id 를 껍데기로 보내지 않는다");
  assert.ok(!page.includes("dynamicParams = false"), "dynamicParams=false 면 새 글이 404 가 된다");

  console.log("community-static-ids: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
