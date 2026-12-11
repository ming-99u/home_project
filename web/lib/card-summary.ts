/**
 * 목록 카드의 한 줄 요약 — 공고 첫머리의 상투 안내문을 걷어 낸다.
 *
 * 왜 (2026-12-04 이용자 체험 보고서)
 *  LH·SH 공고문 첫 문장은 거의 늘 같은 안내문이다.
 *    "‘19.9.27일 이후 입주자모집 공고 신청 시 동일유형의 임대주택 예비 입주자로 중복선정이 되지 않으며…"
 *    "본 공고는 공공 마이데이터 …"
 *  파이프라인이 요약(summary)을 이 문장으로 채워 두면, 카드가 전부 같은 말로 시작한다.
 *  카드에는 **그 공고를 고를 이유**(대상·단지)가 먼저 보여야 한다.
 *
 *  그래서 요약이 상투 문구면 ☞ 대상(target) 문장으로 바꾼다. 새 사실을 만들지 않고,
 *  이미 공고에 적힌 다른 칸으로 자리만 바꾼다.
 */

const BOILERPLATE: RegExp[] = [
  /^‘?\s*19\s*\.\s*9\s*\.\s*27/,
  /공공\s*마이데이터/,
  /청약자격\s*미숙지/,
  /고객\s*여러분께서는/,
  /신청과\s*관련한\s*상담은/,
  /이\s*주택의\s*예비입주자\s*모집공고일은/,
  /예비입주자\s*모집공고일은/,
  /중복선정이\s*되지\s*않/,
  /입주자모집\s*공고\s*신청\s*시\s*동일유형/,
  /신청자격\s*미숙지/,
  // 공고문 머리말 — "(기준일) 모집공고일은 2026.11.26(목)이며, 이는 입주자격 판단 기준일이 됩니다.",
  //   "자세한 활용 방법은 공고문을 참고하시기 바랍니다." 처럼 무슨 공고인지 알 수 없는 줄이
  //   카드 요약으로 나갔다(2026-12-11 /open 35건 중 14건). 파이프라인 normalize._BOILERPLATE_SUMMARY 와 같은 규칙.
  /\(\s*기준일\s*\)/,
  /모집\s*공고일은/,
  /입주자격\s*판단\s*기준일/,
  /자세한\s*활용\s*방법은/,
  // 대괄호가 낀 형태도 걸러 낸다 — "세부적인 사항은 아래 [공고문 숙지사항] 및 [당첨 발표 및 계약안내] 내용을
  //   참조하시기 바랍니다." 가 /open 카드에 남았다(2026-12-11 실측 35건 중 1건).
  /세부적인\s*사항은\s*(?:아래\s*)?[\[(]?\s*(?:공고문|붙임)/,
];

export function isBoilerplateSummary(text: string | null | undefined): boolean {
  const body = (text ?? "").trim();
  if (!body) return false;
  return BOILERPLATE.some((pattern) => pattern.test(body.slice(0, 200)));
}

/** 카드에 쓸 한 줄 요약 — 상투 문구면 대상으로, 그것도 없으면 빈 문자열(카드가 그 줄을 숨긴다) */
export function cardSummary(summary: string | null | undefined, target: string | null | undefined): string {
  const body = (summary ?? "").trim();
  if (body && !isBoilerplateSummary(body)) return body;
  const who = (target ?? "").trim().split(/[.。\n]/)[0].trim();
  return who.length >= 6 ? who.slice(0, 140) : "";
}
