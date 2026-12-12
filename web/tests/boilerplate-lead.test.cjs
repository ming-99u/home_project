// 카드 요약·본문 앞머리의 상투 안내문 정리 (lib/card-summary.ts · lib/display-format.ts)
// 2026-12-12 점검: LH 매입임대(lh:…1156·1157·1160) 카드 요약과 상세 본문 첫 문단이
// "□ LH에서는 마이홈센터(☏1600-1004, 내선번호 2번→3번)를 통해 … 상담을 실시하고 있습니다." 였다.
const assert = require('node:assert/strict');
const { lib } = require('./_load-ts.cjs');

const card = lib('card-summary');
const format = lib('display-format');

const LEAD =
  '□ LH에서는 마이홈센터(☏1600-1004, 내선번호 2번→3번)를 통해 모집공고의 내용과 관련하여 ' +
  '자세한 안내가 이루어질 수 있도록 상담을 실시하고 있습니다.';

// 안내문 한 문장만 있는 요약은 대상 문장으로 바뀐다 (대상은 6자 이상일 때만)
assert.equal(card.cardSummary(LEAD, '무주택 청년'), '무주택 청년');
assert.equal(card.cardSummary(LEAD, ''), '');

// 안내문 뒤에 실제 내용이 있으면 그 문장을 살린다 — 예전에는 통째로 버렸다
const mixed = `${LEAD} 서울 매입·전세임대 공고이에요. 임대조건은 보증금 300만원이에요.`;
assert.equal(card.cardSummary(mixed, '무주택 청년'), '서울 매입·전세임대 공고이에요. 임대조건은 보증금 300만원이에요.');
assert.equal(card.stripBoilerplateLead(mixed), '서울 매입·전세임대 공고이에요. 임대조건은 보증금 300만원이에요.');

// 상투 문구가 아닌 요약은 한 글자도 바꾸지 않는다
const plain = '서울 강서구 화곡동 사회주택 1호의 입주자를 모집합니다. 보증금 5,500만원입니다.';
assert.equal(card.stripBoilerplateLead(plain), plain);
assert.equal(card.stripBoilerplateLead(''), '');

// '…있습니다' 꼴을 걸러 낸다 (예전 패턴은 '있으나|있으며'만 봤다)
assert.equal(card.isBoilerplateSummary(LEAD), true);

// 본문 첫 문단이 안내문이면 걷어 낸다
const html = `<p>${LEAD}</p><p>서울 청년 매입임대 77호를 모집합니다.</p>`;
assert.equal(format.stripLeadingBoilerplateHtml(html), '<p>서울 청년 매입임대 77호를 모집합니다.</p>');

// 한 문단 안에 안내문 + 실제 내용이 붙어 있으면 안내문만 뗀다
const oneBlock = `<p>${LEAD} 서울 매입·전세임대 공고이에요.</p><p>다음 문단</p>`;
assert.equal(
  format.stripLeadingBoilerplateHtml(oneBlock),
  '<p>서울 매입·전세임대 공고이에요.</p><p>다음 문단</p>'
);

// 안내문이 없는 본문은 그대로
assert.equal(format.stripLeadingBoilerplateHtml('<p>보증금 5,500만원</p>'), '<p>보증금 5,500만원</p>');

console.log('boilerplate-lead checks passed');
