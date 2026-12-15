/**
 * 화면 글자 수 제한 — **문장 중간을 끊지 않는다** (2026-12-15).
 *
 * 상세 '자주 막히는 함정' 은 한 줄을 80자에서 잘라 `…` 를 붙여 왔다(lib/detail-blocks.ts 의 line()).
 * 그래서 2차 가공이 쓴 문장형 항목이 "…청약의사가 없는 것으로 보고 제…" 처럼 어절 중간에서 끊겼고,
 * 2026-12-15 라이브 39건 중 9건이 그랬다(lh:…1128·1145·1154·1156·1164·1175·1186·1191, sh:314144).
 * 무엇을 조심하라는 말인지 읽을 수 없으니 자르는 자리를 글자 수가 아니라 **문장 끝**으로 옮긴다.
 *
 * 규칙
 *  1) 제한 안에서 문장이 끝나면 그 자리에서 자른다 — 남는 글은 다음 칸(detail)으로 넘긴다.
 *  2) 문장 하나가 제한을 넘으면 조금 넘더라도(overflow) 그 문장은 통째로 보여 준다.
 *  3) 문장 끝을 못 찾았을 때만 낱말 경계에서 자르고 `…` 를 붙인다.
 * 파이프라인의 같은 규칙: pipeline/src/home_data/normalize.py 의 `fit_sentences` (두 곳이 어긋나면
 * 저장된 글과 화면 글이 달라진다).
 */

/**
 * 문장 끝 위치(문장부호 포함). 날짜의 마침표는 문장 끝이 아니다 —
 * "12. 22.~24. 안에" 를 "…12." 에서 끊으면 그게 바로 고치려는 잘림이다.
 */
const SENTENCE_END = /(?<![0-9])[.?!](?=\s|$)/g;

/** 자른 글이 이보다 짧으면("네." 같은 토막) 다음 문장 끝을 본다 */
const MIN_FIT = 25;

export function sentenceEnds(text: string): number[] {
  const out: number[] = [];
  SENTENCE_END.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SENTENCE_END.exec(text)) !== null) out.push(match.index + 1);
  return out;
}

/** 문장 단위 조각 — 문장부호를 포함하고, 이어 붙이면 원문이 된다(공백만 다르다) */
export function splitSentences(text: string): string[] {
  const value = String(text ?? "");
  const parts: string[] = [];
  let start = 0;
  for (const end of sentenceEnds(value)) {
    const part = value.slice(start, end);
    if (part.trim()) parts.push(part.trim());
    start = end;
  }
  const tail = value.slice(start).trim();
  if (tail) parts.push(tail);
  return parts;
}

/**
 * 낱말 중간에서 끊어야 하는 글을 문장 안의 **절 경계**(쉼표·가운데점)에서 둘로 나눈다.
 * 법령 문장처럼 마침표 없이 150자를 넘기는 글은 제목·설명 두 칸으로 나눠 보여 줄 수 있다 — 끝에 `…` 를 붙이지 않는다.
 */
export function splitAtClause(text: string, limit: number): [string, string] {
  const value = String(text ?? "").trim();
  if (value.length <= limit) return [value, ""];
  // 너무 짧은 토막("(단,")에서 나누지 않는다 — 제한의 절반이나 25자 중 작은 쪽부터
  const min = Math.min(MIN_FIT, Math.floor(limit / 2));
  const head = value.slice(0, limit);
  // 괄호 안에서 나누면 "(단," / "시작일과 마감일 제외)" 처럼 토막이 난다 — 괄호 밖에서만 끊는다.
  // 다만 글 전체가 괄호로 묶여 있으면("(단, …)") 첫 괄호는 빼고 본다 — 그것까지 세면 나눌 곳이 없다.
  const start = value.startsWith("(") || value.startsWith("[") ? 1 : 0;
  const depth = (index: number) => {
    let open = 0;
    for (let i = start; i < index; i += 1) {
      const char = value[i];
      if (char === "(" || char === "[") open += 1;
      else if (char === ")" || char === "]") open = Math.max(0, open - 1);
    }
    return open;
  };
  let cut = -1;
  for (const mark of [",", ";", "·", "、"]) {
    for (let at = head.lastIndexOf(mark); at >= min; at = head.lastIndexOf(mark, at - 1)) {
      if (depth(at) !== 0) continue;
      cut = Math.max(cut, at);
      break;
    }
  }
  if (cut >= min) return [value.slice(0, cut + 1).trim(), value.slice(cut + 1).trim()];
  for (let at = head.lastIndexOf(" "); at >= min; at = head.lastIndexOf(" ", at - 1)) {
    if (depth(at) === 0) return [value.slice(0, at).trim(), value.slice(at + 1).trim()];
  }
  return ["", value];
}

/** 제한에 맞춰 자른 글 — 문장 경계를 먼저 보고, 어쩔 수 없을 때만 `…` */
export function fitSentences(text: unknown, limit: number, overflow = 40): string {
  const value = String(text ?? "").trim();
  if (value.length <= limit) return value;
  const ends = sentenceEnds(value);
  // 1) 제한 안에서 끝나는 마지막 문장 (너무 짧은 토막은 건너뛴다)
  const inside = ends.filter((end) => end <= limit && end >= Math.min(MIN_FIT, limit));
  if (inside.length) return value.slice(0, inside[inside.length - 1]).trim();
  // 2) 첫 문장이 제한을 조금 넘는다 — 그 문장은 통째로
  const first = ends[0];
  if (first !== undefined && first <= limit + overflow) return value.slice(0, first).trim();
  // 3) 문장 끝이 없다 — 낱말 경계에서 자르고 … 를 붙인다
  const head = value.slice(0, Math.max(limit - 1, 1));
  const cut = head.replace(/\s+\S*$/, "").replace(/[\s,·]$/, "").trim();
  return `${cut || head.trim()}…`;
}
