/**
 * 공공임대 공고 통계 (유형별·지역별 건수) — /api/stats 와 메인 서버 렌더링이 함께 쓴다.
 */
import { fetchProgramStats } from "@/lib/db";
import { normalizeSido } from "@/lib/regions";
import { CATEGORIES, canonicalCategory } from "@/lib/constants";

export interface ProgramStats {
  total: number;
  byCategory: Record<string, number>;
  byRegion: Record<string, number>;
  byRegionByCategory: Record<string, Record<string, number>>;
}

/**
 * RPC 집계 행((category, region, cnt)) → 화면 통계.
 *
 * - 옛 분류 이름(매입임대·전세임대·공공임대·통합공공임대)은 6종으로 맞춘 뒤 센다.
 *   수집이 고쳐지기 전에 저장된 글도 같은 탭에서 보이고, 탭 건수와 전체 건수가 어긋나지 않는다.
 * - 6종에 들어가지 않는 분류(복리시설 안내 등)는 목록에도 내보내지 않으므로 통계에서도 뺀다.
 * - total 은 **탭 건수의 합**이다. 예전에는 원본 행 합계라서 '카테고리 합 31 vs 공고 35건'처럼
 *   같은 화면의 두 숫자가 달랐다(2026-12-04 이용자 체험 보고서).
 */
export function summarizeStats(rows: { category: string | null; region: string | null; cnt: number }[]): ProgramStats {
  const byCategory: Record<string, number> = {};
  const byRegion: Record<string, number> = {};
  const byRegionByCategory: Record<string, Record<string, number>> = {};

  CATEGORIES.forEach((cat) => {
    byCategory[cat] = 0;
    byRegionByCategory[cat] = {};
  });

  rows.forEach((row) => {
    const cnt = Number(row.cnt) || 0;
    const cat = canonicalCategory(row.category);
    if (!cat) return;

    const sido = row.region ? normalizeSido(row.region) : null;

    if (byCategory[cat] !== undefined) byCategory[cat] += cnt;
    if (sido) byRegion[sido] = (byRegion[sido] ?? 0) + cnt;
    if (sido && byRegionByCategory[cat] !== undefined) {
      byRegionByCategory[cat][sido] = (byRegionByCategory[cat][sido] ?? 0) + cnt;
    }
  });

  const total = Object.values(byCategory).reduce((sum, value) => sum + value, 0);
  return { total, byCategory, byRegion, byRegionByCategory };
}

export async function getProgramStats(): Promise<ProgramStats> {
  // home_program_stats() RPC 가 (category, region, cnt) 로 이미 집계해 반환합니다.
  return summarizeStats(await fetchProgramStats());
}
