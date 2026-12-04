/**
 * "내년 대비" 허브 — 11~12월과 연초에만 자동으로 열린다.
 *
 * 왜 (2026-12-04): 정책자금 공고는 전년 12월 말~1월 초에 나오고 접수는 1월 초에 시작한다.
 * 그때가 지나면 '내년 대비' 글은 쓸모가 없어진다. 그래서 연도·글을 손으로 고치지 않고,
 * 지금 시각으로 대상 연도를 계산해 자동으로 열고 닫는다.
 *
 *   · 11~12월  → 다음 해 대비 (예: 2026-12 → 2027년)
 *   · 1~2월    → 올해(새해) 대비 (예: 2027-01 → 2027년)
 *   · 3~10월   → 허브를 닫는다 (링크·배너를 내리고, 주소로 오면 "공고는 12월 말" 안내만)
 *
 * 빌드는 매일 도므로 배포된 HTML 도 날짜가 바뀌면 함께 바뀐다. 서버 시각은 KST 로 계산한다.
 */
export interface YearHubState {
  /** 대상 연도 */
  year: number;
  /** 지금 허브를 열어 보여 줄 때인가 */
  active: boolean;
  /** 11~12월이면 true(아직 공고 전), 1~2월이면 false(공고가 나오는 시기) */
  beforeAnnouncement: boolean;
}

export function yearHub(now: Date = new Date()): YearHubState {
  const kst = new Date(now.getTime() + 9 * 3600 * 1000); // UTC → KST
  const y = kst.getUTCFullYear();
  const m = kst.getUTCMonth() + 1;
  if (m >= 11) return { year: y + 1, active: true, beforeAnnouncement: true };
  if (m <= 2) return { year: y, active: true, beforeAnnouncement: false };
  return { year: y + 1, active: false, beforeAnnouncement: true };
}

/** 허브 주소 — 연도를 주소에 박아 두어 해가 바뀌어도 같은 규칙으로 이어진다 */
export function yearHubHref(year: number): string {
  return `/prepare/${year}`;
}
