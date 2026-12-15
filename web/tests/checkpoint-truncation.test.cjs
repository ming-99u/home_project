// 2026-12-15 — 상세 '확인 포인트(자주 막히는 함정)' 문장이 중간에서 `…` 로 잘리던 문제.
//
// 라이브 점검(PR #60 배포 뒤) 39건 중 9건이 글자 수 80자에서 끊겨, 무엇을 조심하라는 말인지
// 읽을 수 없었다 — "…청약의사가 없는 것으로 보고 제…", "…전환 이율은 연 6%입니다. 300만원을 더 내면 월 15…".
// 원인은 화면이 한 줄을 글자 수로 잘라 `…` 를 붙이던 것(lib/detail-blocks.ts line())이었다.
//
// 지키려는 것
//  1) 자르는 자리는 글자 수가 아니라 문장 끝 — 날짜("12. 22.")의 마침표를 문장 끝으로 보지 않는다
//  2) 제목 칸에서 잘린 나머지는 설명 칸으로 넘긴다 (내용을 버리지 않는다)
//  3) 마침표 없이 긴 문장은 절(쉼표) 경계에서 나누되 괄호 안은 건드리지 않는다
//  4) 공고문의 상호전환 **예시** 문장("300만원을 더 내면 월 15,000원이…")은 확인 포인트에서 걷어 낸다
//  5) 짧은 정상 항목은 예전 그대로 (회귀 없음)
const assert = require("node:assert/strict");
const { lib } = require("./_load-ts.cjs");

const fit = lib("text-fit");
const R = lib("rental-terms");
const detail = lib("detail-blocks");
const guideLib = lib("program-guide");

// ── 1) 문장 경계 자르기 ────────────────────────────────────────────────
assert.equal(fit.fitSentences("짧은 한 줄", 80), "짧은 한 줄", "제한보다 짧으면 그대로");
assert.equal(
  fit.fitSentences("서류제출대상자는 경쟁이 있으면 추첨으로 뽑아요. 대상자로 뽑혀도 12. 22.~24. 안에 서류를 내지 않으면 청약의사가 없는 것으로 보고 제외됩니다.", 80),
  "서류제출대상자는 경쟁이 있으면 추첨으로 뽑아요.",
  "80자에서 끊지 않고 첫 문장 끝에서 자른다",
);
// 날짜의 마침표는 문장 끝이 아니다 — "12." 에서 끊으면 고치려던 잘림 그대로다
const dated = "신청은 2026. 12. 14. 10시부터 12. 15. 16시까지 접수하고, 마감 뒤에는 접수할 수 없습니다. 서류는 따로 냅니다.";
assert.equal(
  fit.fitSentences(dated, 40),
  "신청은 2026. 12. 14. 10시부터 12. 15. 16시까지 접수하고, 마감 뒤에는 접수할 수 없습니다.",
  "날짜 마침표를 문장 끝으로 보지 않고, 첫 문장은 조금 넘어도 통째로 보여 준다",
);
assert.ok(!fit.fitSentences(dated, 40).endsWith("…"), "문장 끝에서 끝났으면 … 를 붙이지 않는다");
// 문장 끝이 전혀 없을 때만 낱말 경계 + …
const noEnd = "가".repeat(10) + " " + "나".repeat(10) + " " + "다".repeat(10) + " " + "라".repeat(60);
const cutLong = fit.fitSentences(noEnd, 30);
assert.ok(cutLong.endsWith("…"), "문장 끝을 못 찾으면 … 로 잘렸음을 밝힌다");
assert.ok(cutLong.length <= 30, "제한을 넘지 않는다");

