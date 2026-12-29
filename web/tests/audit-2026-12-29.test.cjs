// 2026-12-29 점검 — 공공임대모아 웹.
//
// ① GA4: Analytics.tsx 의 config(send_page_view:false) 가 `if (!w.gtag)` 가드 안에만 있어,
//    gtag.js 가 먼저 window.gtag 를 만들면 config 가 안 나가고 자동 page_view 가 page_type 없이(not set) 잡혔다.
//    가드 밖에서 한 번만 부르는지 확인한다.
// ② 주택형별 표: 단지가 둘인 공고(lh:…1242 산본매화1·산본가야2)의 `complex` 를 parseGuide 가 살리고
//    UnitTable 이 '단지' 칸으로 보여 주는지 확인한다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const ROOT = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");

// ── ① Analytics ─────────────────────────────────────────────
const analytics = read("components/Analytics.tsx");
const guardStart = analytics.indexOf("if (!w.gtag) {");
const configBlock = analytics.indexOf("if (configuredGaId !== gaId)");
assert.ok(guardStart >= 0, "gtag 초기화 가드가 있다");
assert.ok(configBlock > guardStart, "config 호출은 gtag 가드 뒤(밖)에 있다");
assert.ok(!/w\.gtag\("config"/.test(analytics.slice(guardStart, configBlock)), "config 는 if (!w.gtag) 안에 없다");
assert.equal((analytics.match(/w\.gtag\("config"/g) || []).length, 1, "config(send_page_view:false) 는 한 번만 호출");
assert.match(analytics.slice(configBlock), /w\.gtag\("config", gaId, \{ send_page_view: false \}\)/, "자동 page_view 를 끈다");
assert.match(analytics, /if \(configuredGaId !== gaId\)/, "config 는 gaId 마다 한 번만");

// ── ② ProgramGuide units.complex ────────────────────────────
const { parseGuide } = lib("program-guide");
const guide = parseGuide({
  units: [
    { area: "26㎡", group: "가군", deposit: "2,801,000원", monthly: "55,750원", complex: "산본매화1", households: 745 },
    { area: "26㎡", group: "가군", deposit: "2,808,000원", monthly: "55,850원", complex: "산본가야2", households: 540 },
    { area: "31㎡", group: "나군", deposit: "3,328,000원", monthly: "66,210원" },
  ],
});
assert.ok(guide && guide.units, "units 가 살아 있다");
assert.equal(guide.units.length, 3);
assert.equal(guide.units[0].complex, "산본매화1");
assert.equal(guide.units[1].complex, "산본가야2");
assert.equal(guide.units[0].households, 745);
assert.equal(guide.units[2].complex, undefined, "단지명이 없는 행은 complex 를 넣지 않는다");

const unitTable = read("components/UnitTable.tsx");
assert.match(unitTable, /const hasComplex = units\.some\(\(row\) => row\.complex\)/, "단지명이 있는 표만 '단지' 칸을 그린다");
assert.match(unitTable, /\{hasComplex \? <th scope="col">단지<\/th> : null\}/);
assert.match(unitTable, /row\.complex/, "행에 단지명을 보여 준다");
assert.match(unitTable, /row\.complex \?\? ""/, "단지가 다른 같은 면적 행의 key 가 겹치지 않는다");

console.log("audit-2026-12-29 checks passed");
