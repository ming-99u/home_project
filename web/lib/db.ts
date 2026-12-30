/**
 * Supabase 데이터 접근 계층
 *
 * DB는 영문 컬럼(home_programs / home_blog_posts / home_members / home_alert_settings)을 쓰고,
 * UI 컴포넌트는 아직 Airtable 시절의 한글 키({ id, fields: { 사업명 ... } })를 기대합니다.
 * 그 간극을 이 파일의 매퍼가 흡수합니다. UI를 영문 키로 정리하면 매퍼만 걷어내면 됩니다.
 */
import { cardSummary } from "./card-summary";
import { collapseAmendments, groupHeads, supersededBy } from "./amendments";
import { db, publicDb, sanitizeSearchTerm, PUBLIC_REVALIDATE } from "./supabase";
import { countReviewsByProgram } from "./community";
import { countFieldTips } from "./reviews";
import { DETAIL_STATUS, VISIBLE_STATUS } from "./program-status";
import { districtLabel, normalizeSido, sidoAliases } from "./regions";
import { DB_CATEGORY_VALUES, canonicalCategory, categoryDbValues } from "./constants";
import { daysUntil, deadlineEnd, isPastEnd, kstDate } from "./deadline";
import { keywordsFromText, rankRelated, sameRegion } from "./related";
import { dropTransitionExampleTerms, rentGuideContext, rentalLine, stripTransitionExampleLead } from "./rental-terms";
import { MAX_PROGRAM_PAGE_SIZE } from "./program-page";

// 어떤 상태를 보여 주는지는 lib/program-status.ts 가 정한다. 마감 정리가 내린 글(status='expired')은
// VISIBLE_STATUS 에 없으므로 목록·검색·추천·비교·사이트맵에서 자동으로 빠진다.
export { EXPIRED_STATUS, VISIBLE_STATUS, isExpired } from "./program-status";

/** 오늘(한국) YYYY-MM-DD — 날짜로 마감을 한 번 더 거르는 쿼리(이중 방어)와 D-day 계산에 쓴다 */
function kstToday(): string {
  return new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
}

// ── DB 로우 타입 ────────────────────────────────────────────

export interface ProgramRow {
  id: string;
  name: string;
  category: string | null;
  target: string | null;
  amount: string | null;
  apply_method: string | null;
  deadline: string | null;
  url: string | null;
  content_html: string | null;
  /** 상세 해설 (lib/program-guide.ts 로 걸러서 쓴다) */
  guide?: unknown;
  status: string | null;
  region: string | null;
  district: string | null;
  slug: string | null;
  created_at?: string;
  // MCP(gov-data) 2차 가공 필드 — 옛 데이터에는 없음
  summary?: string | null;
  source?: string | null;
  /** 공사 코드 — LH / SH / GH (카드 배지·공사 필터) */
  provider_name?: string | null;
  managing_agency?: string | null;
  /** 단지명 (예: 안양냉천 행복주택) */
  complex_name?: string | null;
  /** 수집·가공 부가 정보 — 정정공고 승계(extra.superseded_by) 등 (pipeline 006) */
  extra?: unknown;
  /** 임대보증금·월임대료 범위(원) — 카드·상세가 금액을 숫자로도 쓴다 */
  deposit_min?: number | null;
  deposit_max?: number | null;
  rent_min?: number | null;
  rent_max?: number | null;
  contact?: string | null;
  /** 지원 유형 — "현금지급 / 년", "프로그램/서비스(서비스) / 년", "시설ㆍ공간ㆍ보육" 등 출처 표기 */
  benefit_type?: string | null;
  collected_at?: string | null;
  source_updated_at?: string | null;
  /** 2차 가공 반영 시각 — 확인일(dateModified)은 collected_at 과 이 값 중 늦은 쪽 */
  refined_at?: string | null;
  apply_start?: string | null;
  apply_end?: string | null;
  /** 출처 포털 등록일 (YYYY-MM-DD 문자열) */
  registered_at?: string | null;
  /** 마감 정리가 글을 내린 시각 (migration 023, status='expired' 일 때만 값이 있다) */
  deleted_at?: string | null;
  // 상세 페이지 인터랙티브 칸 (migration 022) — 컬럼이 없는 DB 에서는 그냥 undefined 다
  /** 함정·탈락 사유 TOP 3 [{title, detail}] */
  pitfalls?: unknown;
  /** 전년 대비 바뀐 기준 [{item, before, after, note?}] */
  year_changes?: unknown;
  /** 자가진단 문항 (예/아니오) */
  self_check_items?: unknown;
  /** 서류 준비 체크리스트 */
  checklist_docs?: unknown;
  // 자격 요건(elig_*) — 2차 가공이 원문에서 뽑은 값. 자가진단 문항 fallback 에 쓴다
  elig_age_min?: number | null;
  elig_age_max?: number | null;
  elig_income_max?: number | null;
  elig_household_min?: number | null;
  elig_household_max?: number | null;
  elig_regions?: string[] | null;
  elig_requires?: string[] | null;
}

export interface BlogPostRow {
  id: string;
  title: string | null;
  slug: string | null;
  content_html: string | null;
  meta_description: string | null;
  category: string | null;
  amount: string | null;
  target: string | null;
  url: string | null;
  status: string | null;
  blogger_url: string | null;
  program_id: string | null;
  published_at: string | null;
}

// ── UI 어댑터 (영문 로우 → 한글 fields) ──────────────────────

export interface ProgramRecord {
  id: string;
  fields: {
    사업명: string;
    카테고리: string;
    지원대상: string;
    지원금액: string;
    요약?: string;
    신청방법?: string;
    마감일?: string;
    공식URL?: string;
    슬러그?: string;
    시도?: string;
    시군구?: string;
    /** 공사 코드 (LH/SH/GH) */
    공사?: string;
    /** 단지명 */
    단지?: string;
    /** 임대보증금(원, 최소) · 월임대료(원, 최소) */
    보증금?: number | null;
    월세?: number | null;
    본문HTML?: string;
    발행상태?: string;
  };
  /** 접수 시작일(YYYY-MM-DD) — 빈 글은 없다. 목록 API 가 `applyStart` 로 그대로 싣는다 (2026-12-14) */
  applyStart?: string;
  /** 접수 마감일(YYYY-MM-DD) — 목록 API 의 `applyEnd` (2026-12-15) */
  applyEnd?: string;
  /** 공개된 후기 수 — 회원 후기 + 블로그를 읽고 다시 쓴 현장 후기. 목록 카드의 `후기 N` 배지 (0 이면 배지를 숨긴다) */
  reviewCount?: number;
}

/**
 * 카드 배지용 후기 수 — 회원 후기(lib/community.ts) + 현장 후기(lib/reviews.ts)를 id 별로 더한 값.
 *
 * 서버 렌더(`withReviewCounts`)와 브라우저 실시간 조회(`/api/community/counts`)가 **같은 규칙**을 쓰도록
 * 한곳에 모은다. 둘이 다른 규칙으로 세면 화면이 열리자마자 배지 숫자가 튄다.
 *
 * opts.revalidate — 서버 렌더는 PUBLIC_REVALIDATE(배포 전까지), 실시간 조회는 0(캐시 없음).
 * 집계가 실패해도 예외를 던지지 않는다(그 id 는 0).
 */
export async function countCardReviews(
  programIds: string[],
  opts: { revalidate?: number } = {},
): Promise<Record<string, number>> {
  const ids = Array.from(new Set(programIds.filter(Boolean))).slice(0, 100);
  if (!ids.length) return {};
  const [member, field] = await Promise.all([
    countReviewsByProgram(ids, opts).catch(() => ({} as Record<string, number>)),
    countFieldTips(ids, opts).catch(() => ({} as Record<string, number>)),
  ]);
  const counts: Record<string, number> = {};
  for (const id of ids) counts[id] = (member[id] ?? 0) + (field[id] ?? 0);
  return counts;
}

/**
 * 카드 목록에 후기 수를 붙인다 — 지원사업 id 를 모아 **한 번씩** 센다(countCardReviews).
 * 집계가 실패해도 목록은 그대로 돌려준다 (배지만 빠지고 화면은 뜬다).
 *
 * 화면은 배포 때 만들어지므로(revalidate = false) 여기 후기 수는 그 뒤로 낡는다. 카드 배지는
 * components/ReviewBadge.tsx 가 /api/community/counts 로 숫자만 다시 받아 덮는다.
 */
async function withReviewCounts<T extends { id: string }>(records: T[]): Promise<T[]> {
  if (!records.length) return records;
  const counts = await countCardReviews(records.map((r) => r.id), { revalidate: PUBLIC_REVALIDATE });
  return records.map((r) => ({ ...r, reviewCount: counts[r.id] ?? 0 }));
}