// ── 2) 절 경계로 나누기 — 괄호 안은 건드리지 않는다 ────────────────────
const clause = `${`가`.repeat(30)}, ${`나`.repeat(30)}`;
assert.deepEqual(fit.splitAtClause(clause, 40), [`${`가`.repeat(30)},`, `나`.repeat(30)], "쉼표에서 나눈다");
assert.deepEqual(
  fit.splitAtClause("신청기간 내 24시간 신청 가능 (단, 시작일과 마감일 제외)", 25),
  ["신청기간 내 24시간 신청 가능", "(단, 시작일과 마감일 제외)"],
  "괄호 안 쉼표에서 끊지 않는다",
);
assert.deepEqual(
  fit.splitAtClause("(단, 입주자모집공고일로부터 입주 시까지 무주택세대구성원을 유지해야 하며, 무주택세대구성원을 유지하지 않을 경우 불이익)", 45),
  ["(단, 입주자모집공고일로부터 입주 시까지 무주택세대구성원을 유지해야 하며,", "무주택세대구성원을 유지하지 않을 경우 불이익)"],
  "글 전체가 괄호로 묶였으면 첫 괄호는 세지 않는다",
);

// ── 3) 함정 목록 — 제목 + 설명으로 나눈다 (라이브 잘림 9건 중 7건, 실제 저장값) ──
// 값 출처: pipeline/queue 브랜치 이력의 2차 가공 결과(guide.mistakes) — 라이브 화면의 앞 79자와 일치한다.
const LIVE = [
  "동호지정은 현장에서 하고, 계약금 50만원을 낸 뒤 계약서를 씁니다. 자격검증은 그 뒤에 이뤄지므로 신청 자격을 미리 확인하지 않으면 계약 후 취소될 수 있습니다.", // lh:…1128
  "서류제출대상자는 경쟁이 있으면 추첨으로 뽑아요. 대상자로 뽑혀도 12. 22.~24. 안에 서류를 내지 않으면 청약의사가 없는 것으로 보고 제외됩니다.", // lh:…1145
  "서류제출을 마치면 예비 순번 발표 전까지 같은 유형 다른 매입임대 공고에 낼 수 없어요. 12. 23. 16시가 지나면 신청서 삭제도 안 됩니다.", // lh:…1156
  "서류제출대상자로 뽑히면 2027년 1월 4~5일 안에 서류를 내야 합니다. 방문과 등기우편 중 골라 낼 수 있고, 등기우편은 마감일 소인이 찍힌 것까지 인정합니다.", // lh:…1164
  "소득·자산 완화는 입주할 때만이에요. 완화모집 입주자는 1회차만 재계약되고, 2회차부터 소득·총자산이 넘으면 재계약이 거절되거나 계약이 해지될 수 있습니다.", // lh:…1175
  "서류제출 대상자는 추첨으로 뽑고, 대상자로 뽑힌 뒤 2027년 1월 6일~12일에 서류를 내야 합니다. 기한을 넘기면 예비입주자 선정에서 빠집니다.", // lh:…1191
  "1순위(의료욕구판정 대상자)가 먼저 뽑히고, 남는 자리에 2순위(만 50세 이상)가 들어갑니다. 내 순위를 확인하지 않으면 헛걸음할 수 있습니다.", // sh:314144
];
const fromLive = detail.parsePitfalls(LIVE, LIVE.length);
assert.equal(fromLive.length, LIVE.length, "항목 수는 그대로");
fromLive.forEach((p, i) => {
  assert.ok(!p.title.endsWith("…"), `제목이 … 로 끊기지 않는다 (${i + 1}번: ${p.title})`);
  assert.ok(p.title.length <= 80, `제목 칸은 80자 이내 (${i + 1}번: ${p.title.length}자)`);
  const joined = `${p.title} ${p.detail}`.replace(/\s+/g, " ").trim();
  assert.equal(joined, LIVE[i].replace(/\s+/g, " ").trim(), `자른 내용을 버리지 않는다 (${i + 1}번)`);
});
// "12. 22.~24." 의 마침표에서 끊기지 않는다 (2번 항목)
assert.ok(fromLive[1].detail.startsWith("대상자로 뽑혀도 12. 22.~24."), fromLive[1].detail);

