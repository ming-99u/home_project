// 계산기·체크기의 "주소로 정해지는 초기값" 배선을 지킨다.
//
// 2026-12-03 PR #12 로 계산기 화면을 정적으로 만들면서 `searchParams` 를 서버에서 읽지 않고
// 브라우저가 주소를 읽게 바꿨다(app/useUrlParams.ts). 그런데 이 훅은 **마운트 뒤에** 주소를
// 읽는다(서버 HTML 과 첫 하이드레이션이 같아야 해서 빈 값에서 시작한다). 화면의 입력 상태는
// `useState(initial.…)` 로 처음 한 번만 정해지므로, `key` 없이 그대로 넘기면 initial 이 늘 빈 채로
// 남아 `?deposit=…` 같은 주소 값이 입력칸에 들어가지 않는다 — 화면은 멀쩡하고 값만 조용히 무시된다.
// (실제로 PR #12 직후 `/calculator/deposit?deposit=123456789` 가 기본값으로 떴다.)
//
// 비즈모아 QueryPrefill 과 같은 방식으로 `key={qs}` 를 넘겨 주소가 바뀌면 다시 마운트한다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const web = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');

// 1) 계산기 폴더의 *WithParams 화면은 전부 key 를 넘긴다
const calcRoot = path.join(web, 'app/calculator');
const wrappers = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('WithParams.tsx')) wrappers.push(full);
  }
})(calcRoot);

assert.ok(wrappers.length >= 2, `계산기 *WithParams 화면을 찾지 못했다 (${wrappers.length})`);

for (const file of wrappers) {
  const rel = path.relative(web, file).split(path.sep).join('/');
  const src = read(rel);
  // 주소에서 초기값을 만든다 — 파서를 거치지 않고 값을 그대로 넘기면 검사 규칙이 빠진다
  assert.match(src, /parse[A-Za-z]*Params\(queryRecord\(params\)\)/, `${rel}: 주소 → 초기값은 parse…Params 로 검사해야 한다`);
  const target = (src.match(/return <([A-Z]\w*) /) || [])[1];
  assert.ok(target, `${rel}: 화면 컴포넌트를 찾지 못했다`);
  assert.match(
    src,
    new RegExp(`return <${target} key=\\{qs\\} `),
    `${rel}: <${target}> 에 key={qs} 가 없으면 마운트 뒤에 읽은 주소 값이 입력칸에 들어가지 않는다`,
  );
}

// 2) 값이 들어가는 쪽도 확인 — 초기값을 화면 상태의 처음 값으로 쓴다
const deposit = read('app/calculator/deposit/DepositClient.tsx');
assert.match(deposit, /useState\(initial\.deposit \?\?/, '보증금 입력칸은 initial.deposit 으로 시작해야 한다');
assert.match(deposit, /useState\(initial\.rate \?\?/, '전환이율 입력칸은 initial.rate 으로 시작해야 한다');
const eligibility = read('app/calculator/eligibility/EligibilityClient.tsx');
assert.match(eligibility, /useState\(initial\./, '자격 체크기 입력칸은 initial.* 으로 시작해야 한다');

// 3) 주소 해석 규칙은 그대로 — 모르는 값·모양이 다른 값은 버린다(lib/calc-params.ts)
const parse = read('lib/calc-params.ts');
assert.match(parse, /number > MAX_WON/, '금액 상한 검사가 남아 있어야 한다');
assert.match(parse, /CATEGORIES as readonly string\[\]\)\.includes\(raw\)/, '유형은 DB category 낱말만 받아야 한다');

console.log('calc-prefill-wiring: ok');
