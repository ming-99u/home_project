// 2026-12-19 — 필터·검색 주소(`?cat=`·`?q=`)는 같은 목록 HTML 을 200 으로 돌려준다(브라우저가 거른다).
// 그대로 두면 같은 내용이 여러 주소로 색인되고, JS 를 돌리지 않는 AI 에이전트는 **전체 목록**을
// "걸러 낸 결과"로 읽는다. 응답 머리에 `X-Robots-Tag: noindex, follow` 를 붙인다 — 색인에서만 빼고
// 링크는 따라가게 둔다. 복지모아(gov `edge-cache-rules.mjs`)가 2026-12-18 에 쓴 기준과 같다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { loadFile } = require("./_load-ts.cjs");
const ROOT = path.join(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

const { noindexTag } = loadFile(path.join(ROOT, "lib", "filter-robots.ts"));
const at = (p) => new URL(`https://home.mmooaa.com${p}`);

// ── 1) 필터·검색 주소는 색인에서 뺀다 ──────────────────────────────
assert.equal(noindexTag(at("/open")), null, "조건 없는 목록은 그대로 색인한다");
assert.equal(noindexTag(at("/")), null);
assert.equal(noindexTag(at("/open?q=%EC%8B%A0%ED%98%BC")), "noindex, follow");
assert.equal(noindexTag(at("/?cat=%ED%96%89%EB%B3%B5%EC%A3%BC%ED%83%9D")), "noindex, follow");
assert.equal(noindexTag(at("/latest?utm_source=x")), "noindex, follow");
assert.equal(noindexTag(at("/open?region=%EC%84%9C%EC%9A%B8")), "noindex, follow");
assert.equal(
  noindexTag(at("/region/%EC%84%9C%EC%9A%B8?cat=%EA%B5%AD%EB%AF%BC%EC%9E%84%EB%8C%80")),
  "noindex, follow",
  "지역 목록의 분야 탭도 같은 목록이다",
);
assert.equal(
  noindexTag(at("/category/%ED%96%89%EB%B3%B5%EC%A3%BC%ED%83%9D?audience=youth")),
  "noindex, follow",
);

// ── 2) 성격이 다른 화면은 건드리지 않는다 ─────────────────────────────
assert.equal(noindexTag(at("/post/lh-2015122300021216")), null);
assert.equal(noindexTag(at("/post/lh-2015122300021216?utm_source=x")), null, "상세는 쿼리와 무관하게 자기 canonical 을 쓴다");
assert.equal(
  noindexTag(at("/calculator/deposit?deposit=200000000&monthly=150000")),
  null,
  "계산기 조건은 답이 달라지는 진짜 화면이다 (엣지가 요약 문단을 채운다)",
);
assert.equal(noindexTag(at("/open?_rsc=abc123")), null, "RSC 프리페치 파라미터는 조건이 아니다");

// ── 3) worker 가 머리에 붙이는가 ──────────────────────────────────
const worker = read("worker.ts");
assert.match(worker, /import \{ noindexTag \} from "\.\/lib\/filter-robots"/, "엣지 worker 가 규칙을 쓴다");
assert.match(worker, /x-robots-tag/i, "응답 머리에 X-Robots-Tag 를 붙인다");
// 캐시에 넣는 사본에 붙이면 조건 없는 다음 요청도 noindex 가 된다 — 캐시 저장 뒤에 붙여야 한다
const putAt = worker.indexOf("cache.put(key, stored.clone())");
const tagAt = worker.lastIndexOf("withRobots(withHeader(await withCalcSummary(request, stored)");
assert.ok(putAt > 0 && tagAt > putAt, "캐시에 넣을 사본(stored)에는 noindex 를 붙이지 않는다");

console.log("robot-filter-1219: ok");
