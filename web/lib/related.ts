/**
 * 유사 공고 추천 — **4개 사이트가 같은 점수제**를 쓴다(2026-12-03 통일).
 *
 * 상세 하단("같은 지역·이런 공고도")과 마감 공고 상단의 대안 목록이 같은 규칙을 쓴다.
 *
 * 규칙 (home_project · biz_project 공통)
 *  - 후보: 지금 신청 가능한 공고만(`published`·`draft` 이면서 `expired` 가 아니고, 마감일이 오늘 이후 또는 상시)
 *  - 점수
 *      1) 같은 지역(시·도, 시군구까지 같으면 확실히 같은 지역) +3 · 후보가 전국 공통 사업이면 +1
 *      2) 같은 분야(카테고리) +2
 *      3) 제목·요약·대상에서 핵심 낱말이 겹칠 때마다 +2
 *      4) 마감 임박(7일 안) +1
 *  - 동점: 마감 임박순 → 인기순(조회수) → 최신(등록)순
 *  - 3건에 못 미치면 지금 신청 가능한 공고를 마감임박·인기 순으로 채워 빈칸을 만들지 않는다.
 *
 * 순수 함수만 둔다(테스트에서 바로 부른다 — tests/related.test.cjs).
 */
import { daysUntil, deadlineEnd } from "./deadline";
import { NATIONWIDE, normalizeSido } from "./regions";

/** 점수 계산에 쓰는 최소 필드 — home_programs 행에서 이만큼만 넘긴다 */
export interface RelatedCandidate {
  slug?: string | null;
  name?: string | null;
  summary?: string | null;
  target?: string | null;
  category?: string | null;
  region?: string | null;
  district?: string | null;
  apply_end?: string | null;
  deadline?: string | null;
  views?: number | null;
  created_at?: string | null;
  status?: string | null;
}

export interface RelatedQuery {
  /** 지금 보고 있는 글의 분야 */
  category?: string | null;
  /** 지금 보고 있는 글의 시·도 */
  region?: string | null;
  /** 시·군·구 — 같으면 지역 가점이 확실하다 */
  district?: string | null;
  /** 제목·요약·대상에서 찾을 낱말 */
  keywords?: string[];
  /** 지금 보고 있는 글 (slug 또는 id) — 후보에서 뺀다 */
  excludeSlug?: string | null;
  excludeId?: string | null;
  limit?: number;
  /** 테스트·재현용 오늘 날짜(YYYY-MM-DD) */
  today?: string;
}

/** 점수 가중치 — 사이트 공통 */
export const RELATED_WEIGHTS = {
  region: 3,
  nationwide: 1,
  category: 2,
  keyword: 2,
  soon: 1,
} as const;

function todayKst(now = new Date()): string {
  return new Date(now.getTime() + 9 * 3600e3).toISOString().slice(0, 10);
}

/** 마감일(YYYY-MM-DD) — apply_end 우선, 없으면 마감 문구의 마지막 날짜 */
function endOf(row: RelatedCandidate): string | null {
  return deadlineEnd(row.apply_end, row.deadline);
}

/** 남은 날 — 상시는 null */
function daysOf(row: RelatedCandidate, today: string): number | null {
  const end = endOf(row);
  if (!end) return null;
  return daysUntil(end, new Date(`${today}T00:00:00+09:00`));
}

/** 마감됐는가 — DB 상태(expired)와 날짜 둘 다 본다(이중 방어) */
export function isExpiredCandidate(row: RelatedCandidate, today = todayKst()): boolean {
  const status = (row.status ?? "").toLowerCase();
  if (status === "expired" || status === "closed") return true;
  const days = daysOf(row, today);
  return days !== null && days < 0;
}

/** 지금 신청 가능한 후보인가 — open·soon·상시 */
export function isOpenCandidate(row: RelatedCandidate, today = todayKst()): boolean {
  return !isExpiredCandidate(row, today);
}

/** 마감 임박(7일 안)인가 */
export function isSoonCandidate(row: RelatedCandidate, today = todayKst()): boolean {
  const days = daysOf(row, today);
  return days !== null && days >= 0 && days <= 7;
}

/** 같은 시·도(또는 같은 시·군·구)인가 */
export function sameRegion(row: RelatedCandidate, query: RelatedQuery): boolean {
  const rowSido = row.region ? normalizeSido(row.region) : null;
  const querySido = query.region ? normalizeSido(query.region) : null;
  if (!rowSido || !querySido) return false;
  if (rowSido === NATIONWIDE || querySido === NATIONWIDE) return false; // 전국은 따로 가점
  if (rowSido !== querySido) return false;
  const rowDistrict = (row.district ?? "").trim();
  const queryDistrict = (query.district ?? "").trim();
  // 시군구가 둘 다 있으면 시군구까지 맞아야 같은 지역으로 본다 (같은 시·도 다른 구는 분야·낱말로만 겨룬다)
  if (rowDistrict && queryDistrict) return rowDistrict === queryDistrict;
  return true;
}

