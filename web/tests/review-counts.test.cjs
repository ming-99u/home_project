// 카드 후기 수의 브라우저 실시간 조회 — /api/community/counts 와 lib/live-review-counts.ts
//
// 화면 HTML 은 배포 때 만들어져 카드의 `후기·팁 N` 이 낡는다(docs/isr-cache.md). 그래서 화면이
// 브라우저에서 이 경량 API 로 숫자만 받아 배지를 덮어쓴다. 이 테스트가 지키는 것:
//  1) id 목록 규칙 — 공고 id 모양만, 한 번에 100개까지, 중복 없이
//  2) 라우트 — 캐시 없음(no-store·force-dynamic), 자사 도메인 CORS, 잦은 요청 429
//  3) 브라우저 저장소 — 카드 여러 장을 한 요청으로 모으고, 실패하면 아무것도 바꾸지 않는다
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const web = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(web, p), 'utf8');

/** lib/*.ts 를 그대로 CJS 로 읽는다 — 상대 import 는 .ts 까지 따라간다 */
function loadTs(file) {
  const target = file.endsWith('.ts') ? file : `${file}.ts`;
  const code = ts.transpileModule(fs.readFileSync(target, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
  }).outputText;
  const mod = { exports: {} };
  const localRequire = (id) =>
    id.startsWith('.') ? loadTs(path.resolve(path.dirname(target), id)) : require(id);
  new Function('exports', 'require', 'module', code)(mod.exports, localRequire, mod);
  return mod.exports;
}

// ── 1) id 목록 규칙 ──────────────────────────────────────────
const { parseCountIds, MAX_COUNT_IDS } = loadTs(path.join(web, 'lib', 'review-counts.ts'));
assert.equal(MAX_COUNT_IDS, 100, '한 번에 100개(목록 한 장)까지');

const good = '3f2b8c1a-9d4e-4f6a-8b7c-1d2e3f4a5b6c';
const parsed = parseCountIds(`${good}, ${good} ,,not-an-id, ' or 1=1--`);
assert.deepEqual(parsed.ids, [good], '중복·모양이 틀린 id 는 버린다(필터 문자열에 그대로 들어간다)');
assert.equal(parsed.ok, true);

assert.deepEqual(parseCountIds(null), { ok: true, ids: [] }, 'ids 가 없으면 빈 목록');
const many = Array.from({ length: MAX_COUNT_IDS + 1 }, (_, i) => `0000-0000-0000-${String(i).padStart(4, '0')}`);
const over = parseCountIds(many.join(','));
assert.equal(over.ok, false, '100개를 넘으면 400 으로 답한다');
assert.equal(over.ids.length, MAX_COUNT_IDS, '그래도 넘겨받은 만큼은 잘라서 돌려준다');

// ── 2) 라우트 ────────────────────────────────────────────────
const route = read('app/api/community/counts/route.ts');
assert.match(route, /parseCountIds/, '라우트는 id 목록 규칙(lib/review-counts.ts)을 쓴다');
assert.match(route, /export const dynamic = "force-dynamic";/, '요청마다 센다 — 캐시된 응답을 쓰지 않는다');
assert.match(route, /"Cache-Control": "no-store"/, '응답은 no-store — 배지 숫자는 캐시되면 의미가 없다');
assert.match(route, /corsHeaders\(req\)/, 'CORS 는 자사 도메인만(lib/api-guard.ts)');
assert.match(route, /guardRequestBurst\(req, \d+\)/, '같은 IP 의 잦은 요청은 429 로 막는다');
assert.match(route, /countCardReviews\(ids, \{ revalidate: 0 \}\)/, 'DB 는 캐시 없이 센다 — 방금 쓴 글이 바로 보여야 한다');
assert.match(route, /status: 400/, '100개를 넘긴 요청은 400');
assert.match(route, /status: 429/, '한도를 넘긴 요청은 429');

// ── 3) 브라우저 저장소 ───────────────────────────────────────
const live = loadTs(path.join(web, 'lib', 'live-review-counts.ts'));
const idA = '11111111-2222-3333-4444-555555555555';
const idB = '66666666-7777-8888-9999-aaaaaaaaaaaa';

(async () => {
  const calls = [];
  const realFetch = global.fetch;
  const realSetTimeout = global.setTimeout;
  global.fetch = async (url) => {
    calls.push(String(url));
    return { ok: true, json: async () => ({ counts: { [idA]: 3 } }) };
  };
  try {
    const fired = [];
    live.subscribeLiveCount(idA, () => fired.push(live.getLiveCount(idA)));
    live.requestLiveCount(idA);
    live.requestLiveCount(idB); // 카드 두 장 → 요청 한 번
    await new Promise((resolve) => realSetTimeout(resolve, 150));

    assert.equal(calls.length, 1, '카드 여러 장을 한 요청으로 모은다');
    assert.match(calls[0], /^\/api\/community\/counts\?ids=/, '경량 후기 수 API 로 부른다');
    assert.ok(calls[0].includes(encodeURIComponent(`${idA},${idB}`)) || calls[0].includes(`${idA}%2C${idB}`), '두 id 를 함께 보낸다');
    assert.equal(live.getLiveCount(idA), 3, '받은 숫자로 배지를 덮어쓴다');
    assert.equal(live.getLiveCount(idB), 0, '응답에 없던 id 는 0 (배지를 숨긴다)');
    assert.deepEqual(fired, [3], '숫자가 바뀌면 구독한 배지에 알린다');

    // 60초 안에 다시 마운트되면 같은 id 를 또 묻지 않는다
    live.requestLiveCount(idA);
    await new Promise((resolve) => realSetTimeout(resolve, 100));
    assert.equal(calls.length, 1, '받아 둔 숫자는 다시 묻지 않는다');

    // 실패하면 서버가 그린 값을 그대로 둔다
    live.requestLiveCount('bbbbbbbb-cccc-dddd-eeee-ffffffffffff');
    global.fetch = async () => ({ ok: false, json: async () => ({}) });
    await new Promise((resolve) => realSetTimeout(resolve, 150));
    assert.equal(live.getLiveCount('bbbbbbbb-cccc-dddd-eeee-ffffffffffff'), undefined, '조회 실패 → SSR 값 유지');
  } finally {
    global.fetch = realFetch;
  }
  console.log('review counts checks passed (id 규칙 · no-store 라우트 · 카드 묶음 조회)');
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