/**
 * 개인이 신청할 수 없는 공고(기업체 기숙사·기업 전용) — 목록·지역·분야·사이트맵·llms 에서 뺀다.
 *
 * 2026-12-09: 연천BIX 경기행복주택 기업체 기숙사(gh:811)가 개인용 /open '지금 신청 가능'에 섞였다.
 * 수집 단계(pipeline normalize.is_non_residential)에서도 거르지만, 이미 DB 에 들어간 글은
 * 화면 쿼리에서 한 번 더 거른다. "기숙사형 청년주택"은 개인이 신청하는 유형이라 통째로 거르지 않는다.
 */
const ENTERPRISE_ONLY_TITLE = ["기업체 기숙사", "기업체기숙사", "기업전용", "기업 전용", "기업 신청", "기업신청"];

function dropEnterpriseOnly<Q extends { not: (column: string, operator: string, value: string) => Q }>(query: Q): Q {
  return ENTERPRISE_ONLY_TITLE.reduce((q, word) => q.not("name", "ilike", `%${word}%`), query);
}

/**
 * 개인이 신청할 수 없는 공고인가 — 목록에서 빼는 것과 같은 기준으로 상세도 색인하지 않는다 (2026-12-14).
 * 목록·사이트맵·llms 에는 없는데 검색 결과에만 남으면, 눌러도 신청할 수 없는 화면이 노출된다(gh:811).
 */
export function isEnterpriseOnlyTitle(name?: string | null): boolean {
  const text = String(name ?? "");
  return ENTERPRISE_ONLY_TITLE.some((word) => text.includes(word));
}

export function toProgramRecord(row: ProgramRow): ProgramRecord {
  // 2026-12-20 lh:…1154·1186 — 보증금 100·200만원 + 월 15,000원(전환 예시) 조합이면 월세를 비운다.
  // 2026-12-21 lh:…1150 — 숫자 조합과 겹치는 월세(60만원+15,000원)는 해설 문맥의 전환 예시 문장으로 가른다.
  const transitionContext = rentGuideContext(row.guide);
  const terms = dropTransitionExampleTerms(
    {
      depositMin: row.deposit_min,
      depositMax: row.deposit_max,
      rentMin: row.rent_min,
      rentMax: row.rent_max,
    },
    { context: transitionContext },
  );
  return {
    id: row.id,
    // 접수 기간은 fields(화면 어댑터) 밖에 둔다 — 화면이 쓰는 한글 칸과 섞지 않고 API 가 이름 그대로 싣는다
    ...(row.apply_start ? { applyStart: row.apply_start } : {}),
    ...(row.apply_end ? { applyEnd: row.apply_end } : {}),
    fields: {
      사업명: row.name ?? "",
      카테고리: row.category ?? "",
      지원대상: row.target ?? "",
      // 금액 칸이 비어도 숫자(보증금·월세)가 있으면 카드에 그 값을 적는다 — 2026-12-06 라이브
      // (`lh:2015122300021166` 은 amount 가 빈칸인데 보증금·월세 숫자가 있어 카드가 금액을 못 보여 줬다)
      지원금액: (row.amount ?? "") || rentalLine(terms),
      요약: cardSummary(row.summary, row.target) || undefined,
      신청방법: row.apply_method ?? undefined,
      마감일: row.deadline ?? undefined,
      공식URL: row.url ?? undefined,
      슬러그: row.slug ?? undefined,
      시도: row.region ?? undefined,
      // 2026-12-20 lh:…1186 — LH 목록의 `대전광역시 외` 에서 남은 시군구 '외' 는 시군구가 아니다
      시군구: districtLabel(row.district),
      공사: row.provider_name ?? undefined,
      단지: row.complex_name ?? undefined,
      보증금: terms.depositMin ?? undefined,
      월세: terms.rentMin ?? undefined,
      본문HTML:
        stripTransitionExampleLead(row.content_html, {
          category: row.category,
          hasTerms: !!(row.deposit_min || row.deposit_max || row.rent_min || row.rent_max),
        }) ?? undefined,
      발행상태: row.status ?? undefined,
    },
  };
}

/**
 * 검색 대상 필드.
 * 사업명·지원대상만 보면 "서울", "창업" 같은 자연스러운 검색어가 걸리지 않는다.
 * 지역·카테고리·신청방법까지 넓혀 체감 적중률을 올린다.
 */
// summary: 카드에 보이는 한 줄 요약 — 흔히 부르는 이름이 여기 있다 ("구직급여(실업급여)")
const SEARCH_FIELDS = ["name", "summary", "target", "category", "region", "district", "apply_method"];

/** 검색어를 낱말로 분해. 너무 많으면 쿼리가 길어지므로 4개까지만 쓴다. */
function searchTerms(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/\s+/)
    .map((t) => sanitizeSearchTerm(t))
    .filter((t) => t.length > 0)
    .slice(0, 4);
}

const PROGRAM_LIST_COLUMNS =
  "id,name,category,target,amount,summary,apply_method,deadline,url,slug,region,district,status,provider_name,complex_name,deposit_min,deposit_max,rent_min,rent_max,apply_start,apply_end";

// ── home_programs 조회 ───────────────────────────────────────────

export interface ListProgramsParams {
  includeCommon?: boolean;
  cat?: string | null;
  /** 공사 코드 — LH / SH / GH. 비면 전체 */
  agency?: string | null;
  q?: string | null;
  region?: string | null;
  sigungu?: string | null;
  sort?: string | null;
  pageSize?: number;
  /** 시작 행 인덱스(문자열). 응답의 offset을 그대로 되돌려주면 됩니다. */
  offset?: string | null;
  /** 조건에 맞는 전체 건수(total)를 함께 셀지 — 공개 API 만 켠다(화면은 안 쓴다). 2026-12-12 */
  withTotal?: boolean;
}

/** 조건에 맞는 공개 글 수 — 정정공고 합치기·마감 문구 재확인 전의 후보 수 */
export interface ProgramPage {
  records: ProgramRecord[];
  /** 다음 장 시작 위치 — 더 없으면 없다 */
  offset?: string;
  /** 조건에 맞는 전체 건수 (withTotal 일 때만) */
  total?: number;
  /** 이번에 돌려준 최대 건수 */
  limit?: number;
}

