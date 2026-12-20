/**
 * 시·도 표기 — 키·표시 순서·DB 표기 변형을 한 곳에서 관리한다.
 *
 * 키(약칭)는 URL(/region/경기)·화면·DB `home_programs.region` 에 쓰고, aliases 로
 * LH 공고의 "서울특별시"·"전남광주통합특별시", 경기주택도시공사의 "안양시" 같은 표기를 받는다.
 * 수집 파이프라인(`pipeline/src/home_data/sources`)도 같은 약칭을 `region` 에 넣는다.
 *
 * "전국"은 여러 시·도에 걸친 공고(전국 단위 모집)의 지역 값이다. 지역을 고르면
 * 그 지역 공고를 먼저, 전국 공고를 뒤에 붙여 보여 준다(lib/db.ts listPrograms).
 */

/** 약칭 → DB 에 실제로 들어있을 수 있는 표기들 (첫 항목이 약칭) */
export const SIDO_ALIASES: Record<string, string[]> = {
  서울: ["서울", "서울특별시", "서울시"],
  부산: ["부산", "부산광역시"],
  대구: ["대구", "대구광역시"],
  인천: ["인천", "인천광역시"],
  광주: ["광주", "광주광역시", "전남광주통합특별시"],
  대전: ["대전", "대전광역시"],
  울산: ["울산", "울산광역시"],
  세종: ["세종", "세종특별자치시"],
  경기: ["경기", "경기도"],
  강원: ["강원", "강원도", "강원특별자치도"],
  충북: ["충북", "충청북도"],
  충남: ["충남", "충청남도"],
  전북: ["전북", "전라북도", "전북특별자치도"],
  전남: ["전남", "전라남도"],
  경북: ["경북", "경상북도"],
  경남: ["경남", "경상남도"],
  제주: ["제주", "제주도", "제주특별자치도"],
  전국: ["전국", "전국공통", "공통"],
};

/** 화면·URL 에 보이는 순서 (수도권 → 광역시 → 도 → 제주). 값은 SIDO_ALIASES 의 키와 같다 */
export const SIDO_LIST: string[] = [
  "서울", "경기", "인천", "부산", "대구", "광주", "대전",
  "울산", "세종", "강원", "충북", "충남", "전북", "전남",
  "경북", "경남", "제주",
];

/** 지역 필터의 첫 칸 — 전국 공통 자료만 보는 값 */
export const NATIONWIDE = "전국";

/** 17개 시·도 + 전국 — 셀렉터·지도·사이트맵이 쓰는 전체 목록 */
export const REGION_OPTIONS: string[] = [NATIONWIDE, ...SIDO_LIST];

export const VALID_REGIONS = new Set(Object.keys(SIDO_ALIASES));

/** 약칭 → 화면에 쓰는 정식 지역명 */
export const REGION_NAMES: Record<string, string> = {
  서울: "서울특별시",
  부산: "부산광역시",
  대구: "대구광역시",
  인천: "인천광역시",
  광주: "광주광역시",
  대전: "대전광역시",
  울산: "울산광역시",
  세종: "세종특별자치시",
  경기: "경기도",
  강원: "강원특별자치도",
  충북: "충청북도",
  충남: "충청남도",
  전북: "전북특별자치도",
  전남: "전라남도",
  경북: "경상북도",
  경남: "경상남도",
  제주: "제주특별자치도",
  전국: "전국",
};

/** 화면 표시명 — "경기" → "경기도" */
export function regionLabel(region: string | null | undefined): string {
  if (!region) return "";
  const key = normalizeSido(region);
  return key ? REGION_NAMES[key] ?? region : region;
}

/** DB 원본 표기·URL 값 → 약칭. 알 수 없는 값이면 null */
export function normalizeSido(raw: string): string | null {
  if (!raw) return null;
  if (VALID_REGIONS.has(raw)) return raw;
  for (const [short, aliases] of Object.entries(SIDO_ALIASES)) {
    if (aliases.includes(raw)) return short;
  }
  return null;
}

/** DB 조회용 — 어떤 표기로 들어와도 그 지역의 모든 표기를 돌려준다. 모르는 값이면 그 값 하나 */
export function sidoAliases(raw: string): string[] {
  const key = normalizeSido(raw);
  return key ? SIDO_ALIASES[key] : [raw];
}

/** 지역 링크 주소 — /region/경기 */
export function regionHref(region: string): string {
  return `/region/${encodeURIComponent(normalizeSido(region) ?? region)}`;
}

/**
 * 바닥글 "지역별" 링크 목록 — 글 수 많은 순 최대 limit 곳.
 *
 * "전국"(전국공통 공고)은 /region/[sido] 페이지가 없어 404가 난다(2026-12-02 수정).
 * SIDO_LIST 에 있는 17개 시·도만 링크한다 — 통계에 전국이 1위로 올라와도 빠진다.
 */
export function footerRegionLinks(
  byRegion: Record<string, number> | null | undefined,
  limit = 8,
): { name: string; key: string }[] {
  const fallback = ["서울", "경기", "부산", "인천", "대구", "대전", "광주", "제주"];
  const entries = byRegion && Object.keys(byRegion).length ? Object.entries(byRegion) : null;
  if (!entries) return fallback.map((name) => ({ name, key: name }));
  const rows = entries
    .map(([name, count]) => ({ key: normalizeSido(name), count }))
    .filter((row): row is { key: string; count: number } => Boolean(row.key) && SIDO_LIST.includes(row.key as string) && row.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, limit)
    .map((row) => ({ name: row.key, key: row.key }));
  // 통계에 전국 공고만 있어 링크가 하나도 안 남으면 빈 바닥글 대신 고정 목록을 쓴다
  return rows.length ? rows : fallback.map((name) => ({ name, key: name }));
}

/** 시군구 칸에 남는 꼬리말 — 시·군·구 이름이 아니다 (2026-12-20 lh:…1186 '대전광역시 외') */
const VAGUE_DISTRICT = /^(?:외|외\s*지역|전역|일원|일대|인근|전\s*지역)$/;

/** 시군구 표시값 — 빈 값·'외' 같은 꼬리말·'전국'은 시군구가 아니므로 숨긴다 */
export function districtLabel(value?: string | null): string | undefined {
  const text = String(value ?? "").trim();
  if (!text || text === "전국" || VAGUE_DISTRICT.test(text)) return undefined;
  return text;
}

/** 공사(공급 주체) — 카드·필터·상세가 같은 표기를 쓴다 */
export const AGENCIES = ["LH", "SH", "GH"] as const;
export type Agency = (typeof AGENCIES)[number];

export const AGENCY_NAMES: Record<string, string> = {
  LH: "한국토지주택공사",
  SH: "서울주택도시개발공사",
  GH: "경기주택도시공사",
};

export const AGENCY_COLORS: Record<string, string> = {
  LH: "#1F5C8B",
  SH: "#B85C38",
  GH: "#2F6E45",
};

/** 공사 코드 → 이름. 모르는 값은 그대로 (예: 옛 데이터의 빈 값) */
export function agencyName(agency: string | null | undefined): string {
  return agency ? AGENCY_NAMES[agency] ?? agency : "";
}
