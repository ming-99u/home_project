/**
 * 원문에서 뽑은 값의 **화면 표기 다듬기** — DB에 이미 들어간 해설도 함께 고쳐 보이게 한다.
 *
 * 2026-12-04 이용자 체험 보고서에서 나온 두 가지
 *  1) `자산 총자산 계층별 24,500만원 ~ 24,500 만원 이하` · `자동차 4,542만원 ~ 4,542 만원`
 *     — 같은 값을 띄어쓰기만 달리 적은 원문 두 줄을 범위로 합쳐 놓은 표기
 *  2) `입주 예정 2022.02` · `2018.04` · `2011.04`
 *     — 2026년 모집 공고에 실린 옛 예시·사업준공일이 입주 예정일 칸으로 들어온 값
 *
 * 파이프라인(`pipeline/src/home_data/refine.py`)도 같은 규칙으로 새로 뽑는 값을 고치지만,
 * 이미 저장된 해설은 다시 수집하기 전까지 남으므로 화면에서도 한 번 더 다듬는다.
 */
/** '24,500 만원' → '24,500만원' — 숫자와 단위 사이 공백만 없앤다('3억 4,500만원'의 억 뒤 공백은 둔다) */
export function tidyUnitSpacing(value: string): string {
  return String(value ?? "")
    .replace(/\s+(?=[억만천원])/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** 금액 표기 → 원 단위 숫자. 읽을 수 없으면 null (파이프라인 normalize.won 과 같은 규칙) */
export function wonValue(value: string): number | null {
  const text = String(value ?? "").replace(/\s+/g, "");
  if (!text) return null;
  const eok = text.match(/(\d+)억(?:([\d,]+)만?)?/);
  if (eok) {
    const man = eok[2] ? Number(eok[2].replace(/,/g, "")) : 0;
    return Number(eok[1]) * 100_000_000 + man * 10_000;
  }
  const man = text.match(/([\d,]+)만/);
  if (man) return Number(man[1].replace(/,/g, "")) * 10_000;
  const only = text.match(/([\d,]{3,})/);
  if (only) {
    const digits = only[1].replace(/,/g, "");
    if (digits.length >= 5) return Number(digits);
  }
  return null;
}

/**
 * 같은 값 범위를 단일 값으로 — `24,500만원 ~ 24,500 만원 이하` → `24,500만원 이하`
 * (범위가 실제로 다르면 `1억 800만원 ~ 3억 4,500만원` 처럼 그대로 둔다)
 */
export function tidyAmountText(value: string): string {
  const text = tidyUnitSpacing(value);
  const parts = text.split(/\s*~\s*/);
  if (parts.length !== 2) return text;
  const [rawLeft, rawRight] = parts;
  const right = rawRight.replace(/\s*이하$/, "").trim();
  const left = rawLeft.trim();
  const a = wonValue(left);
  const b = wonValue(right);
  if (a === null || b === null || a !== b) return text;
  // 앞에 붙은 '계층별' 은 값이 하나가 되면 필요 없다
  const single = left.replace(/계층별\s*/, "");
  return /\s*이하$/.test(rawRight) ? `${single} 이하` : single;
}

/** 값에 적힌 4자리 연도들 */
function yearsOf(value: string): number[] {
  return [...String(value ?? "").matchAll(/(?:19|20)\d{2}/g)].map((match) => Number(match[0]));
}

/**
 * 명백히 과거인 입주 예정일인가 — 공고 기준일(접수·마감·확인일)의 연도보다 앞선 연도만 적힌 값.
 * 연도를 못 읽는 값('입주 시기 미정')은 과거로 보지 않는다.
 */
export function isPastMoveIn(value: string, referenceDate?: string | null): boolean {
  const years = yearsOf(value);
  if (years.length === 0) return false;
  // 기준일을 모르면(false 로 두고) 그대로 보여 준다 — 애꿎은 과거 공고의 일정을 숨기지 않게
  const reference = yearsOf(String(referenceDate ?? ""))[0];
  if (reference === undefined) return false;
  return Math.max(...years) < reference;
}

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
  // LH 매입임대 상세 첫머리 — "□ LH에서는 마이홈센터(☏1600-1004, 내선번호 2번→3번)를 통해 …
  //   상담을 실시하고 있습니다." 가 카드 요약·리드·본문 도입부로 나갔다(2026-12-12 점검 lh:…1156·1157·1160).
  //   파이프라인 normalize._BOILERPLATE_SUMMARY 와 같은 규칙.
  /마이홈센터/,
  /상담을\s*실시하고\s*있/,
];

export function isBoilerplateSummary(text: string | null | undefined): boolean {
  const body = (text ?? "").trim();
  if (!body) return false;
  return BOILERPLATE.some((pattern) => pattern.test(body.slice(0, 200)));
}

/**
 * **앞머리**의 상투 안내문 문장만 떼어 낸 나머지 — 뒤 문장은 그대로 둔다.
 *
 * isBoilerplateSummary 는 요약 **전체**를 버릴지 정하는 판단이라, 뒤에 쓸 만한 문장이 있어도 통째로
 * 대상 칸으로 바뀐다. LH 매입임대 글처럼 "□ LH에서는 마이홈센터… 안내문" 뒤에
 * "서울 매입·전세임대 공고이에요. 임대조건은 보증금 300만원이에요." 가 붙은 요약은
 * 앞 문장만 떼고 뒤 문장을 살려야 한다(2026-12-12).
 *
 * 파이프라인 normalize.strip_boilerplate_lead 와 같은 규칙 — 새로 수집되는 글과
 * 이미 저장된 요약이 같은 모양으로 보이게 한다.
 */
export function stripBoilerplateLead(text: string | null | undefined): string {
  const body = (text ?? "").trim();
  if (!body) return "";
  const parts = body.split(/(?<=[.다요음임함])\s+/);
  let cut = 0;
  while (cut < parts.length && cut < 3 && isBoilerplateSummary(parts[cut])) cut += 1;
  return parts.slice(cut).join(" ").trim();
}

/**
 * 본문 맨 앞의 상투 안내 문단을 걷어 낸 HTML — 이미 저장된 본문에도 같은 규칙을 적용한다.
 *
 * 2026-12-12 점검: LH 매입임대 상세(lh:…1156·1157·1160)의 본문 첫 문단이
 * "□ LH에서는 마이홈센터(☏1600-1004, 내선번호 2번→3번)를 통해 … 상담을 실시하고 있습니다." 였다.
 * 파이프라인(pipeline/src/home_data/pipeline.py)도 새로 저장할 때 같은 문단을 빼지만,
 * 이미 DB 에 들어간 본문은 다시 수집·재배포 전까지 남으므로 화면에서도 한 번 더 걷어 낸다.
 *
 * 문단(<p>) 단위로 앞에서부터 보고, 상투 안내문이면 통째로 버린다. 한 문단 안에
 * "안내문 + 실제 내용"이 붙어 있으면 안내문 문장만 떼고 나머지를 남긴다.
 */
export function stripLeadingBoilerplateHtml(html: string): string {
  let rest = String(html ?? "").trim();
  for (let guard = 0; guard < 5; guard += 1) {
    const match = rest.match(/^<p[^>]*>([\s\S]*?)<\/p>\s*/i);
    if (!match) break;
    const text = match[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    const cleaned = stripBoilerplateLead(text);
    if (cleaned && cleaned !== text) {
      // 안내문 뒤에 실제 내용이 남았다 — 남은 문장으로 문단을 다시 만든다
      // (본문은 이미 HTML 이스케이프된 글이라 엔티티(&amp; 등)는 그대로 두고, 맨 & 만 막는다)
      const escaped = cleaned.replace(/&(?!(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);)/g, "&amp;");
      return `<p>${escaped}</p>${rest.slice(match[0].length)}`;
    }
    if (cleaned) break; // 상투 안내문이 아니다 — 그대로 둔다
    rest = rest.slice(match[0].length).trim();
  }
  return rest;
}