/** Airtable 응답과 동일한 { records, offset } 형태를 유지합니다. */
export async function listPrograms(params: ListProgramsParams): Promise<ProgramPage> {
  const pageSize = Math.max(1, Math.min(params.pageSize ?? 30, MAX_PROGRAM_PAGE_SIZE));
  const from = Math.max(parseInt(params.offset || "0", 10) || 0, 0);

  // 공통 조건 — 분야·검색어. (검색: 공백으로 나눈 낱말을 모두 만족(AND), 낱말 하나는 아래 필드 중 어디에 있어도 됨(OR).
  //   "서울 청년" → (서울이 어딘가에) AND (청년이 어딘가에). supabase-js 의 .or() 를 여러 번 부르면 서로 AND 로 묶인다.)
  const today = kstToday();
  const base = () => {
    let q = publicDb().from("home_programs").select(PROGRAM_LIST_COLUMNS).in("status", VISIBLE_STATUS);
    // 이중 방어 — 마감 정리(status='expired')가 하루 늦어도 마감일이 지난 글은 목록에 내보내지 않는다
    q = q.or(`apply_end.gte.${today},apply_end.is.null`);
    // 6종에 들어가지 않는 분류는 목록·건수 어디에도 내보내지 않는다 (탭 건수 합 = 전체 건수).
    // 분야를 고르면 그 분야의 정식 이름 + 옛 이름(매입임대·공공임대 등)을 함께 본다.
    q = q.in("category", params.cat ? categoryDbValues(params.cat) : DB_CATEGORY_VALUES);
    if (params.agency) q = q.eq("provider_name", params.agency);
    for (const term of searchTerms(params.q)) {
      q = q.or(SEARCH_FIELDS.map((f) => `${f}.ilike.%${term}%`).join(","));
    }
    return dropEnterpriseOnly(q);
  };
  // 정렬 — 기본은 마감임박순(2026-12-03 통일): 마감일 오름차순, 마감 없는(상시) 건은 뒤, 같은 날은 최신.
  //        최신순=등록일, 인기순=조회수(views, home_programs 에 있는 컬럼).
  const ordered = <Q extends { order: (c: string, o: { ascending: boolean; nullsFirst?: boolean }) => Q }>(q: Q): Q => {
    if (params.sort === "views") return q.order("views", { ascending: false }).order("created_at", { ascending: false });
    if (params.sort === "latest") return q.order("created_at", { ascending: false });
    return q.order("apply_end", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false });
  };

  let rows: ProgramRow[];
  if (params.includeCommon && params.region) {
    // 지역을 고른 목적은 "우리 동네 것부터" — 지역 전용을 먼저, 전국 공통을 그 뒤에 묶어서 한 목록으로 페이지를 넘긴다.
    // (한 쿼리의 .or() 로는 그룹 순서를 보장할 수 없어 두 번 조회해 이어 붙인다)
    // 지역을 고른 목적은 "우리 동네 것부터" — 그 지역 공고를 먼저, 전국 공고를 그 뒤에 이어 붙인다.
    const localOf = <Q extends { in: (c: string, v: string[]) => Q }>(q: Q): Q =>
      q.in("region", sidoAliases(params.region!));
    // 지역 전용 건수 — 전국 공통 쿼리의 시작 위치(offset)를 맞추는 데 쓴다 (같은 분야·검색 조건)
    let countQ = publicDb().from("home_programs").select("id", { count: "exact", head: true }).in("status", VISIBLE_STATUS);
    countQ = countQ.or(`apply_end.gte.${today},apply_end.is.null`);
    countQ = countQ.in("category", params.cat ? categoryDbValues(params.cat) : DB_CATEGORY_VALUES);
    if (params.agency) countQ = countQ.eq("provider_name", params.agency);
    for (const term of searchTerms(params.q)) countQ = countQ.or(SEARCH_FIELDS.map((f) => `${f}.ilike.%${term}%`).join(","));
    countQ = dropEnterpriseOnly(countQ);
    const { count, error: countError } = await localOf(countQ);
    if (countError) throw new Error(`home_programs 건수 조회 실패: ${countError.message}`);
    const localTotal = count ?? 0;

    const want = pageSize + 1; // 다음 페이지 존재 여부용 1건 더
    const local: ProgramRow[] = from < localTotal
      ? (((await ordered(localOf(base())).range(from, from + want - 1)).data ?? []) as unknown as ProgramRow[])
      : [];
    const remaining = want - local.length;
    let common: ProgramRow[] = [];
    if (remaining > 0) {
      const cFrom = Math.max(0, from - localTotal);
      const { data, error } = await ordered(base().eq("region", "전국")).range(cFrom, cFrom + remaining - 1);
      if (error) throw new Error(`home_programs 조회 실패: ${error.message}`);
      common = (data ?? []) as unknown as ProgramRow[];
    }
    rows = [...local, ...common];
  } else {
    let query = base();
    if (params.region) query = query.in("region", sidoAliases(params.region));
    const { data, error } = await ordered(query).range(from, from + pageSize);
    if (error) throw new Error(`home_programs 조회 실패: ${error.message}`);
    rows = (data ?? []) as unknown as ProgramRow[];
  }

  const hasNext = rows.length > pageSize;
  const page = hasNext ? rows.slice(0, pageSize) : rows;

  // 날짜 이중 확인 — 상태값과 별개로, 마감 문구에만 지난 날짜가 있는 공고를 목록에서 뺀다(2026-12-07)
  const openPage = page.filter((row) => !isPastEnd(row.apply_end, row.deadline));
  const result: ProgramPage = {
    // 정정공고가 같은 단지로 두 줄 뜨지 않게 한 장으로 합친다 (lib/amendments.ts)
    records: await withReviewCounts(collapseAmendments(openPage.map(toProgramRecord))),
  };
  if (hasNext) result.offset = String(from + pageSize);
  // 총계는 API 만 — 에이전트가 30건에서 멈추지 않게(2026-12-12). 화면은 이 쿼리를 하지 않는다.
  //
  // 2026-12-13: 총계를 `head:true` count 로 따로 세고 있었는데, 그 값은 ① 마감일이 지난 글을 넣고
  //  ② 정정공고를 병합하지 않아 records·홈·/open 과 달랐다(같은 날 38 / 37 / 36 / 35). 에이전트는
  //  어느 숫자를 인용해도 틀리는 샘이다. 그래서 총계를 **records 와 같은 기준**(마감 지난 글 제외 +
  //  정정공고 병합)으로 섬다. 한 장에 다 들어왔으면 다시 묻지 않고, 아니면 전량을 한 번 받아 센다
  //  (공개 글은 수십 건 — 한 장 상한 200 안이다).
  if (params.withTotal) {
    result.total =
      from === 0 && !hasNext
        ? result.records.length
        : (await listPrograms({ ...params, pageSize: MAX_PROGRAM_PAGE_SIZE, offset: "0", withTotal: false })).records.length;
    result.limit = pageSize;
  }
  return result;
}

/**
 * 공개 목록의 **한 기준** — 마감 지난 글 제외 + 정정공고 병합 (2026-12-13).
 *
 * 홈 히어로·`/api/stats`·`/api/programs` 의 `total`·`/open` 이 모두 이 수를 쓴다. 예전에는
 * stats RPC 가 마감 지난 글까지 세고 정정공고도 병합하지 않아, 같은 날 같은 사이트에서
 * 38 / 37 / 36 / 35 네 숫자가 동시에 보였다. 목록을 만드는 함수(listPrograms)를 그대로 쓰므로
 * 화면과 숫자가 갈릴 수 없다.
 *
 * 공개 글은 수십 건이라 한 장(상한 200)에 다 들어온다 — 넘어서면 환경이 늘어난 것이니
 * `program-page` 의 상한과 같이 올려야 한다.
 */
export async function listOpenCandidates(
  params: Omit<ListProgramsParams, "pageSize" | "offset" | "withTotal"> = {},
): Promise<ProgramRecord[]> {
  const page = await listPrograms({ ...params, pageSize: MAX_PROGRAM_PAGE_SIZE, offset: "0" });
  return page.records;
}

/**
 * 상세 화면이 쓰는 칸 — ProgramRow 의 칸 그대로다(칸을 더하면 여기도 더한다).
 * `*` 로 읽지 않는다: attachment_text(공고문 원문 전문, 글마다 수십만 자)는 AI 2차 가공만 읽고 화면은 쓰지 않는다.
 */
const PROGRAM_DETAIL_COLUMNS =
  `${PROGRAM_LIST_COLUMNS},content_html,guide,created_at,source,managing_agency,extra,contact,benefit_type,` +
  // refined_at — '정보 확인일'은 수집(collected_at)과 2차 가공(refined_at) 중 늦은 쪽이다.
  //   이 칸을 빼 두어 화면이 collected_at 만 보았고, 내용이 그대로라 'unchanged' 로 빠진 글은
  //   오늘 다시 훑어도 전날 날짜가 찍혔다(2026-12-11 lh:…1191·…0974).
  "refined_at,collected_at,source_updated_at,apply_start,apply_end,registered_at,deleted_at," +
  "pitfalls,year_changes,self_check_items,checklist_docs," +
  "elig_age_min,elig_age_max,elig_income_max,elig_household_min,elig_household_max,elig_regions,elig_requires";

export async function findProgramBySlug(
  slug: string,
  statuses: string[] = VISIBLE_STATUS
): Promise<ProgramRow | null> {
  const read = (columns: string) =>
    publicDb().from("home_programs").select(columns).eq("slug", slug).in("status", statuses).limit(1).maybeSingle();
  let { data, error } = await read(PROGRAM_DETAIL_COLUMNS);
  // 칸이 아직 없는 DB(뒤에 더한 마이그레이션 전)에서는 예전처럼 전체를 읽는다 — 상세가 깨지지 않게
  if (error) ({ data, error } = await read("*"));
  if (error) throw new Error(`home_programs 조회 실패: ${error.message}`);
  return (data as ProgramRow | null) ?? null;
}

/**
 * 상세 페이지용 — 마감으로 내려간 글(status='expired')도 함께 읽는다.
 * 내려간 글은 목록·검색에서 빠지지만 주소는 남아, 이 함수로 읽어 "마감된 지원사업" 안내를 보여 준다.
 * 행 자체가 지워진 뒤(유예 30일 경과)는 null → 404.
 */
export async function findProgramForDetail(slug: string): Promise<ProgramRow | null> {
  return findProgramBySlug(slug, DETAIL_STATUS);
}

// ── 지역 허브·새 소식 허브 (5분 캐시 publicDb) ───────────────────

const HUB_COLUMNS = `${PROGRAM_LIST_COLUMNS},apply_end,registered_at,created_at`;
type HubRow = ProgramRow & { apply_end?: string | null; created_at?: string | null };

/** 마감이 가까운 순 — 날짜가 있는 사업 먼저, 상시·날짜 없음은 뒤로 */
function byDeadline(rows: HubRow[]): HubRow[] {
  const end = (r: HubRow) => deadlineEnd(r.apply_end, r.deadline) ?? "9999-12-31";
  return [...rows].sort((a, b) => end(a).localeCompare(end(b)));
}


/**
 * 같은 지역의 다른 지원 — 시군구가 있으면 그 시군구(및 시도 전체), 없으면 시도. 마감 가까운 순, 마감 지난 것 제외.
 * 전국 사업은 호출하지 않는다 (의미 없음).
 */
