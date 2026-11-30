// 약관·개인정보처리방침의 소셜 가입 문구는 enabledProviders() 를 따른다.
// 키 없이 "카카오·네이버·구글로 가입" 이라고 적혀 있던 적이 있다 — 공개된 법적 문서가 사실과 달랐다.
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');

const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/oauth-providers.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', code)(mod.exports, require, mod);
const { PROVIDER_META, PROVIDER_ORDER, enabledProviders, enabledProviderNames } = mod.exports;

const KEYS = ['KAKAO', 'NAVER', 'GOOGLE'].flatMap((k) => [`${k}_CLIENT_ID`, `${k}_CLIENT_SECRET`]);

/** env 를 그 조합으로 바꿔 놓고 fn 을 돌린다 — enabledProviders 는 부를 때마다 env 를 읽는다 */
function inEnv(env, fn) {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  try {
    return fn();
  } finally {
    for (const k of KEYS) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]);
  }
}

// 키가 없으면 소셜은 없는 것 — 약관은 "이메일로 가입" 만 적는다
inEnv({}, () => {
  assert.deepEqual(enabledProviders(), []);
  assert.equal(enabledProviderNames(), '');
});

// 아이디만 있고 시크릿이 없으면 켜지지 않는다 (눌러봐야 에러만 나는 버튼)
inEnv({ KAKAO_CLIENT_ID: 'x' }, () => assert.deepEqual(enabledProviders(), []));

// 켜진 것만, PROVIDER_ORDER 순서로 (넣은 순서가 아니다)
inEnv({ NAVER_CLIENT_ID: 'x', NAVER_CLIENT_SECRET: 'y', KAKAO_CLIENT_ID: 'a', KAKAO_CLIENT_SECRET: 'b' }, () => {
  assert.deepEqual(enabledProviders(), ['kakao', 'naver']);
  assert.equal(enabledProviderNames(), '카카오·네이버');
});

inEnv({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b' }, () => {
  assert.equal(enabledProviderNames(), '구글');
});

// 산문용 짧은 이름이 세 곳 모두 있어야 한다 (없으면 문구에 undefined 가 찍힌다)
for (const id of PROVIDER_ORDER) assert.ok(PROVIDER_META[id].short, id);

console.log('OAuth provider gating checks passed');
