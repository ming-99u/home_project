// 운영자 접근 제어 · 회원 신원 · 보안 헤더 — 회귀 방지 (node tests/admin-access.test.cjs)
//
// 지키려는 것
//  1) 코드에 박아 둔 기본 운영자 계정이 다시 생기지 않는다  ← 권한 탈취 경로
//  2) 운영자 판별은 ADMIN_EMAILS(서버 전용)만 본다. NEXT_PUBLIC_* 같은 공개 값으로는 열리지 않는다
//  3) 회원 API 는 이메일이 아니라 memberId(members.id)를 먼저 쓴다 ← 이메일 없는 카카오 계정의 401 방지
//  4) 개인화 화면은 no-store, 모든 응답에 기본 보안 헤더가 붙는다
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

/** .ts 파일 하나를 CommonJS 로 옮겨 실행 (import 가 없는 순수 모듈만) */
function loadPure(rel) {
  const code = ts.transpileModule(fs.readFileSync(path.join(root, rel), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const m = { exports: {} };
  new Function('exports', 'require', 'module', code)(m.exports, require, m);
  return m.exports;
}

/** 주석을 걷어낸 코드 — "예전에 이랬다" 는 설명은 막지 않고, 실제 코드에 남은 기본 계정만 잡는다 */
function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      walk(rel, out);
    } else if (/\.(ts|tsx|js)$/.test(entry.name)) {
      out.push(rel);
    }
  }
  return out;
}

const ENV_KEYS = ['ADMIN_EMAILS', 'NEXT_PUBLIC_CONTACT_EMAIL'];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

function main() {
  // ── 1) 하드코딩된 운영자 계정이 남아 있지 않다 ──
  const sources = [...walk('app'), ...walk('lib'), ...walk('components')];
  const offenders = sources.filter((rel) => {
    const code = stripComments(fs.readFileSync(path.join(root, rel), 'utf8'));
    // 운영자 주소를 코드에 박아 두는 형태(기본값 상수·`||` 로 붙는 이메일 리터럴)를 잡는다
    return /DEFAULT_ADMIN_EMAIL\s*=/.test(code) || /ADMIN_EMAILS\s*\|\|\s*["'`][^"'`]*@/.test(code);
  });
  assert.deepEqual(offenders, [], `기본 운영자 계정이 코드에 박혀 있다: ${offenders.join(', ')}`);

  // ── 2) 운영자 이메일 판별 ──
  const { adminEmails, isAdminEmail } = loadPure('lib/admin-email.ts');

  delete process.env.ADMIN_EMAILS;
  process.env.NEXT_PUBLIC_CONTACT_EMAIL = 'contact@example.com';
  assert.equal(adminEmails().size, 0, 'ADMIN_EMAILS 가 없으면 허용 목록은 비어 있어야 한다');
  assert.equal(isAdminEmail('operator@example.com'), false, '예전 기본 계정이 다시 운영자가 되면 안 된다');
  assert.equal(isAdminEmail('contact@example.com'), false, '공개 환경변수(NEXT_PUBLIC_*)는 권한이 아니다');
  assert.equal(isAdminEmail(''), false);
  assert.equal(isAdminEmail(null), false);
  assert.equal(isAdminEmail(undefined), false);

  process.env.ADMIN_EMAILS = ' Boss@Gov.kr , ops@example.com ,, ';
  assert.deepEqual([...adminEmails()].sort(), ['boss@gov.kr', 'ops@example.com'], '공백·대소문자·빈 항목을 정리한다');
  assert.equal(isAdminEmail('boss@gov.kr'), true);
  assert.equal(isAdminEmail('BOSS@GOV.KR'), true, '대소문자는 구분하지 않는다');
  assert.equal(isAdminEmail('other@example.com'), false);

  delete process.env.ADMIN_EMAILS;
  process.env.ADMIN_EMAILS = '';
  assert.equal(isAdminEmail('operator@example.com'), false, '빈 값이면 아무도 운영자가 아니다(닫힌 쪽으로 실패)');

  // ── 3) 세션 신원 — memberId 우선 ──
  const { pickSessionIdentity } = loadPure('lib/session-identity.ts');
  assert.deepEqual(pickSessionIdentity({ user: { memberId: 'm-1', email: 'a@b.c' } }), {
    memberId: 'm-1',
    email: 'a@b.c',
  });
  // 이메일 없는 소셜 계정 — 여기서 memberId 가 빠지면 그 계정은 모든 회원 API 에서 401 이 난다
  assert.deepEqual(pickSessionIdentity({ user: { memberId: 'm-1' } }), { memberId: 'm-1', email: null });
  assert.deepEqual(pickSessionIdentity({ user: { email: 'a@b.c' } }), { memberId: null, email: 'a@b.c' });
  assert.deepEqual(pickSessionIdentity({ user: { memberId: '   ', email: '  ' } }), { memberId: null, email: null });
  assert.deepEqual(pickSessionIdentity(null), { memberId: null, email: null });
  assert.deepEqual(pickSessionIdentity(undefined), { memberId: null, email: null });

  // ── 4) 회원 API 가 이메일로 회원을 찾지 않는다 ──
  const memberRoutes = [
    'app/api/bookmarks/route.ts',
    'app/api/account/route.ts',
  ];
  for (const rel of memberRoutes) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8');
    assert.ok(/@\/lib\/current-member/.test(src), `${rel} 는 lib/current-member 를 써야 한다`);
    assert.ok(!/session\.user\.email|session\?\.user\?\.email/.test(src), `${rel} 에 세션 이메일 판정이 남아 있다`);
    assert.ok(!/findMemberByEmail/.test(src), `${rel} 가 이메일로 회원을 찾고 있다`);
  }
  // ── 5) 보안 헤더 · 개인화 화면 no-store ──
  const cfg = require(path.join(root, 'next.config.js'));
  assert.equal(cfg.poweredByHeader, false, 'Next.js 서버 헤더를 숨긴다');
  assert.equal(typeof cfg.headers, 'function');

  return cfg.headers().then((rules) => {
    const bySource = new Map(rules.map((r) => [r.source, r.headers]));
    const all = bySource.get('/:path*');
    assert.ok(all, '모든 경로(/:path*)에 기본 보안 헤더가 필요하다');
    const names = new Map(all.map((h) => [h.key, h.value]));
    assert.equal(names.get('X-Frame-Options'), 'DENY');
    assert.equal(names.get('X-Content-Type-Options'), 'nosniff');
    assert.ok(names.get('Referrer-Policy'), 'Referrer-Policy 가 없다');
    assert.ok(names.get('Permissions-Policy'), 'Permissions-Policy 가 없다');

    for (const source of ['/mypage', '/admin']) {
      const headers = bySource.get(source);
      assert.ok(headers, `${source} 에 Cache-Control 이 필요하다`);
      const cc = headers.find((h) => h.key === 'Cache-Control');
      assert.ok(cc && /no-store/.test(cc.value), `${source} 응답은 저장되면 안 된다 (Cache-Control: no-store)`);
    }
  });
}

Promise.resolve()
  .then(main)
  .then(() => {
    console.log('admin access / member identity / security header checks passed');
  })
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
