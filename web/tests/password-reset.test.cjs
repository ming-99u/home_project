// 비밀번호 재설정 토큰 — 테이블 없이 서명만으로 1회용·만료를 만든다.
// 여기가 깨지면 남의 계정 비밀번호를 바꿀 수 있게 되므로, 통과해야 할 것보다 막아야 할 것을 더 본다.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

process.env.AUTH_SECRET = 'test-secret-주의-실제-키-아님';

const code = ts.transpileModule(
  fs.readFileSync(path.join(__dirname, '../lib/password-reset.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } }
).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', code)(mod.exports, require, mod);
const {
  createResetToken, parseResetToken, verifyResetToken, passwordProblem, RESET_TTL_MS,
} = mod.exports;

const ID = 'c0ffee00-1111-2222-3333-444444444444';
const HASH = '$2a$12$abcdefghijklmnopqrstuv0123456789ABCDEFGHIJKLMNOPQRSTU';
const NOW = 1_800_000_000_000;

// ── 정상 경로 ──────────────────────────────────────────────
const token = createResetToken(ID, HASH, NOW);
assert.equal(parseResetToken(token).memberId, ID, '토큰에서 회원 id 를 꺼낼 수 있어야 한다');
assert.ok(verifyResetToken(token, HASH, NOW), '방금 만든 토큰은 통과해야 한다');
assert.ok(verifyResetToken(token, HASH, NOW + RESET_TTL_MS - 1000), '만료 전이면 통과해야 한다');

// ── 1회용 — 비밀번호를 바꾸면(해시가 바뀌면) 같은 링크가 죽는다 ──
const NEW_HASH = '$2a$12$ZZZZZZZZZZZZZZZZZZZZZZ9876543210zyxwvutsrqponmlkjihg';
assert.equal(verifyResetToken(token, NEW_HASH, NOW), false, '해시가 바뀌면 이전 링크는 무효여야 한다');

// 소셜 전용 계정(해시 NULL)도 토큰을 만들 수 있고, 한 번 정하고 나면 그 토큰은 죽는다
const socialToken = createResetToken(ID, null, NOW);
assert.ok(verifyResetToken(socialToken, null, NOW), '해시가 없는 계정도 토큰이 통과해야 한다');
assert.equal(verifyResetToken(socialToken, HASH, NOW), false, '비밀번호를 만든 뒤에는 무효여야 한다');
// 해시가 없는 계정의 토큰으로 해시가 있는 계정을 건드릴 수 없다
assert.equal(verifyResetToken(token, null, NOW), false, 'NULL 해시로는 통과하면 안 된다');

// ── 만료 ──────────────────────────────────────────────────
assert.equal(verifyResetToken(token, HASH, NOW + RESET_TTL_MS), false, '만료 시각에는 막아야 한다');
assert.equal(verifyResetToken(token, HASH, NOW + RESET_TTL_MS + 1), false, '만료 뒤에는 막아야 한다');

// ── 위조 ──────────────────────────────────────────────────
const [tid, texp, tsig] = token.split('.');

// 만료 시각만 늘려 붙이기 — 서명이 같이 바뀌지 않으므로 막혀야 한다
assert.equal(
  verifyResetToken(`${tid}.${Number(texp) + 10 * 60 * 1000}.${tsig}`, HASH, NOW),
  false,
  '만료 시각을 늘린 토큰은 막아야 한다'
);

// 남의 회원 id 로 바꿔치기
const OTHER = 'deadbeef-9999-8888-7777-666666666666';
assert.equal(verifyResetToken(`${OTHER}.${texp}.${tsig}`, HASH, NOW), false, '회원 id 를 바꾼 토큰은 막아야 한다');

// 서명 한 글자만 바꾸기
const flipped = tsig[0] === 'A' ? 'B' : 'A';
assert.equal(verifyResetToken(`${tid}.${texp}.${flipped}${tsig.slice(1)}`, HASH, NOW), false, '서명이 다르면 막아야 한다');

// 서명을 비우거나 길이를 바꾸기 (timingSafeEqual 이 길이가 다르면 던진다 — 먼저 걸러야 한다)
assert.equal(verifyResetToken(`${tid}.${texp}.`, HASH, NOW), false, '빈 서명은 막아야 한다');
assert.equal(verifyResetToken(`${tid}.${texp}.${tsig}XX`, HASH, NOW), false, '서명이 길어도 던지지 말고 막아야 한다');

// 다른 비밀로 서명한 토큰 — 키가 새어야만 만들 수 있다
process.env.AUTH_SECRET = '다른-비밀';
const forged = createResetToken(ID, HASH, NOW);
process.env.AUTH_SECRET = 'test-secret-주의-실제-키-아님';
assert.equal(verifyResetToken(forged, HASH, NOW), false, '다른 키로 서명한 토큰은 막아야 한다');

// ── 형식이 아닌 입력 ───────────────────────────────────────
for (const bad of [null, undefined, '', 'abc', 'a.b', 'a.b.c.d', 42, {}, [], `${ID}.NaN.${tsig}`, `${ID}.1e999.${tsig}`]) {
  assert.equal(parseResetToken(bad), null, `파싱을 막아야 한다: ${JSON.stringify(bad)}`);
  assert.equal(verifyResetToken(bad, HASH, NOW), false, `검증을 막아야 한다: ${JSON.stringify(bad)}`);
}

// ── 비밀번호 규칙 (가입과 같은 8자 기준) ─────────────────────
assert.equal(passwordProblem('12345678'), null, '8자는 통과해야 한다');
assert.ok(passwordProblem('1234567'), '7자는 막아야 한다');
assert.ok(passwordProblem(''), '빈 비밀번호는 막아야 한다');
assert.ok(passwordProblem(undefined), '값이 없으면 막아야 한다');
assert.ok(passwordProblem(12345678), '문자열이 아니면 막아야 한다');

console.log('Password reset token checks passed');