// 마침표 없이 긴 법령 문장도 내용을 버리지 않고 두 칸으로 나눈다
const longLaw =
  "주거전용면적은 주거의 용도로만 쓰이는 면적이며, 주거공용면적은 계단, 복도, 주현관 등 공동주택의 지상층에 있는 공용면적이며, 그 밖의 공용면적은 주거공용면적을 제외한 관리사무소, 경비초소, 지하층 등의 공용면적입니다.";
const [law] = detail.parsePitfalls([longLaw], 5);
assert.ok(law.title.length <= 80 && !law.title.endsWith("…"), law.title);
assert.equal(`${law.title} ${law.detail}`.replace(/\s+/g, " ").trim(), longLaw.replace(/\s+/g, " ").trim());

// ── 4) 상호전환 예시 문장은 걷어 낸다 (lh:…1154·1186 실제 저장값) ──────────
const SAMPLE_1154 =
  "보증금을 10만원 단위로 올려 월세를 낮출 수 있지만 월세의 60%까지만 전환되고, 전환 이율은 연 6%입니다. 300만원을 더 내면 월 15,000원이 줄어듭니다.";
assert.equal(R.isTransitionExampleSentence("300만원을 더 내면 월 15,000원이 줄어듭니다."), true);
assert.equal(
  R.isTransitionExampleSentence("보증금 300만원 이하인 무주택 세대에 공급합니다."),
  false,
  "금액만으로 예시라고 단정하지 않는다",
);
assert.equal(
  R.stripTransitionExampleSentences(SAMPLE_1154),
  "보증금을 10만원 단위로 올려 월세를 낮출 수 있지만 월세의 60%까지만 전환되고, 전환 이율은 연 6%입니다.",
  "예시 문장만 걷어 내고 전환 규칙 설명은 남긴다",
);
const example1154 = detail.parsePitfalls([SAMPLE_1154], 5);
assert.equal(example1154.length, 1);
assert.equal(example1154[0].title, "보증금을 10만원 단위로 올려 월세를 낮출 수 있지만 월세의 60%까지만 전환되고, 전환 이율은 연 6%입니다.");
assert.ok(!example1154[0].title.includes("15,000"), "확인 포인트에 예시 금액이 남지 않는다");
// 예시 문장뿐인 항목은 통째로 숨긴다 (빈 카드보다 없는 편이 낫다)
assert.deepEqual(detail.parsePitfalls(["300만원을 더 내면 월 15,000원이 줄어듭니다."], 5), []);

// ── 5) 회귀 없음 — 짧은 항목·DB 함정(제목/설명)은 그대로 ─────────────────
const plainItems = detail.parsePitfalls(
  [
    { title: "중복 신청은 전부 무효", detail: "1인 1주택만 신청할 수 있습니다." },
    "무주택 요건",
  ],
  5,
);
assert.deepEqual(plainItems, [
  { title: "중복 신청은 전부 무효", detail: "1인 1주택만 신청할 수 있습니다." },
  { title: "무주택 요건", detail: "" },
]);
// 상세의 guide.mistakes 경로(lib/program-guide.ts)도 같은 규칙
const parsed = guideLib.parseGuide({ mistakes: [SAMPLE_1154, "무주택 요건"] });
assert.deepEqual(parsed.mistakes, [
  "보증금을 10만원 단위로 올려 월세를 낮출 수 있지만 월세의 60%까지만 전환되고, 전환 이율은 연 6%입니다.",
  "무주택 요건",
]);
// 화면 컴포넌트가 여전히 제목·설명을 함께 그린다
const block = require("node:fs").readFileSync(require("node:path").join(__dirname, "../components/PitfallsBlock.tsx"), "utf8");
assert.match(block, /p\.detail/, "함정 블록이 설명 칸을 그린다");

console.log("checkpoint-truncation: ok");
