/**
 * 공공임대 공고 통계 (유형별·지역별 건수) — /api/stats 와 메인 서버 렌더링이 함께 쓴다.
 *
 * 2026-12-13: 예전에는 DB 함수 `home_program_stats()` RPC 를 그대로 썼다. 그 함수는 마감일이 지난
 * 글까지 세고 정정공고도 병합하지 않아, 같은 날 같은 사이트에서 홈 38 · `/api/stats` 38 ·
 * `/api/programs` total 37 · records 36 · `/open` 35 가 동시에 보였다. 이제 통계도 **목록과 같은
 * 함수**(`listOpenCandidates` → 마감 지난 글 제외 + 정정공고 병합)로 세어, 어떤 화면에서도
 * 같은 수가 나온다. RPC 는 호출하지 않는다(지우지 않고 둠 — 옛 대시보드가 볼 수 있다).
 */
import { listOpenCandidates } from "@/lib/db";
import { normalizeSido } from "@/lib/regions";
import { CATEGORIES, canonicalCategory } from "@/lib/constants";

export interface ProgramStats {
  total: number;
  byCategory: Record<string, number>;
  byRegion: Record<string, number>;
  byRegionByCategory: Record<string, Record<string, number>>;
}

/**
 * (분류, 지역, 건수) 행 → 화면 통계.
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

/** 공개 목록 레코드 → 통계 — 레코드 하나가 1건이다(목록·/open 과 같은 모집단) */
export function statsFromRecords(records: { fields: { 카테고리?: string; 시도?: string } }[]): ProgramStats {
  return summarizeStats(
    records.map((record) => ({
      category: record.fields.카테고리 ?? null,
      region: record.fields.시도 ?? null,
      cnt: 1,
    })),
  );
}

export async function getProgramStats(): Promise<ProgramStats> {
  // 목록과 같은 기준(마감 지난 글 제외 + 정정공고 병합)으로 센다 — 화면·API 숫자가 갈리지 않게
  return statsFromRecords(await listOpenCandidates());
}
