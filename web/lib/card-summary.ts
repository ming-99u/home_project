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
 *
 * 2026-12-12: 상투 문구 판정·앞머리 걷어 내기는 lib/display-format.ts 로 옮겼다 — 본문 HTML 의
 * 첫 문단을 걷어 내는 함수(stripLeadingBoilerplateHtml)가 같은 규칙을 쓰기 때문이다.
 */
import { isBoilerplateSummary, stripBoilerplateLead } from "./display-format";

export { isBoilerplateSummary, stripBoilerplateLead };

/** 카드에 쓸 한 줄 요약 — 상투 문구면 대상으로, 그것도 없으면 빈 문자열(카드가 그 줄을 숨긴다) */
export function cardSummary(summary: string | null | undefined, target: string | null | undefined): string {
  const body = stripBoilerplateLead(summary);
  if (body && !isBoilerplateSummary(body)) return body;
  const who = (target ?? "").trim().split(/[.。\n]/)[0].trim();
  return who.length >= 6 ? who.slice(0, 140) : "";
}
