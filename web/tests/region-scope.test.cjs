// lib/regions.ts — 시·도 표기가 한 키로 모이는지 (node tests/region-scope.test.cjs)
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const path = require('node:path');
const code = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../lib/regions.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const mod = { exports: {} };
new Function('exports', 'require', 'module', code)(mod.exports, require, mod);

const { SIDO_LIST, SIDO_ALIASES, VALID_REGIONS, REGION_OPTIONS, normalizeSido, sidoAliases, regionLabel, regionHref, AGENCIES, agencyName, footerRegionLinks } = mod.exports;

// 17개 시·도 + 전국
assert.equal(SIDO_LIST.length, 17, '17개 시·도');
assert.equal(REGION_OPTIONS[0], '전국', '지역 필터 첫 칸은 전국');
assert.equal(REGION_OPTIONS.length, 18);
for (const s of SIDO_LIST) assert.ok(VALID_REGIONS.has(s) && SIDO_ALIASES[s], `SIDO_LIST 의 ${s} 는 SIDO_ALIASES 의 키여야 한다`);

// 표기 변형 → 약칭 (공사 공고문 표기)
assert.equal(normalizeSido('서울특별시'), '서울');
assert.equal(normalizeSido('경기도'), '경기');
assert.equal(normalizeSido('제주특별자치도'), '제주');
assert.equal(normalizeSido('전북특별자치도'), '전북');
assert.equal(normalizeSido('전남광주통합특별시'), '광주');
assert.equal(normalizeSido('안양시'), null);

// DB 조회 범위 — 어떤 표기로 들어와도 같은 별칭 묶음
assert.deepEqual(sidoAliases('충북'), ['충북', '충청북도']);
assert.deepEqual(sidoAliases('충청북도'), sidoAliases('충북'));
assert.deepEqual(sidoAliases('안양시'), ['안양시'], '모르는 값은 그대로 한 개');

// 화면 표시명·주소
assert.equal(regionLabel('경기'), '경기도');
assert.equal(regionLabel('서울특별시'), '서울특별시');
assert.equal(regionHref('경기도'), '/region/%EA%B2%BD%EA%B8%B0');

// 공사 코드
assert.deepEqual([...AGENCIES], ['LH', 'SH', 'GH']);
assert.equal(agencyName('LH'), '한국토지주택공사');
assert.equal(agencyName('XX'), 'XX');

// ── 바닥글 "지역별" — /region/[sido] 페이지가 없는 "전국"은 링크하지 않는다 (2026-12-02) ──
assert.equal(typeof footerRegionLinks, 'function');
const links = footerRegionLinks({ '전국': 12, '경기': 9, '서울': 7, '부산': 3, '없는지역': 5 });
assert.deepEqual(links.map((l) => l.key), ['경기', '서울', '부산'], '글 많은 순, 전국·모르는 지역 제외');
for (const l of links) assert.ok(SIDO_LIST.includes(l.key), `${l.key} 는 시·도 목록에 있어야 한다`);
const onlyNationwide = footerRegionLinks({ '전국': 30 });
assert.equal(onlyNationwide.length, 8, '전국 공고만 있으면 빈 바닥글 대신 고정 목록');
assert.ok(!onlyNationwide.some((l) => l.key === '전국'));
const fallback = footerRegionLinks(null);
assert.equal(fallback.length, 8);
assert.ok(!fallback.some((l) => l.key === '전국'));
for (const l of fallback) assert.ok(SIDO_LIST.includes(l.key));

console.log('Regional key checks passed');