export async function listSameRegionPrograms(
  region: string,
  district: string | null | undefined,
  excludeSlug: string,
  limit = 4
): Promise<ProgramRecord[]> {
  const sido = normalizeSido(region);
  if (!sido || sido === "전국") return [];
  // 마감 가까운 순으로 80건만 읽고 그 안에서 고른다 — 예전에는 정렬 없이 500건을 받아
  // 상세 페이지를 그릴 때마다 500행을 JSON 으로 풀고 정렬했다(Workers CPU 10ms 에 부담).
  // 한 시도에 공개 글이 80건을 넘는 경우는 드물고, 넘어도 마감 가까운 80건에서 고르는 편이 낫다.
  const { data, error } = await publicDb()
    .from("home_programs")
    .select(HUB_COLUMNS)
    .in("region", sidoAliases(sido))
    .neq("slug", excludeSlug)
    .in("status", VISIBLE_STATUS)
    .order("apply_end", { ascending: true, nullsFirst: false })
    .limit(80);
  if (error) return [];
  const rows = (data ?? []) as unknown as HubRow[];
  const open = byDeadline(rows).filter((r) => {
    const end = deadlineEnd(r.apply_end, r.deadline);
    return !end || daysUntil(end) >= 0;
  });
  return withReviewCounts(open.slice(0, limit).map(toProgramRecord));
}

/**
 * 상세 하단 폴백 — 같은 분야·같은 지역 사업이 모자랄 때 마감 임박 순으로 채운다.
 * (분야가 적은 초기에는 '이런 지원사업도 있어요' 가 아예 비어 한 페이지만 보고 나가게 된다)
 */
