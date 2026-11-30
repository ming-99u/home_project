/**
 * 메인 목록 조회 조건 — 서버(첫 렌더링)와 브라우저(필터 변경)가 똑같은 문자열을 만들어야
 * 브라우저가 서버에서 받은 첫 목록을 다시 불러오지 않는다.
 */
export const HOME_PAGE_SIZE = 12;

export interface HomeFilter {
  category: string;
  query: string;
  sort: string;
  region: string;
  offset: string;
  /** 공사 (LH/SH/GH) — 비면 전체 */
  agency?: string;
}

export function homeFilterKey(f: HomeFilter): string {
  const p = new URLSearchParams({ cat: f.category, q: f.query, sort: f.sort, pageSize: String(HOME_PAGE_SIZE), common: "1" });
  if (f.region) p.set("region", f.region);
  if (f.offset) p.set("offset", f.offset);
  if (f.agency) p.set("agency", f.agency);
  return p.toString();
}