function isNationwide(row: RelatedCandidate): boolean {
  return !!row.region && normalizeSido(row.region) === NATIONWIDE;
}

/** 공고 하나의 점수 — 화면·테스트가 같은 숫자를 본다 */
export function scoreRelated(row: RelatedCandidate, query: RelatedQuery = {}, today = query.today ?? todayKst()): number {
  const keywords = (query.keywords ?? []).map((word) => word.trim().toLowerCase()).filter(Boolean);
  const haystack = `${row.name ?? ""} ${row.summary ?? ""} ${row.target ?? ""}`.toLowerCase();
  let score = 0;
  if (query.region) {
    if (sameRegion(row, query)) score += RELATED_WEIGHTS.region;
    else if (isNationwide(row)) score += RELATED_WEIGHTS.nationwide;
  }
  if (query.category && row.category && row.category === query.category) score += RELATED_WEIGHTS.category;
  for (const word of keywords) {
    if (haystack.includes(word)) score += RELATED_WEIGHTS.keyword;
  }
  if (isSoonCandidate(row, today)) score += RELATED_WEIGHTS.soon;
  return score;
}

/** 동점 정렬 — 마감 임박(날짜 있는 것 먼저, 가까운 순) → 인기(조회수) → 최신(등록) */
function compareCandidates(a: RelatedCandidate, b: RelatedCandidate): number {
  const endA = endOf(a) ?? "9999-12-31";
  const endB = endOf(b) ?? "9999-12-31";
  if (endA !== endB) return endA.localeCompare(endB);
  const views = (b.views ?? 0) - (a.views ?? 0);
  if (views !== 0) return views;
  const createdA = (a.created_at ?? "").slice(0, 10);
  const createdB = (b.created_at ?? "").slice(0, 10);
  if (createdA !== createdB) return createdB.localeCompare(createdA);
  return 0;
}

/**
 * 후보를 점수·동점 규칙으로 **전부** 줄 세운다 — 점수 0인 공고는 맨 뒤(마감임박·인기 순)로 간다.
 * 화면은 앞에서 자르고, 상세의 "같은 지역"·"이런 공고도" 는 한 번 줄 세워 두 묶음으로 나눠 쓴다.
 */
export function rankRelated<T extends RelatedCandidate>(
  rows: T[],
  query: RelatedQuery = {},
): { row: T; score: number }[] {
  const today = query.today ?? todayKst();
  const seen = new Set<string>();
  const candidates = rows
    .filter((row) => (query.excludeSlug ? row.slug !== query.excludeSlug : true))
    .filter((row) => isOpenCandidate(row, today))
    .filter((row) => {
      const key = row.slug ?? row.name ?? "";
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  return candidates
    .map((row) => ({ row, score: scoreRelated(row, query, today) }))
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : compareCandidates(a.row, b.row)));
}

/**
 * 유사 공고 고르기 — 점수 높은 순. 점수가 0인 공고는 **모자란 자리를 채우는 데만** 쓴다(최소 limit 보장).
 */
export function pickRelated<T extends RelatedCandidate>(rows: T[], query: RelatedQuery = {}): T[] {
  const limit = Math.max(1, Math.min(query.limit ?? 3, 8));
  return rankRelated(rows, query).slice(0, limit).map((item) => item.row);
}

/** 제목에서 핵심 낱말 — 두 글자 이상, 흔한 말(공고·모집·지원…)은 뺀다. 최대 6개 */
const TITLE_STOPWORDS = new Set([
  "공고", "모집", "지원", "사업", "안내", "선정", "결과", "변경", "연장", "추가", "재공고",
  "년", "월", "일", "차", "및", "위한", "대한", "관련", "신청", "접수", "대상", "참여",
]);

export function keywordsFromText(text: string | null | undefined, max = 6): string[] {
  if (!text) return [];
  const words = text
    .replace(/[()[\]{}<>「」『』"'’“”·,./|:+\-–—]/g, " ")
    .split(/\s+/)
    .map((word) => word.trim())
    .filter((word) => word.length >= 2 && !TITLE_STOPWORDS.has(word) && !/^\d+$/.test(word));
  return Array.from(new Set(words)).slice(0, max);
}
