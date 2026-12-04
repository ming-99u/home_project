/**
 * 대상 계층 분류 — 청년·신혼부부·고령자·대학생·다자녀·주거급여.
 *
 * 왜 (2026-12-04 이용자 체험 보고서): 공공임대는 "내가 해당하는 계층인가"가 첫 질문인데,
 * 목록은 분야(행복주택·국민임대…)로만 나뉘어 있어 청년·신혼부부가 자기 공고를 찾으려면
 * 제목을 하나씩 읽어야 했다. 공고 제목·지원대상 문장에서 계층 낱말을 찾아 칩으로 거른다.
 *
 * 낱말이 없으면 빈 배열 — 추측해서 붙이지 않는다. 여러 계층에 걸치면 모두 단다(겸용 공고).
 */
export interface Audience {
  id: string;
  label: string;
  /** 카드에서 보여 줄 짧은 이름 */
  short: string;
  patterns: RegExp[];
}

export const AUDIENCES: Audience[] = [
  { id: "youth", label: "청년", short: "청년", patterns: [/청년/] },
  { id: "newlywed", label: "신혼부부·신생아", short: "신혼", patterns: [/신혼/, /신생아/] },
  { id: "senior", label: "고령자·어르신", short: "고령자", patterns: [/고령자/, /어르신/, /65세/] },
  { id: "student", label: "대학생", short: "대학생", patterns: [/대학생/] },
  { id: "family", label: "다자녀·한부모", short: "다자녀", patterns: [/다자녀/, /한부모/] },
  { id: "lowincome", label: "주거급여·수급자", short: "수급자", patterns: [/주거급여/, /수급자/] },
  { id: "disabled", label: "장애인", short: "장애인", patterns: [/장애인/] },
];

/** 공고의 대상 계층 id 목록 — 제목·지원대상에서 낱말로만 판정한다 */
export function audiencesOf(name: string | null | undefined, target: string | null | undefined): string[] {
  const text = `${name ?? ""} ${target ?? ""}`;
  if (!text.trim()) return [];
  return AUDIENCES.filter((audience) => audience.patterns.some((pattern) => pattern.test(text))).map((a) => a.id);
}

/** 칩에 보여 줄 이름 — id → label */
export function audienceLabels(ids: string[]): string[] {
  return ids
    .map((id) => AUDIENCES.find((audience) => audience.id === id)?.short ?? "")
    .filter(Boolean);
}
