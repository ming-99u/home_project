// 왼쪽 사이드바 레일 광고 — 실제 본문 좌표로 자리를 잡고, 좁으면 그리지 않는다 (node tests/rail-ad.test.cjs)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { lib } = require('./_load-ts.cjs');

const rail = lib('rail-ad');
const policy = lib('ad-policy');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// ── 자리 계산 ─────────────────────────────────────────────
assert.equal(rail.GAP, 20);
assert.deepEqual([...rail.RAIL_WIDTHS], [300, 160]);
assert.equal(rail.REVEAL_SCROLL_Y, 240, '모든 페이지에서 240px 내린 뒤에 그린다');

// 넓은 화면: 300 이 들어가고 본문과 GAP 만큼 떨어진다
let p = rail.fitRail(445); // max-w-5xl(1024) 을 1914 화면에 가운데 둔 경우
assert.deepEqual(p, { width: 300, left: 125 });
assert.ok(p.left + p.width + rail.GAP <= 445, '본문을 덮지 않는다');

// 경계: 300 이 딱 들어가는 340 / 안 들어가는 339 → 160
assert.deepEqual(rail.fitRail(340), { width: 300, left: 20 });
assert.deepEqual(rail.fitRail(339), { width: 160, left: 159 });
assert.ok(159 + 160 + 20 <= 339);

// 160 도 안 들어가면 아예 그리지 않는다 (여백 200px 미만)
assert.deepEqual(rail.fitRail(200), { width: 160, left: 20 });
assert.equal(rail.fitRail(199), null);
assert.equal(rail.fitRail(0), null);
assert.equal(rail.fitRail(Number.NaN), null, '못 잰 값으로는 그리지 않는다');

// ── 본문 왼쪽 끝 재기 ─────────────────────────────────────
// 화면을 꽉 채운 띠(전체 폭 배경)는 배경일 뿐 — 안쪽 본문 칸을 고른다
assert.equal(
  rail.leftmostContentLeft(
    [
      { left: 0, width: 1914 }, // min-h-screen 래퍼 (스크롤바 6px 뺀 전체 폭)
      { left: 445, width: 1024 }, // max-w-5xl 본문 칸
      { left: 461, width: 992 }, // 그 안쪽 (좌우 패딩 16px)
    ],
    1914,
  ),
  445,
);
assert.equal(rail.leftmostContentLeft([{ left: 0, width: 1914 }], 1914), null, '전체 폭 띠만 있으면 잴 것이 없다');
assert.equal(rail.leftmostContentLeft([], 1440), null);
assert.equal(rail.leftmostContentLeft([{ left: 0, width: 0 }], 1440), null, '안 보이는 요소는 뺀다');
assert.equal(
  rail.leftmostContentLeft([{ left: -40, width: 900 }, { left: 208, width: 1024 }], 1440),
  208,
  '화면 밖으로 나간 요소는 뺀다',
);

// 창 폭에 따라 폭이 줄고, 자리가 없으면 숨는다 (1440 맥북 → 5xl 페이지)
assert.deepEqual(rail.fitRail(rail.leftmostContentLeft([{ left: 208, width: 1024 }], 1440)), { width: 160, left: 28 });
assert.equal(rail.fitRail(rail.leftmostContentLeft([{ left: 0, width: 1440 }], 1440)), null, '본문이 화면을 꽉 채우면 레일 없음');

// ── 컴포넌트 ─────────────────────────────────────────────
const cmp = read('components/LeftRailAd.tsx');
assert.ok(!cmp.includes('CONTENT_WIDTH'), '경로별 본문 폭 하드코딩을 다시 넣지 않는다');
assert.ok(cmp.includes('ResizeObserver'), '본문 폭이 바뀌면 다시 잰다');
assert.ok(cmp.includes('addEventListener("resize"'), '창 크기가 바뀌면 다시 잰다');
assert.ok(cmp.includes('usePathname()'), '경로가 바뀌면 다시 잰다');
assert.ok(cmp.includes('REVEAL_SCROLL_Y'), '스크롤 뒤에만 그린다');
assert.ok(cmp.includes('documentElement.clientWidth'), '스크롤바 폭을 뺀 화면 폭으로 전체 폭 띠를 가른다');
assert.ok(cmp.includes('leftmostContentLeft') && cmp.includes('fitRail'), '재는 값과 자리 계산은 lib/rail-ad.ts 한 곳');
assert.ok(cmp.includes('if (!allowed || !rail || !revealed) return null;'), '그릴 자리가 없으면 렌더링하지 않는다');
assert.ok(cmp.includes('NEXT_PUBLIC_ADSENSE_ID'), '애드센스 클라이언트 ID 가 없으면 광고를 부르지 않는다');
const css = read('app/globals.css');
assert.ok(css.includes('.left-rail-ad:not(:has(ins))'), '광고가 안 붙으면 라벨만 남기지 않는다');
assert.ok(cmp.indexOf('ad-banner') === -1, '레일 안에 배너 자리 클래스를 섞지 않는다');

const deposit = read('app/calculator/deposit/DepositClient.tsx');
assert.ok(deposit.includes('slot="calc-mid"'), '계산 결과 바로 아래에 광고 자리를 둔다');
const eligibility = read('app/calculator/eligibility/EligibilityClient.tsx');
assert.ok(eligibility.includes('slot="calc-mid"'), '자격 판정 결과 아래에도 둔다');

const layout = read('app/layout.tsx');
assert.ok(layout.includes('<LeftRailAd />'), '레이아웃이 모든 페이지에 레일을 둔다');
assert.ok(!layout.includes('footer-banner'), '푸터 배너 광고는 걷었다');

// ── 광고 지면 정책 ────────────────────────────────────────
assert.ok(!policy.allowedSurfaces('/post/abc').includes('footer'));
for (const path of ['/', '/latest', '/open', '/region/서울/마포구', '/category/청년', '/post/abc', '/post/abc/download', '/compare', '/compare/버팀목', '/calculator/deposit', '/calculator/eligibility']) {
  assert.ok(policy.allowedSurfaces(path).includes('side'), `레일은 ${path} 에서도 뜬다`);
  assert.ok(!policy.allowedSurfaces(path).includes('footer'), `${path} 에 푸터 배너를 남기지 않는다`);
}
assert.deepEqual([...policy.LIST_AD_AFTER].sort((a, b) => a - b), [3, 11], '목록 인피드는 4번째 카드 뒤부터');
assert.ok(policy.isAllowed('/compare', 'side'), '제도 비교 허브도 레일을 쓴다 (덮지 않는 자리일 때만)');
assert.ok(!policy.isAllowed('/me', 'side'), '조건 입력 화면에는 광고를 두지 않는다');
assert.ok(!policy.isAllowed('/community', 'grid'));

console.log('Left rail ad checks passed');
