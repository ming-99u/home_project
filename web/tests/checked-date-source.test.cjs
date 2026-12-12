// 계산기 '최근 공고 확인일' 의 출처를 지킨다 — collected_at 이 아니라 refined_at.
//
// 2026-12-06: 06:30 KST 수집분이 전날로 보이던 시각(UTC) 문제를 kstDate 로 고쳤는데(PR #32),
// 그날 화면은 여전히 12-05 였다. collected_at 은 글이 실제로 바뀔 때만(새 글 · content_hash 변화)
// 갱신돼서, 제목·기간·요약이 그대로면 32건을 다시 훑어도 최댓값이 며칠 전에 멈춰 있다
// (pipeline/sql/006_home_amendments.sql 의 'unchanged' 경로는 collected_at 을 건드리지 않는다).
// 수집이 돌았다는 사실은 2차 가공이 수집마다 now() 로 찍는 refined_at 이 안다.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const web = path.join(__dirname, "..");
const db = fs.readFileSync(path.join(web, "lib/db.ts"), "utf8");

// 1) 최근 확인일은 refined_at 을 먼저 본다
assert.match(db, /export async function latestProgramCheckedAt/);
const fn = db.slice(db.indexOf("export async function latestProgramCheckedAt"));
const body = fn.slice(0, fn.indexOf("\n}"));

assert.match(body, /\.select\("refined_at"\)/, "latestProgramCheckedAt 은 refined_at 을 읽어야 한다");
assert.match(body, /\.order\("refined_at", \{ ascending: false \}\)/, "refined_at 최댓값으로 정렬해야 한다");
// 2) refined_at 이 비어 있는 옛 행만 있으면 collected_at 으로 되돌아간다
assert.match(body, /\.select\("collected_at"\)/, "refined_at 이 없을 때 collected_at 으로 되돌아가야 한다");
// 3) UTC → 한국 날짜는 kstDate 하나로
assert.match(body, /kstDate\(/, "시각은 kstDate 로 한국 날짜로 바꿔야 한다");

// 4) 화면은 이 값을 그대로 받아 안내문에 적는다 (2026-12-12: 제목·안내문은 서버 페이지로 옮겼다 —
//    옮긴 이유는 계산기 주소 조건의 요약 문단이 제목 아래·계산기 위에 오게 하기 위해서다)
const deposit = fs.readFileSync(path.join(web, "app/calculator/deposit/page.tsx"), "utf8");
assert.match(deposit, /latestProgramCheckedAt\(\)/, "보증금 계산기가 최근 확인일을 읽어야 한다");
const intro = [
  deposit,
  fs.readFileSync(path.join(web, "app/calculator/deposit/DepositClient.tsx"), "utf8"),
  fs.readFileSync(path.join(web, "app/calculator/deposit/DepositWithParams.tsx"), "utf8"),
].join("\n");
assert.match(intro, /최근 공고 확인일 \$\{checkedAt\}/, "안내문에 '최근 공고 확인일'을 적어야 한다");
