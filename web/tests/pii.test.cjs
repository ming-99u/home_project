// 개인정보 암·복호화 — 여기가 깨지면 회원 데이터를 못 읽거나, 남의 암호문이 내 행에서 풀린다.
// 통과해야 할 것보다 막아야 할 것을 더 본다.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

// 32바이트 base64 — 테스트 전용
process.env.PII_ENC_KEY = Buffer.alloc(32, 7).toString('base64');
process.env.PII_INDEX_KEY = Buffer.alloc(32, 9).toString('base64');

function load(rel) {
  const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText;
  const mod = { exports: {} };
  new Function('exports', 'require', 'module', code)(mod.exports, require, mod);
  return mod.exports;
}

const {
  aad, isEncrypted, encryptField, decryptField,
  encryptNumber, decryptNumber, encryptJson, decryptJson,
  normalizeEmail, blindIndex, blindIndexEquals,
} = load('../lib/pii.ts');

const A = aad('members', 'phone', 'member-aaa');
const B = aad('members', 'phone', 'member-bbb');

// ── 왕복 ──────────────────────────────────────────────────
const enc = encryptField('010-1234-5678', A);
assert.ok(isEncrypted(enc), '암호문은 v1. 로 시작해야 한다');
assert.ok(!enc.includes('1234'), '암호문에 원문 조각이 보이면 안 된다');
assert.equal(decryptField(enc, A), '010-1234-5678', '같은 AAD 로는 풀려야 한다');

// 한글·이모지·긴 값
for (const s of ['홍길동', '제주특별자치도 서귀포시', '🙂', 'x'.repeat(5000)]) {
  assert.equal(decryptField(encryptField(s, A), A), s, `왕복해야 한다: ${s.slice(0, 10)}`);
}

// ── 같은 값이라도 암호문은 매번 달라야 한다 (IV 가 랜덤) ──
assert.notEqual(encryptField('같은값', A), encryptField('같은값', A), '암호문이 같으면 같은 사람인지 드러난다');

// ── AAD 바꿔치기 — 이게 핵심 ────────────────────────────────
assert.throws(() => decryptField(enc, B), /복호화 실패/, 'A 회원 암호문을 B 회원 행에서 풀면 안 된다');
assert.throws(
  () => decryptField(enc, aad('members', 'name', 'member-aaa')),
  /복호화 실패/,
  'phone 암호문을 name 칸에서 풀면 안 된다'
);
assert.throws(
  () => decryptField(enc, aad('user_profiles', 'phone', 'member-aaa')),
  /복호화 실패/,
  '다른 테이블에서 풀면 안 된다'
);

// ── 변조 — 조용히 쓰레기를 돌려주면 안 된다 ──────────────────
const [v, iv, tag, data] = enc.split('.');
const flip = (s) => (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
assert.throws(() => decryptField([v, iv, tag, flip(data)].join('.'), A), /복호화 실패/, '암호문 변조를 잡아야 한다');
assert.throws(() => decryptField([v, iv, flip(tag), data].join('.'), A), /복호화 실패/, 'authTag 변조를 잡아야 한다');
assert.throws(() => decryptField([v, flip(iv), tag, data].join('.'), A), /복호화 실패/, 'IV 변조를 잡아야 한다');
assert.throws(() => decryptField('v1.a.b', A), /형식/, '토막난 형식을 잡아야 한다');

// 다른 열쇠로 만든 암호문
const savedKey = process.env.PII_ENC_KEY;
process.env.PII_ENC_KEY = Buffer.alloc(32, 1).toString('base64');
const otherKeyEnc = encryptField('비밀', A);
process.env.PII_ENC_KEY = savedKey;
assert.throws(() => decryptField(otherKeyEnc, A), /복호화 실패/, '다른 열쇠로 만든 암호문은 막아야 한다');

// ── 전환기 — 평문이 섞여 있어도 돈다 ────────────────────────
assert.equal(decryptField('아직-안-옮긴-평문', A), '아직-안-옮긴-평문', '접두사가 없으면 평문으로 본다');
assert.equal(isEncrypted('아직-안-옮긴-평문'), false);

// ── 빈 값 ─────────────────────────────────────────────────
for (const empty of [null, undefined, '']) {
  assert.equal(encryptField(empty, A), null, '빈 값은 null 로 둔다');
  assert.equal(decryptField(empty, A), null);
}

// ── 숫자·배열 껍데기 ───────────────────────────────────────
assert.equal(decryptNumber(encryptNumber(2500000, A), A), 2500000, '소득이 왕복해야 한다');
assert.equal(decryptNumber(encryptNumber(0, A), A), 0, '0 도 값이다 — null 로 뭉개면 안 된다');
assert.equal(encryptNumber(null, A), null);
assert.equal(decryptNumber(null, A), null);

const conds = ['disabled', 'basicRecipient', 'singleParent'];
assert.deepEqual(decryptJson(encryptJson(conds, A), A, []), conds, '조건 배열이 왕복해야 한다');
assert.deepEqual(decryptJson(null, A, []), [], '없으면 기본값');
assert.deepEqual(decryptJson(encryptJson([], A), A, ['x']), [], '빈 배열과 없음을 구분해야 한다');

// ── 이메일 조회칸 ──────────────────────────────────────────
assert.equal(normalizeEmail('  Foo@Example.COM '), 'foo@example.com', '정규화가 어긋나면 로그인이 깨진다');
assert.equal(blindIndex('foo@example.com'), blindIndex('  FOO@Example.com  '), '정규화 뒤 같은 값이어야 한다');
assert.notEqual(blindIndex('a@example.com'), blindIndex('b@example.com'), '다른 이메일은 달라야 한다');
assert.ok(!blindIndex('foo@example.com').includes('foo'), '조회칸에 원문이 보이면 안 된다');

// 조회칸은 결정적이어야 한다 (암호문과 달리) — 아니면 로그인에 못 쓴다
assert.equal(blindIndex('foo@example.com'), blindIndex('foo@example.com'), '같은 입력은 항상 같은 값');

// 조회칸 열쇠가 다르면 값이 달라야 한다
const savedIdx = process.env.PII_INDEX_KEY;
process.env.PII_INDEX_KEY = Buffer.alloc(32, 3).toString('base64');
const withOtherIdxKey = blindIndex('foo@example.com');
process.env.PII_INDEX_KEY = savedIdx;
assert.notEqual(withOtherIdxKey, blindIndex('foo@example.com'), '조회칸 열쇠가 다르면 값이 달라야 한다');

assert.equal(blindIndexEquals(blindIndex('a@b.com'), blindIndex('a@b.com')), true);
assert.equal(blindIndexEquals(blindIndex('a@b.com'), blindIndex('c@d.com')), false);
assert.equal(blindIndexEquals('짧음', blindIndex('a@b.com')), false, '길이가 달라도 던지지 말고 false');

// ── 열쇠가 없으면 조용히 넘어가면 안 된다 ────────────────────
delete process.env.PII_ENC_KEY;
assert.throws(() => encryptField('x', A), /PII_ENC_KEY/, '열쇠가 없으면 터져야 한다 — 평문 저장은 최악이다');
process.env.PII_ENC_KEY = 'dG9vLXNob3J0'; // 32바이트가 아님
assert.throws(() => encryptField('x', A), /32바이트/, '열쇠 길이가 틀리면 터져야 한다');
process.env.PII_ENC_KEY = savedKey;

console.log('PII encryption checks passed');
