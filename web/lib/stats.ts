/**
 * 공공임대 공고 통계 (유형별·지역별 건수) — /api/stats 와 메인 서버 렌더링이 함께 쓴다.
 */
import { fetchProgramStats } from "@/lib/db";
import { normalizeSido } from "@/lib/regions";
import { CATEGORIES } from "@/lib/constants";

export interface ProgramStats {
  total: number;
  byCategory: Record<string, number>;
  byRegion: Record<string, number>;
  byRegionByCategory: Record<string, Record<string, number>>;
}

export async function getProgramStats(): Promise<ProgramStats> {
  // home_program_stats() RPC 가 (category, region, cnt) 로 이미 집계해 반환합니다.
  const rows = await fetchProgramStats();

  let total = 0;
  const byCategory: Record<string, number> = {};
  const byRegion: Record<string, number> = {};
  const byRegionByCategory: Record<string, Record<string, number>> = {};

  CATEGORIES.forEach((cat) => {
    byCategory[cat] = 0;
    byRegionByCategory[cat] = {};
  });

  rows.forEach((row) => {
    const cnt = Number(row.cnt) || 0;
    total += cnt;

    const cat = row.category ?? "";
    const sido = row.region ? normalizeSido(row.region) : null;

    if (cat && byCategory[cat] !== undefined) byCategory[cat] += cnt;
    if (sido) byRegion[sido] = (byRegion[sido] ?? 0) + cnt;
    if (cat && sido && byRegionByCategory[cat] !== undefined) {
      byRegionByCategory[cat][sido] = (byRegionByCategory[cat][sido] ?? 0) + cnt;
    }
  });

  return { total, byCategory, byRegion, byRegionByCategory };
}