export async function listFallbackPrograms(excludeSlugs: string[], limit = 4): Promise<ProgramRecord[]> {
  const { data, error } = await publicDb()
    .from("home_programs")
    .select(HUB_COLUMNS)
    .in("status", VISIBLE_STATUS)
    .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
    .order("apply_end", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(limit + excludeSlugs.length);
  if (error) throw new Error(`home_programs 폴백 조회 실패: ${error.message}`);
  const skip = new Set(excludeSlugs);
  return withReviewCounts(
    ((data ?? []) as ProgramRow[]).filter((r) => r.slug && !skip.has(r.slug)).slice(0, limit).map(toProgramRecord)
  );
}

/**
 * 지금 접수 중인 사업 중 분야가 맞는 것 — 계산기 결과 아래 "확인해 볼 만한 지원사업" 에 쓴다.
 * 마감이 지난 것·마감 문구가 지난 것은 빼고, 마감 임박 순(상시는 뒤)으로 돌려준다.
 * guide(준비서류)를 함께 읽어 카드마다 서류 요약을 붙인다 — 3건만 읽으므로 부담이 작다.
 */
export async function listOpenProgramsByCategories(
  categories: string[],
  limit = 3
): Promise<ProgramRow[]> {
  const cats = categories.filter(Boolean);
  if (!cats.length) return [];
  const { data, error } = await publicDb()
    .from("home_programs")
    .select(`${PROGRAM_LIST_COLUMNS},apply_end,guide`)
    .in("category", cats)
    .in("status", VISIBLE_STATUS)
    .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
    .order("apply_end", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(limit * 4);
  if (error) return [];
  const rows = (data ?? []) as unknown as (ProgramRow & { apply_end?: string | null })[];
  return rows
    .filter((r) => !!r.slug)
    .filter((r) => {
      const end = deadlineEnd(r.apply_end, r.deadline);
      return !end || daysUntil(end) >= 0;
    })
    .slice(0, limit);
}

/**
 * 계산기 결과 아래 "지금 모집 중인 공고" — 유형별로 나눠 돌려준다.
 *
 * 한 번의 조회로 여러 유형을 받아 화면에서 유형별로 자른다 (계산기 화면마다 조회를 여러 번 하지 않게).
 * 마감이 지난 글·마감 문구가 지난 글은 빼고, 마감 임박 순(상시는 뒤)으로 고른다.
 *
 * 자격 체크기는 입력에 따라 통과한 유형이 달라지므로, 유형별 목록을 미리 받아 두고
 * 화면에서 지금 통과한 유형만 골라 보여 준다.
 */
export async function listOpenProgramsByCategory(
  categories: string[],
  perCategory = 3
): Promise<Record<string, ProgramRecord[]>> {
  const cats = categories.filter(Boolean);
  if (!cats.length) return {};
  const { data, error } = await publicDb()
    .from("home_programs")
    .select(`${PROGRAM_LIST_COLUMNS},apply_end`)
    .in("category", cats)
    .in("status", VISIBLE_STATUS)
    .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
    .order("apply_end", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(Math.min(cats.length * perCategory * 4, 80));
  if (error) return {};
  const rows = (data ?? []) as unknown as (ProgramRow & { apply_end?: string | null })[];
  const grouped: Record<string, ProgramRecord[]> = {};
  for (const row of rows) {
    const category = row.category ?? "";
    if (!category || !row.slug) continue;
    const end = deadlineEnd(row.apply_end, row.deadline);
    if (end && daysUntil(end) < 0) continue;
    const list = (grouped[category] ??= []);
    if (list.length >= perCategory) continue;
    list.push(toProgramRecord(row));
  }
  return grouped;
}

/** 유사 공고 후보를 읽는 컬럼 — 카드 + 점수(마감·조회·등록)에 쓰는 값 */
const RELATED_COLUMNS = `${PROGRAM_LIST_COLUMNS},apply_end,deadline,views,created_at`;
type RelatedRow = ProgramRow & { apply_end?: string | null; deadline?: string | null; views?: number | null; created_at?: string | null };

/**
 * 유사 공고 후보 — 지금 신청 가능한 글을 마감 가까운 순으로 넉넉히(120) 읽는다.
 * 마감일이 지난 글은 쿼리에서 한 번(이중 방어), 점수 계산에서 한 번 더 거른다(lib/related.ts).
 *
 * 2026-12-12 (전송량 절감) — 예전에는 `.neq("slug", 지금 글)` 로 글마다 다른 SQL 을 던졌다.
 * 공개 읽기는 Next Data Cache 에 다음 배포까지 담기는데(lib/supabase.ts PUBLIC_REVALIDATE),
 * **SQL 문자열이 다르면 서로 다른 항목**이라 상세 36쪽이 배포마다 후보 36벌(약 100KB)을
 * 각각 다시 받아 왔다. 지금 글 빼기는 이미 점수식이 하므로(lib/related.ts excludeSlug)
 * 쿼리에서 빼고, 모든 상세가 같은 SQL 한 벌을 나눠 쓴다 — 배포 1회당 DB 읽기가 1회로 줄어든다.
 * (화면 결과는 같다: 고른 뒤에 지금 글이 빠진다.)
 */
async function relatedPool(limit = 120): Promise<RelatedRow[]> {
  const { data, error } = await publicDb()
    .from("home_programs")
    .select(RELATED_COLUMNS)
    .in("status", VISIBLE_STATUS)
    .in("category", DB_CATEGORY_VALUES)
    .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
    .order("apply_end", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as unknown as RelatedRow[];
}

/** 유사 공고 조회 조건 — 지금 보고 있는 글의 분야·지역·제목 낱말 */
export interface RelatedArgs {
  slug: string;
  category?: string | null;
  region?: string | null;
  district?: string | null;
  /** 지금 보고 있는 글 제목 — 핵심 낱말 겹침 점수에 쓴다 */
  title?: string | null;
  limit?: number;
}

function relatedQueryOf(args: RelatedArgs) {
  return {
    category: args.category,
    region: args.region,
    district: args.district,
    keywords: keywordsFromText(args.title),
    excludeSlug: args.slug,
    today: kstToday(),
  };
}

/**
 * 상세 페이지 하단의 "같은 지역"·"이런 지원사업도" 칸 재료를 한 번에.
 *
 * 2026-11-25 이전에는 상세 페이지 서버 렌더가 이 세 조회(같은 지역 80행 + 같은 분야 + 폴백)를
 * 매번 하고 카드 4~8장을 서버 HTML 에 그렸다. 그 무게가 Workers 무료 플랜 CPU 10ms 를 넘겨
 * 일부 글(142건 중 21건)의 ISR 재생성이 계속 실패하고 캐시가 STALE 에 고정됐다.
 * 지금은 이 함수를 **API 라우트(/api/post/related)** 에서만 부르고, 페이지는 브라우저에서 받아 그린다.
 * (본문·제목·한눈에 보기·FAQ·자격 확인 같은 SEO 본문은 그대로 서버 HTML 에 남는다)
 *
 * 2026-12-03 — 두 묶음을 따로 조회하던 것을 **한 번 읽고 한 번 점수 매기기**로 바꿨다.
 * 4개 사이트 공통 점수제(lib/related.ts: 같은 지역 +3·전국 +1·분야 +2·낱말 +2·마감임박 +1)를 쓰고,
 * 점수 순서 그대로 '같은 지역'과 '이런 공고도'로 나눈다. 후보가 모자라면 점수 0 공고로 채워 빈칸이 없다.
 */
export async function listDetailRelated(args: RelatedArgs): Promise<{ same: ProgramRecord[]; related: ProgramRecord[] }> {
  const limit = args.limit ?? 4;
  const rows = await relatedPool();
  const query = relatedQueryOf(args);
  const ranked = rankRelated(rows, query);
  const sameRows = ranked.filter((item) => sameRegion(item.row, query)).slice(0, limit).map((item) => item.row);
  const sameSlugs = new Set(sameRows.map((row) => row.slug));
  const relatedRows = ranked.filter((item) => !sameSlugs.has(item.row.slug)).slice(0, limit).map((item) => item.row);
  const [same, related] = await Promise.all([
    withReviewCounts(sameRows.map(toProgramRecord)),
    withReviewCounts(relatedRows.map(toProgramRecord)),
  ]);
  return { same, related };
}

/**
 * 마감된 글 **상단**에 붙일 "지금 신청할 수 있는 비슷한 공고" 3건 — 같은 점수제의 앞쪽.
 * 마감 글은 드물게 열리므로 조회 한 번(120행)과 점수 계산이 붙어도 부담이 작다.
 */
export async function listTopRelated(args: RelatedArgs): Promise<ProgramRecord[]> {
  const rows = await relatedPool();
  const picked = rankRelated(rows, relatedQueryOf(args)).slice(0, args.limit ?? 3).map((item) => item.row);
  return withReviewCounts(picked.map(toProgramRecord));
}

export async function listRelatedPrograms(
  category: string,
  excludeSlug: string,
  limit = 4
): Promise<ProgramRecord[]> {
  const { data, error } = await publicDb()
    .from("home_programs")
    .select(PROGRAM_LIST_COLUMNS)
    .in("category", categoryDbValues(category))
    .neq("slug", excludeSlug)
    .in("status", VISIBLE_STATUS)
    .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
    .limit(limit);
  if (error) return [];
  return withReviewCounts(((data ?? []) as unknown as ProgramRow[]).map(toProgramRecord));
}

export async function listProgramsByRegion(
  sido: string,
  category: string | null,
  limit = 50
): Promise<ProgramRecord[]> {
  const query = publicDb()
    .from("home_programs")
    .select(PROGRAM_LIST_COLUMNS)
    .in("region", sidoAliases(sido))
    .in("status", VISIBLE_STATUS)
    .in("category", category ? categoryDbValues(category) : DB_CATEGORY_VALUES)
    .or(`apply_end.gte.${kstToday()},apply_end.is.null`);

  const { data, error } = await dropEnterpriseOnly(query)
    .order("apply_end", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`지역별 home_programs 조회 실패: ${error.message}`);
  return withReviewCounts(((data ?? []) as unknown as ProgramRow[]).map(toProgramRecord));
}

/** 분야 페이지 목록 — 마감임박순(2026-12-03 통일), 마감 없는 글은 뒤 */
export async function listProgramsByCategory(category: string, limit = 100): Promise<ProgramRecord[]> {
  const { data, error } = await dropEnterpriseOnly(
    publicDb()
      .from("home_programs")
      .select(PROGRAM_LIST_COLUMNS)
      .in("category", categoryDbValues(category))
      .in("status", VISIBLE_STATUS)
      .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
  )
    .order("apply_end", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) throw new Error(`분야별 home_programs 조회 실패: ${error.message}`);
  return withReviewCounts(((data ?? []) as unknown as ProgramRow[]).map(toProgramRecord));
}

/** 허브(`/open`) 카드 — 신청 마감일과 남은 날을 함께 준다 */
export interface OpenHubRecord extends ProgramRecord {
  applicationEnd: string | null;
  dday: number | null;
}

/**
 * 지금 신청 가능한 공고 허브(`/open`) — 마감 가까운 순으로 넉넉히 읽는다.
 * 마감일이 지난 글은 쿼리(`apply_end`)와 상태(`expired` 제외)로 두 번 거른다.
 */
export async function listOpenProgramsHub(limit = 150): Promise<OpenHubRecord[]> {
  const { data, error } = await dropEnterpriseOnly(
    publicDb()
      .from("home_programs")
      .select(`${PROGRAM_LIST_COLUMNS},apply_end,deadline`)
      .in("status", VISIBLE_STATUS)
      .in("category", DB_CATEGORY_VALUES)
      .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
  )
    .order("apply_end", { ascending: true, nullsFirst: false })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`home_programs 허브 조회 실패: ${error.message}`);
  const rows = (data ?? []) as unknown as (ProgramRow & { apply_end?: string | null })[];
  return withReviewCounts(
    // 정정공고가 같은 단지로 두 줄 뜨지 않게 한 장으로 합친다 — /latest·홈 목록과 같은 규칙.
    // 2026-12-11: 이 함수만 합치기를 빠뜨려 /open 에만 부천 행복주택 원·정정 글(…1172·…1191)이
    //   나란히 남았다. 화면마다 다르게 보이면 다음에도 같은 문제가 생기므로 여기서도 거친다.
    collapseAmendments(
      rows.map((row) => {
        const end = deadlineEnd(row.apply_end, row.deadline);
        return {
          ...toProgramRecord(row),
          applicationEnd: end ?? null,
          dday: end ? daysUntil(end) : null,
        };
      })
    )
  );
}

/**
 * 분야별 공개 건수 — 목록을 받지 않고 세기만 한다(사이트맵의 얇은 분야 판정용).
 * `listProgramsByCategory(...).length` 와 같은 조건·같은 상태 필터를 쓴다.
 */
export async function countVisibleProgramsByCategory(category: string): Promise<number> {
  const { count, error } = await publicDb()
    .from("home_programs")
    .select("id", { count: "exact", head: true })
    .in("category", categoryDbValues(category))
    .in("status", VISIBLE_STATUS);
  if (error) throw new Error(`분야별 home_programs 건수 조회 실패: ${error.message}`);
  return count ?? 0;
}

// ── home_bookmarks (찜) — 개인 데이터라 캐시 없는 db() 만 쓴다 ─────────

export async function listBookmarkIds(memberId: string): Promise<string[]> {
  const { data, error } = await db().from("home_bookmarks").select("program_id").eq("member_id", memberId);
  if (error) throw new Error(`home_bookmarks 조회 실패: ${error.message}`);
  return (data ?? []).map((r: { program_id: string }) => r.program_id);
}

/** 찜 추가 — 없는 사업 id 는 FK 로 걸러지므로, 먼저 공개된 사업만 남긴다 */
export async function addBookmarks(memberId: string, programIds: string[]): Promise<void> {
  const ids = Array.from(new Set(programIds)).slice(0, 200);
  if (ids.length === 0) return;
  const { data: valid } = await db().from("home_programs").select("id").in("id", ids).in("status", VISIBLE_STATUS);
  const rows = (valid ?? []).map((r: { id: string }) => ({ member_id: memberId, program_id: r.id }));
  if (rows.length === 0) return;
  const { error } = await db().from("home_bookmarks").upsert(rows, { onConflict: "member_id,program_id", ignoreDuplicates: true });
  if (error) throw new Error(`home_bookmarks 저장 실패: ${error.message}`);
}

export async function removeBookmark(memberId: string, programId: string): Promise<void> {
  const { error } = await db().from("home_bookmarks").delete().eq("member_id", memberId).eq("program_id", programId);
  if (error) throw new Error(`home_bookmarks 삭제 실패: ${error.message}`);
}

export interface BookmarkedProgram extends ProgramRecord {
  /** 마감 날짜 계산용 */
  applicationEnd: string | null;
  bookmarkedAt: string;
}

export async function listBookmarkedPrograms(memberId: string): Promise<BookmarkedProgram[]> {
  const { data, error } = await db()
    .from("home_bookmarks")
    .select(`created_at, home_programs(${PROGRAM_LIST_COLUMNS},apply_end)`)
    .eq("member_id", memberId)
    .order("created_at", { ascending: false });
  if (error) throw new Error(`찜 목록 조회 실패: ${error.message}`);
  type Row = { created_at: string; home_programs: (ProgramRow & { apply_end: string | null }) | null };
  const records = ((data ?? []) as unknown as Row[])
    .filter((r) => r.home_programs)
    .map((r) => ({
      ...toProgramRecord(r.home_programs!),
      applicationEnd: r.home_programs!.apply_end,
      bookmarkedAt: r.created_at,
    }));
  return withReviewCounts(records);
}

/** 비회원 찜 — 브라우저에 저장된 id 로 카드 정보를 가져온다 (공개 컬럼만, 공개 상태만) */
export async function listProgramsByIds(ids: string[]): Promise<BookmarkedProgram[]> {
  const clean = Array.from(new Set(ids.filter((v) => /^[0-9a-f-]{8,64}$/i.test(v)))).slice(0, 50);
  if (clean.length === 0) return [];
  const { data, error } = await publicDb()
    .from("home_programs")
    .select(`${PROGRAM_LIST_COLUMNS},apply_end`)
    .in("id", clean)
    .in("status", VISIBLE_STATUS);
  if (error) throw new Error(`home_programs id 조회 실패: ${error.message}`);
  const rows = (data ?? []) as unknown as (ProgramRow & { apply_end: string | null })[];
  // 저장한 순서(최근 찜이 앞)를 지킨다
  const order = new Map(clean.map((id, i) => [id, i]));
  return withReviewCounts(
    rows
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
      .map((r) => ({ ...toProgramRecord(r), applicationEnd: r.apply_end, bookmarkedAt: "" }))
  );
}

/**
 * 목록 API 용 전환 문장 — 해설(guide)의 `rent.conversion` 만 골라 온다 (2026-12-14).
 *
 * `/api/programs` 가 에이전트에게 `conversion_rate`(전환 이율)를 주려면 공고문에서 뽑은 전환 문장이
 * 필요한데, 목록 쿼리에 무거운 guide 를 늘 싣지 않는다. API 가 부른 id 들만 한 번 더 읽는다
 * (공개 글은 수십 건 — 한 번의 조회로 끝난다). 실패하면 빈 객체 — 이율은 '없는 경우'로 둔다.
 */
export async function listConversionTextsByIds(ids: string[]): Promise<Record<string, string>> {
  const unique = Array.from(new Set(ids.filter(Boolean))).slice(0, 200);
  if (!unique.length) return {};
  try {
    const { data, error } = await publicDb()
      .from("home_programs")
      .select("id,guide")
      .in("id", unique)
      .in("status", VISIBLE_STATUS);
    if (error) return {};
    const out: Record<string, string> = {};
    for (const row of (data ?? []) as { id: string; guide: unknown }[]) {
      const rent = (row.guide as { rent?: { conversion?: unknown } } | null)?.rent;
      const conversion = typeof rent?.conversion === "string" ? rent.conversion.trim() : "";
      if (conversion) out[row.id] = conversion;
    }
    return out;
  } catch {
    return {};
  }
}

/** 지역 페이지의 카테고리별 건수 */
export async function countProgramsByCategoryInRegion(
  sido: string
): Promise<Record<string, number>> {
  const { data, error } = await publicDb()
    .from("home_programs")
    .select("category")
    .in("region", sidoAliases(sido))
    .in("status", VISIBLE_STATUS)
    .limit(1000);
  if (error) return {};
  return ((data ?? []) as { category: string | null }[]).reduce<Record<string, number>>(
    (acc, r) => {
      const cat = canonicalCategory(r.category);
      if (cat) acc[cat] = (acc[cat] || 0) + 1;
      return acc;
    },
    {}
  );
}

// ── 통계 (SQL 집계 RPC) ─────────────────────────────────────

export interface StatRow {
  category: string | null;
  region: string | null;
  cnt: number;
}

export async function fetchProgramStats(): Promise<StatRow[]> {
  const { data, error } = await publicDb().rpc("home_program_stats");
  if (error) throw new Error(`home_program_stats RPC 실패: ${error.message}`);
  return (data ?? []) as StatRow[];
}

// ── home_blog_posts 조회 ─────────────────────────────────────────

export async function findPostBySlug(slug: string): Promise<BlogPostRow | null> {
  const { data, error } = await publicDb()
    .from("home_blog_posts")
    .select("*")
    .eq("slug", slug)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`home_blog_posts 조회 실패: ${error.message}`);
  return (data as BlogPostRow | null) ?? null;
}

/** llms.txt 한 줄에 필요한 칸 — 단지·유형·보증금·월세·마감일 (2026-12-06) */
export interface LlmsProgramRow {
  name: string;
  slug: string;
  category: string | null;
  region: string | null;
  district: string | null;
  summary: string | null;
  complex_name: string | null;
  provider_name: string | null;
  amount: string | null;
  deposit_min: number | null;
  deposit_max: number | null;
  rent_min: number | null;
  rent_max: number | null;
  apply_start: string | null;
  apply_end: string | null;
  deadline: string | null;
}

/** llms.txt 용 — 공개 지원사업 요약 목록 (최근 수집 순) */
export async function listProgramsForLlms(limit = 300): Promise<LlmsProgramRow[]> {
  // AI 에이전트가 인용할 숫자(임대조건·접수기간)를 그대로 준다 — 요약문 대신 유형·보증금·월세·기간으로 줄을 만든다
  const columns =
    "name,slug,category,region,district,summary,complex_name,provider_name,amount,deposit_min,deposit_max,rent_min,rent_max,apply_start,apply_end,deadline";
  const { data, error } = await dropEnterpriseOnly(
    publicDb()
      .from("home_programs")
      .select(columns)
      .in("status", VISIBLE_STATUS)
      .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
  )
    .not("slug", "is", null)
    .order("collected_at", { ascending: false, nullsFirst: false })
    .limit(limit);
  if (error) throw new Error(`llms home_programs 조회 실패: ${error.message}`);
  const rows = ((data ?? []) as unknown as LlmsProgramRow[]).filter((row) => !isPastEnd(row.apply_end, row.deadline));
  // 2026-12-30 서치콘솔: 목록·API·사이트맵·canonical 은 정정공고를 한 장으로 합치는데 llms 만 옛 글을 함께 실었다
  //   (sh-315688 96행 → 대표 sh-315784 90행). 대표가 아닌 글의 주소를 AI 가 인용하면 화면과 다른 글로 들어간다.
  //   사이트맵(listSitemapPrograms)과 같은 규칙·같은 칸 이름으로 묶어 대표만 남긴다.
  const collapsed = collapseAmendments(
    rows.map((row) => ({
      row,
      id: row.slug,
      fields: {
        사업명: row.name ?? "",
        시도: row.region ?? undefined,
        시군구: row.district ?? undefined,
        단지: row.complex_name ?? undefined,
        공사: row.provider_name ?? undefined,
      },
    }))
  );
  return collapsed.map((item) => item.row);
}

/**
 * 공고를 마지막으로 다시 확인한 때 — 계산기 안내문의 '최근 공고 확인일'.
 *
 * 2026-12-06: 보증금 계산기가 늘 `2026-11-13 공고 기준`만 보여 줘서, 매일 돌고 있는 수집을
 * 화면에서는 알 수 없었다. 기준값(이율)의 출처 날짜는 그대로 두고, 공고를 언제까지 다시 봤는지를 함께 적는다.
 *
 * 2026-12-06(2): collected_at 이 아니라 **refined_at** 을 쓴다.
 *   collected_at 은 글이 실제로 바뀔 때만(새 글 삽입 · content_hash 변화) 갱신된다. 제목·기간·요약·주소가
 *   그대로인 글은 upsert 의 'unchanged' 경로로 빠져 collected_at 이 멈춰 있고, 금액·첨부만 갱신된 날도
 *   그대로다(pipeline/sql/006_home_amendments.sql). 그래서 2026-12-06 수집이 32건을 다시 훑고도
 *   최댓값이 2026-12-05 로 남아 화면이 12-05 를 적었다 — 시각(KST) 보정만으로는 오늘 날짜가 될 수 없었다.
 *   refined_at 은 2차 가공(home_apply_refined)이 수집마다 now() 로 찍으므로 "오늘 다시 봤다"가 그대로 남는다.
 *   refined_at 이 비어 있는 옛 행만 있으면 collected_at 으로 되돌아간다.
 */
export async function latestProgramCheckedAt(): Promise<string | null> {
  const refined = await publicDb()
    .from("home_programs")
    .select("refined_at")
    .in("status", VISIBLE_STATUS)
    .not("refined_at", "is", null)
    .order("refined_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const refinedAt = !refined.error
    ? (refined.data as { refined_at: string | null } | null)?.refined_at ?? null
    : null;
  if (refinedAt) return kstDate(refinedAt);

  const { data, error } = await publicDb()
    .from("home_programs")
    .select("collected_at")
    .in("status", VISIBLE_STATUS)
    .not("collected_at", "is", null)
    .order("collected_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return null;
  // collected_at 은 UTC — 앞 10자만 자르면 06:30 KST 수집분이 전날로 보인다. kstDate 가 한국 날짜로 바꾼다.
  return kstDate((data as { collected_at: string | null } | null)?.collected_at ?? null);
}

/** 사이트맵·묶음 대표 계산에 쓰는 행 — 공개 중이고 아직 마감 전인 글 */
type OpenGroupRow = {
  slug: string;
  name: string | null;
  region: string | null;
  district: string | null;
  complex_name: string | null;
  provider_name: string | null;
  extra: unknown;
  collected_at: string | null;
  source_updated_at: string | null;
  created_at: string | null;
  /** 2차 가공(해설 다시 쓰기) 반영 시각 — 사이트맵 lastmod 의 첫 기준 (2026-12-14) */
  refined_at?: string | null;
  apply_end: string | null;
  deadline: string | null;
};

let openGroupCache: { at: number; rows: Promise<OpenGroupRow[]> } | null = null;
const OPEN_GROUP_TTL_MS = 10 * 60 * 1000;

/**
 * 공개 중·마감 전 글 전체 — 목록 기본 순서(마감 가까운 순, 같으면 최신)로.
 * 배포 때 상세 페이지 수백 개가 같은 값을 쓰므로 한 번 읽어 10분 둔다(실패하면 다음 호출이 다시 읽는다).
 */
async function listOpenGroupRows(): Promise<OpenGroupRow[]> {
  const now = Date.now();
  if (openGroupCache && now - openGroupCache.at < OPEN_GROUP_TTL_MS) return openGroupCache.rows;
  const rows = (async () => {
    // 2026-11-25: 캐시 없는 db() → publicDb(). 사이트맵 라우트 자체가 배포 때 한 번 만들어진다.
    const { data, error } = await dropEnterpriseOnly(
      publicDb()
        .from("home_programs")
        .select(
          "slug,name,region,district,complex_name,provider_name,extra,collected_at,source_updated_at,created_at,refined_at,apply_end,deadline"
        )
        .in("status", VISIBLE_STATUS)
        .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
    )
      .not("slug", "is", null)
      .order("apply_end", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(5000);
    if (error) throw new Error(`사이트맵 home_programs 조회 실패: ${error.message}`);
    // 마감 문구에만 날짜가 있는 공고도 날짜로 한 번 더 거른다(2026-12-07) — 목록·llms 와 같은 기준
    return ((data ?? []) as OpenGroupRow[]).filter((r) => !isPastEnd(r.apply_end, r.deadline));
  })();
  openGroupCache = { at: now, rows };
  rows.catch(() => {
    if (openGroupCache?.rows === rows) openGroupCache = null;
  });
  return rows;
}

/** 묶음 대표 계산용 레코드 — 목록(toProgramRecord)과 같은 칸 이름, id 는 slug */
function groupRecord(r: OpenGroupRow) {
  return {
    id: r.slug,
    fields: {
      사업명: r.name ?? "",
      시도: r.region ?? undefined,
      시군구: r.district ?? undefined,
      단지: r.complex_name ?? undefined,
      공사: r.provider_name ?? undefined,
    },
  };
}

/**
 * 사이트맵용 — 공개 중인 지원사업 slug·갱신일.
 *
 * 2026-12-12 서치콘솔 정리: 상세가 noindex 이거나 다른 글을 canonical 로 가리키는 글은 넣지 않는다.
 *  · 정정공고로 대체된 글(extra.superseded_by) — 상세가 noindex 다. 지금은 파이프라인이 status 를 내려
 *    여기 오지 않지만, 상태와 표시가 어긋나도 사이트맵이 noindex 글을 색인 요청하지 않게 한 번 더 막는다.
 *  · 같은 공고 묶음(lib/amendments)의 대표가 아닌 글 — 목록처럼 한 장만 넣는다(옥류서원 `sh-314619`·`sh-314244`).
 */
export async function listSitemapPrograms(): Promise<{ slug: string; lastmod: string | null }[]> {
  const rows = (await listOpenGroupRows()).filter((r) => !supersededBy(r.extra));
  const heads = groupHeads(rows.map(groupRecord));
  return rows
    .filter((r) => (heads.get(r.slug) ?? r.slug) === r.slug)
    // lastmod — 해설을 다시 쓴 날(refined_at)이 실제 갱신일이다. collected_at 은 원문 지문이 그대로면
    // 멈춰 있어, 12-10 에 쓰고 12-14 에 다시 쓴 글이 12-10 으로 나갔다(2026-12-14).
    // 날짜는 KST 로 자른다 — UTC 앞 10자를 쓰면 06~09시 KST 갱신분이 하루 전으로 찍힌다.
    .map((r) => ({
      slug: r.slug,
      lastmod: kstDate(r.refined_at || r.collected_at || r.source_updated_at || r.created_at || null),
    }));
}

/**
 * 배포 때 미리 그릴 상세 slug — 공개 중·마감 전 글 전부(묶음 대표가 아닌 글도 주소로는 열리니 미리 그린다).
 * 사이트맵(listSitemapPrograms)은 여기서 noindex·대표 아님을 뺀 부분집합이다.
 */
export async function listDetailSlugs(): Promise<{ slug: string }[]> {
  return (await listOpenGroupRows()).map((r) => ({ slug: r.slug }));
}

/**
 * 같은 공고 묶음의 대표 글 slug — 상세 canonical 용. 대표이거나 묶음을 모르면 null.
 * 조회가 실패해도 상세는 자기 주소를 canonical 로 두면 되므로 null 로 넘긴다.
 */
export async function programGroupHead(slug: string): Promise<string | null> {
  try {
    const rows = (await listOpenGroupRows()).filter((r) => !supersededBy(r.extra));
    if (!rows.some((r) => r.slug === slug)) return null;
    const head = groupHeads(rows.map(groupRecord)).get(slug);
    return head && head !== slug ? head : null;
  } catch (err) {
    console.error("[programGroupHead] 묶음 조회 실패:", err);
    return null;
  }
}

export async function listPublishedPosts(
  limit = 1000
): Promise<{ slug: string | null; published_at: string | null }[]> {
  const { data, error } = await publicDb()
    .from("home_blog_posts")
    .select("slug,published_at")
    .eq("status", "published")
    .order("published_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as { slug: string | null; published_at: string | null }[];
}

/** RSS·새 소식용 — 최근 등록 순 (name·summary·slug·created_at) */
export async function listRecentPrograms(limit = 30): Promise<(ProgramRecord & { createdAt: string | null })[]> {
  const { data, error } = await publicDb()
    .from("home_programs")
    .select(HUB_COLUMNS)
    .in("status", VISIBLE_STATUS)
    .or(`apply_end.gte.${kstToday()},apply_end.is.null`)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`최근 home_programs 조회 실패: ${error.message}`);
  return collapseAmendments(((data ?? []) as unknown as HubRow[]).map((r) => ({ ...toProgramRecord(r), createdAt: r.created_at ?? null })));
}

export type FreshKind = "new" | "refreshed";

/**
 * 새 소식 — '새 공고'(최근 days 일 안에 공고·접수가 시작된 사업)와 '새로 정리'(공고는 오래됐지만 사이트에 최근 올린 사업)를 나눈다.
 * 예전에는 사이트 등록일만 봐서 2025년 시작 사업·상시 제도가 '이번 주 새 지원' 으로 보였다.
 */
export async function listLatestAndClosing(days = 7): Promise<{
  fresh: (ProgramRecord & { kind: FreshKind })[];
  closing: (ProgramRecord & { dday: number })[];
  /** 목록은 30건에서 자르지만 건수는 전체 — 홈 '이번 주' 칸이 쓴다 */
  freshTotal: number;
  closingTotal: number;
}> {
  const { data, error } = await dropEnterpriseOnly(
    publicDb()
      .from("home_programs")
      .select(HUB_COLUMNS)
      .in("status", VISIBLE_STATUS)
      .in("category", DB_CATEGORY_VALUES)
  )
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`새 소식 home_programs 조회 실패: ${error.message}`);
  const rows = (data ?? []) as unknown as HubRow[];
  const cutoff = Date.now() - days * 864e5;
  const recentDate = (v?: string | null) => !!v && /^\d{4}-\d{2}-\d{2}/.test(v) && Date.parse(v.slice(0, 10)) >= cutoff;
  const isNew = (r: HubRow) => recentDate(r.apply_start) || recentDate(r.registered_at);
  const freshAll = rows
    .filter((r) => r.created_at && Date.parse(r.created_at) >= cutoff)
    .map((r) => ({ ...toProgramRecord(r), kind: (isNew(r) ? "new" : "refreshed") as FreshKind }))
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "new" ? -1 : 1));
  // 정정공고를 원 공고 자리로 합친 뒤 자른다 — 같은 단지가 두 줄로 보이지 않게.
  // 총건수도 합친 뒤의 수로 센다 — 화면의 숫자와 카드 수가 어긋나지 않게(2026-12-04).
  const freshMerged = collapseAmendments(freshAll);
  const fresh = freshMerged.slice(0, 30);
  const closingAll = byDeadline(rows)
    .map((r) => {
      const end = deadlineEnd(r.apply_end, r.deadline);
      return { r, dday: end ? daysUntil(end) : null };
    })
    .filter((x): x is { r: HubRow; dday: number } => x.dday !== null && x.dday >= 0 && x.dday <= days);
  const closingMerged = collapseAmendments(closingAll.map(({ r, dday }) => ({ ...toProgramRecord(r), dday })));
  const closing = closingMerged.slice(0, 30);
  // 카드의 `후기 N` 배지 — 두 목록을 한 번에 세어 나눠 담는다(마감 임박·새 소식 목록에는 겹칠 수 있어 id 로 센다)
  const counted = await withReviewCounts([...fresh, ...closing]);
  return {
    fresh: counted.slice(0, fresh.length) as (ProgramRecord & { kind: FreshKind })[],
    closing: counted.slice(fresh.length) as (ProgramRecord & { dday: number })[],
    freshTotal: freshMerged.length,
    closingTotal: closingMerged.length,
  };
}

// ── 변경 이력 (gov-data publish/collect 가 기록) ─────────────────

export interface ProgramChange {
  field: string;
  before: string | null;
  after: string | null;
  changed_at: string;
}

/** 공개 중인 사업의 원문 변경 이력 — 최근 순 */
export async function listProgramChanges(programId: string, limit = 5): Promise<ProgramChange[]> {
  const { data, error } = await publicDb()
    .from("home_program_changes")
    .select("field,before,after,changed_at")
    .eq("program_id", programId)
    .order("changed_at", { ascending: false })
    .limit(limit);
  if (error) return [];
  return (data ?? []) as ProgramChange[];
}

// ── home_refine_rules (2차 가공 규칙 — 운영자 화면이 읽고 쓴다, 개인 데이터 아님이지만 쓰기라 db()) ──

export interface RefineRuleRow {
  id: number;
  body: string;
  version: string;
  note: string | null;
  is_current: boolean;
  created_by: string | null;
  created_at: string;
}

export async function getCurrentRules(): Promise<RefineRuleRow | null> {
  const { data, error } = await db().from("home_refine_rules").select("*").eq("is_current", true).limit(1).maybeSingle();
  if (error) throw new Error(`home_refine_rules 조회 실패: ${error.message}`);
  return (data as RefineRuleRow | null) ?? null;
}

export async function listRulesHistory(limit = 20): Promise<Omit<RefineRuleRow, "body">[]> {
  const { data, error } = await db()
    .from("home_refine_rules")
    .select("id,version,note,is_current,created_by,created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`home_refine_rules 이력 조회 실패: ${error.message}`);
  return (data ?? []) as Omit<RefineRuleRow, "body">[];
}

export async function getRulesVersion(id: number): Promise<RefineRuleRow | null> {
  const { data, error } = await db().from("home_refine_rules").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`home_refine_rules 버전 조회 실패: ${error.message}`);
  return (data as RefineRuleRow | null) ?? null;
}

/** 새 버전을 현재로 — 이전 현재 행은 이력으로 (MCP store.rules_insert 와 같은 순서) */
export async function saveRules(body: string, version: string, note: string, createdBy: string): Promise<RefineRuleRow> {
  const { error: demote } = await db().from("home_refine_rules").update({ is_current: false }).eq("is_current", true);
  if (demote) throw new Error(`home_refine_rules 이전 버전 내리기 실패: ${demote.message}`);
  const { data, error } = await db()
    .from("home_refine_rules")
    .insert({ body, version, note, is_current: true, created_by: createdBy })
    .select("*")
    .single();
  if (error) throw new Error(`home_refine_rules 저장 실패: ${error.message}`);
  return data as RefineRuleRow;
}

// ── 운영자 화면용 집계 (쓰기 없음, 캐시 없는 db() — 운영자는 최신 숫자를 봐야 한다) ──

/** 수집·적재 실행 한 줄 — `home_collect_runs` (파이프라인이 collect·apply-refined 뒤에 남긴다) */
export interface CollectRunRow {
  source: string | null;
  started_at: string | null;
  finished_at: string | null;
  inserted: number | null;
  updated: number | null;
  unchanged: number | null;
  errors: number | null;
  note: string | null;
}

export interface AdminOverview {
  programs: { visible: number; refined: number; withGuide: number; closingSoon: number; byCategory: Record<string, number> };
  collect: CollectRunRow[];
  members: { total: number; withProfile: number; emailNotify: number };
  rules: { version: string; created_at: string } | null;
  recentChanges: { program_id: string; name: string | null; field: string; changed_at: string }[];
}

/**
 * 운영자 집계에 남길 공개 글 — 라이브 목록과 같은 기준으로 기업 전용(기업체 기숙사)·마감 지난 글·대체된 옛 글을 뺀다.
 *
 * 2026-12-20: getAdminOverview 가 기업 전용 필터(isEnterpriseOnlyTitle)를 빠뜨려 라이브 목록 47건과
 * 운영자 홈 공개 수 48건이 어긋났다(gh:811 연천BIX 경기행복주택 기업체 기숙사). 목록 쿼리의
 * dropEnterpriseOnly 와 같은 제목 기준을 여기서도 적용한다.
 */
export function adminLiveProgramRows<
  T extends { name?: string | null; apply_end?: string | null; deadline?: string | null; extra?: unknown },
>(rows: T[]): T[] {
  return rows.filter(
    (r) => !isEnterpriseOnlyTitle(r.name) && !isPastEnd(r.apply_end, r.deadline) && !supersededBy(r.extra),
  );
}

/**
 * 운영자 홈 집계. 2026-12-20 점검에서 고친 것:
 *  · 공개 수가 라이브(47건)와 다른 49건이었다 — 목록과 같은 기준(기업 전용 제외 + 마감 지난 글 제외 +
 *    `extra.superseded_by` 제외 + 정정공고 합치기)을 여기에도 적용한다. 상태만 세면 정정 원문 1건,
 *    대체된 옛 공고 sh:314244, 기업체 기숙사 gh:811 이 남는다.
 *  · 수집 기록이 늘 비어 있었다 — 파이프라인이 쓰지 않는 옛 표(home_program_staging·home_sync_state) 대신
 *    실제로 쓰는 `home_collect_runs` 를 읽는다.
 */
export async function getAdminOverview(): Promise<AdminOverview> {
  const d = db();
  const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
  const weekLater = new Date(Date.now() + 9 * 3600e3 + 7 * 864e5).toISOString().slice(0, 10);
  const [programs, collect, members, profiles, notify, rules, changes] = await Promise.all([
    d
      .from("home_programs")
      .select("id,name,slug,region,district,complex_name,provider_name,category,summary,guide,apply_end,deadline,extra")
      .in("status", VISIBLE_STATUS)
      .limit(5000),
    d
      .from("home_collect_runs")
      .select("source,started_at,finished_at,inserted,updated,unchanged,errors,note")
      .order("started_at", { ascending: false })
      .limit(8),
    d.from("home_members").select("id", { count: "exact", head: true }),
    d.from("home_user_profiles").select("member_id", { count: "exact", head: true }),
    d.from("home_members").select("id", { count: "exact", head: true }).eq("email_notify", true),
    d.from("home_refine_rules").select("version,created_at").eq("is_current", true).maybeSingle(),
    d.from("home_program_changes").select("program_id,field,changed_at,home_programs(name)").order("changed_at", { ascending: false }).limit(8),
  ]);
  type AdminProgramRow = {
    id: string;
    name: string | null;
    slug: string | null;
    region: string | null;
    district: string | null;
    complex_name: string | null;
    provider_name: string | null;
    category: string | null;
    summary: string | null;
    guide: unknown;
    apply_end: string | null;
    deadline: string | null;
    extra: unknown;
  };
  const allRows = (programs.data ?? []) as unknown as AdminProgramRow[];
  // 목록과 같은 기준 — 기업 전용·마감 지난 글·대체된 옛 글 제외, 정정공고 한 장으로 합치기
  const liveRows = adminLiveProgramRows(allRows);
  const collapsed = collapseAmendments(
    liveRows.map((r) => ({
      id: r.id,
      fields: {
        사업명: r.name ?? "",
        시도: r.region ?? undefined,
        시군구: districtLabel(r.district),
        단지: r.complex_name ?? undefined,
        공사: r.provider_name ?? undefined,
      },
    })),
  );
  const visibleIds = new Set(collapsed.map((c) => c.id));
  const rows = liveRows.filter((r) => visibleIds.has(r.id));
  const byCategory: Record<string, number> = {};
  let closingSoon = 0;
  for (const r of rows) {
    byCategory[r.category ?? "기타복지"] = (byCategory[r.category ?? "기타복지"] ?? 0) + 1;
    const end = deadlineEnd(r.apply_end, r.deadline);
    if (end && end >= today && end <= weekLater) closingSoon += 1;
  }
  type ChangeRow = { program_id: string; field: string; changed_at: string; home_programs: { name: string | null } | { name: string | null }[] | null };
  return {
    programs: {
      visible: rows.length,
      refined: rows.filter((r) => r.summary).length,
      withGuide: rows.filter((r) => r.guide).length,
      closingSoon,
      byCategory,
    },
    collect: (collect.data ?? []) as CollectRunRow[],
    members: { total: members.count ?? 0, withProfile: profiles.count ?? 0, emailNotify: notify.count ?? 0 },
    rules: (rules.data as AdminOverview["rules"]) ?? null,
    recentChanges: ((changes.data ?? []) as unknown as ChangeRow[]).map((c) => ({
      program_id: c.program_id,
      name: Array.isArray(c.home_programs) ? c.home_programs[0]?.name ?? null : c.home_programs?.name ?? null,
      field: c.field,
      changed_at: c.changed_at,
    })),
  };
}
