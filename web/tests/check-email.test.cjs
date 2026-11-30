// 회원가입 이메일 중복확인 — 응답은 '쓸 수 있는지' 하나만 나가야 한다.
// 여기가 헐거우면 가입 전에 아무 이메일이나 넣어 보며 가입 여부를 캐낼 수 있고,
// 반대로 너무 막으면 없는 이메일도 '이미 가입됨'으로 나와 가입을 못 한다.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

const TAKEN = 'taken@example.com';

function loadRoute(lookupError) {
  const code = ts.transpileModule(
    fs.readFileSync(path.join(__dirname, '../app/api/auth/check-email/route.ts'), 'utf8'),
    { compilerOptions: { module: ts.ModuleKind.CommonJS } }
  ).outputText;

  const stubRequire = (id) => {
    // DB 는 진짜로 부르지 않는다 — 이 테스트는 응답 모양과 입력 검증만 본다
    if (id === '@/lib/db-member') {
      return {
        findMemberByEmail: async (email) => {
          if (lookupError) throw new Error('db down');
          return email.toLowerCase() === TAKEN ? { id: 'member-1', email: TAKEN } : null;
        },
      };
    }
    return require(id);
  };

  const mod = { exports: {} };
  new Function('exports', 'require', 'module', code)(mod.exports, stubRequire, mod);
  return mod.exports;
}

function get(route, url) {
  const { NextRequest } = require('next/server');
  return route.GET(new NextRequest(url));
}

(async () => {
  const route = loadRoute(false);

  // ── 없는 이메일 → 쓸 수 있다 ─────────────────────────────
  let res = await get(route, 'https://bokji.test/api/auth/check-email?email=new@example.com');
  assert.equal(res.status, 200, '없는 이메일은 200 이어야 한다');
  assert.deepEqual(await res.json(), { available: true }, '응답은 { available: true } 뿐이어야 한다');
  assert.equal(res.headers.get('cache-control'), 'no-store', '결과를 캐시하면 가입 직후에도 가능으로 보인다');

  // ── 있는 이메일 → 쓸 수 없다 (error 문구 외에는 아무 정보도 없다) ──
  res = await get(route, `https://bokji.test/api/auth/check-email?email=${encodeURIComponent(TAKEN)}`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { available: false }, '가입 여부만 알려야 한다');
  assert.equal(res.headers.get('cache-control'), 'no-store');

  // 대소문자·앞뒤 공백이 달라도 같은 주소로 본다
  res = await get(route, `https://bokji.test/api/auth/check-email?email=${encodeURIComponent('  TAKEN@example.com ')}`);
  assert.equal((await res.json()).available, false, '대소문자가 달라도 중복으로 잡아야 한다');

  // ── 형식이 틀린 값 → 400 + 이유 ────────────────────────────
  for (const bad of ['', '   ', 'nope', 'a@b', 'a b@c.com', 'x'.repeat(260) + '@c.com']) {
    res = await get(route, `https://bokji.test/api/auth/check-email?email=${encodeURIComponent(bad)}`);
    assert.equal(res.status, 400, `형식 오류는 400: ${JSON.stringify(bad)}`);
    const body = await res.json();
    assert.equal(body.available, false, '형식 오류에는 available:false');
    assert.ok(body.error, '형식 오류에는 이유가 있어야 한다');
  }

  // 이메일 자체가 없으면 형식 오류
  res = await get(route, 'https://bokji.test/api/auth/check-email');
  assert.equal(res.status, 400, 'email 없이 부르면 400');

  // ── POST 도 같은 규칙 ────────────────────────────────────
  const { NextRequest } = require('next/server');
  const post = (body) =>
    route.POST(
      new NextRequest('https://bokji.test/api/auth/check-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      })
    );

  res = await post({ email: 'new@example.com' });
  assert.deepEqual(await res.json(), { available: true }, 'POST 도 같은 응답');
  res = await post({ email: TAKEN });
  assert.deepEqual(await res.json(), { available: false });
  res = await post('not-json');
  assert.equal(res.status, 400, '깨진 본문은 400');

  // ── DB 장애 → 500 + 이유 (가입 여부를 잘못 말하지 않는다) ──
  const broken = loadRoute(true);
  res = await get(broken, 'https://bokji.test/api/auth/check-email?email=new@example.com');
  assert.equal(res.status, 500, '조회가 실패하면 200 으로 답하지 않는다');
  const body = await res.json();
  assert.equal(body.available, false, '확인 실패를 available:true 로 답하면 가입 뒤 409 로 막힌다');
  assert.ok(body.error, '실패 이유를 알려 준다');

  console.log('이메일 중복확인 checks passed');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
