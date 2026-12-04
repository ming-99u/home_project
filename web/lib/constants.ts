/**
 * 공통 상수 (공급 유형, 색상 등)
 *
 * 공급 유형 값은 DB `home_programs.category` 와 같다. 수집 파이프라인
 * (`pipeline/src/home_data/normalize.py`)도 같은 낱말을 넣는다.
 */

export const CATEGORIES = [
  "행복주택",
  "국민임대",
  "영구임대",
  "매입·전세임대",
  "장기전세·안심주택",
  "신혼희망타운",
] as const;

export type Category = (typeof CATEGORIES)[number];

/**
 * 공사가 준 분류 이름이 6종과 다를 때 — 파이프라인(`pipeline/src/home_data/normalize.py` 의
 * CATEGORY_ALIASES)과 같은 표. 수집이 고쳐지기 전에 저장된 글도 같은 탭·같은 건수로 보이게 한다.
 *
 * 탭에 없는 분류로 들어간 글은 전체 목록에만 보이고 유형 건수에서는 빠져
 * "카테고리 합 31 vs 공고 35건" 같은 숫자 불일치를 만들었다(2026-12-04 이용자 체험 보고서).
 */
export const CATEGORY_ALIASES: Record<string, string> = {
  매입임대: "매입·전세임대",
  전세임대: "매입·전세임대",
  공공임대: "국민임대",
  통합공공임대: "국민임대",
};

/** 분류 이름을 6종 중 하나로 — 모르는 이름이면 "" */
export function canonicalCategory(value: string | null | undefined): string {
  const text = (value ?? "").trim();
  if ((CATEGORIES as readonly string[]).includes(text)) return text;
  return CATEGORY_ALIASES[text] ?? "";
}

/** DB에서 그 분류로 저장된 값들(정식 이름 + 옛 이름) — 필터·통계가 함께 본다 */
export function categoryDbValues(category: string): string[] {
  const canonical = canonicalCategory(category) || category;
  return [canonical, ...Object.entries(CATEGORY_ALIASES).filter(([, value]) => value === canonical).map(([alias]) => alias)];
}

/** 6종 + 옛 이름 전체 — 이 목록에 없는 분류는 화면(목록·통계)에 내보내지 않는다 */
export const DB_CATEGORY_VALUES: string[] = [...CATEGORIES, ...Object.keys(CATEGORY_ALIASES)];

/** DB 값과 화면 이름이 다른 분류 — 표시명은 여기서만 바꾼다 (탭·카드·상세·분류 페이지가 모두 이걸 쓴다) */
export const CATEGORY_LABELS: Record<string, string> = {};

/** 분류의 화면 표시명. 모르는 값은 그대로 */
export function categoryLabel(category: string | null | undefined): string {
  return category ? (CATEGORY_LABELS[category] ?? category) : "";
}

/** 웜 뉴트럴 배경 위에서 명도가 고르게 읽히도록 맞춘 유형 색 */
export const CATEGORY_COLORS: Record<string, string> = {
  "행복주택": "#2F6E5A",
  "국민임대": "#3B7392",
  "영구임대": "#75478C",
  "매입·전세임대": "#B07B1E",
  "장기전세·안심주택": "#B84A63",
  "신혼희망타운": "#7A6656",
  "기타": "#6B655D",
};

/** 색·아이콘이 없는 값이 와도 카드가 깨지지 않게 */
export const DEFAULT_CATEGORY = "행복주택";

/** 전체 포함 카테고리 목록 (UI 탭용) */
export const ALL_CATEGORIES = [
  { name: "전체", color: "#6B655D" },
  { name: "행복주택", color: CATEGORY_COLORS["행복주택"] },
  { name: "국민임대", color: CATEGORY_COLORS["국민임대"] },
  { name: "영구임대", color: CATEGORY_COLORS["영구임대"] },
  { name: "매입·전세임대", color: CATEGORY_COLORS["매입·전세임대"] },
  { name: "장기전세·안심주택", color: CATEGORY_COLORS["장기전세·안심주택"] },
  { name: "신혼희망타운", color: CATEGORY_COLORS["신혼희망타운"] },
] as const;

/** 날짜 형식 검사 정규식 */
export const DATE_FORMAT_REGEX = /^\d{4}-\d{2}-\d{2}$/;
