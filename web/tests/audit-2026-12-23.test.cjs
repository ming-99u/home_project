// 2026-12-23 점검 — 계산기 딥링크 React #418(하이드레이션 불일치) · 전환이율 문장.
//
// 1) 계산기 두 화면의 `#calc-url-summary` 는 Worker(web/worker.ts)가 주소 조건의 계산 요약 <p> 를 주입하는 자리다.
//    빈 <div /> 로 두면 React 가 그 문단을 모르고 하이드레이션을 건너뛰며 오류 #418 을 내고 요약을 지운다.
//    dangerouslySetInnerHTML={{ __html: "" }} 로 '자식 없는 잎'을 선언해 안쪽을 건너뛰게 하고
//    suppressHydrationWarning 으로 innerHTML 차이 경고를 끈다(lh:2015122300021143 딥링크에서 재현).
// 2) lh:…1186 — "전환이율은 연 6%" 처럼 조사가 붙은 이율 문장을 conversionRate 가 읽는다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { lib } = require("./_load-ts.cjs");

const web = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(web, rel), "utf8");

const depositPage = read("app/calculator/deposit/page.tsx");
const eligibilityPage = read("app/calculator/eligibility/page.tsx");
for (const [name, page] of [
  ["보증금 계산기", depositPage],
  ["자격 체크기", eligibilityPage],
]) {
  const tag = page.slice(page.indexOf('id="calc-url-summary"') - 200, page.indexOf('id="calc-url-summary"') + 250);
  assert.match(tag, /suppressHydrationWarning/, `${name}: 주입 요약의 innerHTML 차이 경고를 끈다`);
  assert.match(
    tag,
    /dangerouslySetInnerHTML=\{\{\s*__html:\s*""\s*\}\}/,
    `${name}: 자식 없는 잎이어야 하이드레이션이 주입 요약을 건너뛴다`,
  );
}

const R = lib("rental-terms");
assert.equal(R.conversionRate({ conversion: "전환이율은 연 6%입니다" }), 6);
assert.equal(
  R.conversionRate({ conversion: "전환한도는 기본 월임대료의 최대 60%, 전환이율은 연 6%입니다" }),
  6,
);

console.log("audit-2026-12-23 checks passed");
