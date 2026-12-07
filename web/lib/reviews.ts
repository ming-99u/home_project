/**
 * 청약·입주 현장 후기·팁 — 공개 블로그 글을 읽고 **다시 쓴** 팁 (pipeline/src/home_data/reviews.py).
 *
 * 지키는 것
 *  1) 화면에 출처·원문 링크·"블로그 요약" 같은 말을 싣지 않는다(사용자 기준 2026-11-25).
 *     원문 출처는 DB(`home_program_reviews.source_*`)에만 남기고, 웹은 공개 view
 *     (`home_program_reviews_public`)에서 출처 칸을 뺀 값만 읽는다.
 *  2) 005_program_reviews.sql 을 실행하지 않은 DB 에서도 500 이 나지 않는다 — 빈 목록.
 *  3) 글은 파이프라인이 쓴다. 화면은 읽기만 한다(회원 글은 /community 게시판 쪽).
 */
import { publicDb, PUBLIC_REVALIDATE, REVIEW_REVALIDATE } from "./supabase";

/**
 * 2026-12-05 이전 각색이 모든 글 끝에 붙이던 같은 안내문 — 화면에서도 한 번 더 떼어 낸다.
 * (파이프라인은 006 SQL 과 reviews.py 에서 정리하지만, 배포 전 캐시·과거 데이터를 위해 여기서도 지운다)
 */
const BOILERPLATE_TAIL = /\s*(?:금액(?:이나|·)\s*기한은\s*공고문[^.]{0,30}\.)\s*$/;
export function stripTipBoilerplate(text: string): string {
  let cleaned = String(text ?? "");
  for (let i = 0; i < 3; i += 1) {
    const next = cleaned.replace(BOILERPLATE_TAIL, "").trim();
    if (next === cleaned) break;
    cleaned = next;
  }
  return cleaned;
}

/**
 * 3인칭 호칭이 남은 문장을 걷어 낸다 — "세모경씨가 계약한 행복주택은 감액 연 3.5%가 맞았더라"(2026-12-07 실제 화면).
 * 블로그 글의 주인공 이름을 그대로 두면 사이트가 '남의 후기'를 옮겨 적은 것처럼 보인다.
 * 남는 문장이 없으면 빈 문자열 — 부르는 쪽이 그 팁을 그리지 않는다.
 */
const THIRD_PERSON = /[가-힣]{2,4}\s*씨(?:가|는|의|를|와|과|께서)?|(?:그|이|저)\s*분(?:은|이|의|를|께서)?/;

export function stripThirdPerson(text: string): string {
  const sentences = String(text ?? "")
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (!sentences.length) return "";
  return sentences.filter((sentence) => !THIRD_PERSON.test(sentence)).join(" ");
}

export interface FieldTip {  id: string;
  program_id: string | null;
  program_name: string | null;
  program_slug: string | null;
  topic: string;
  /** tip = 신청·실무 팁 / review = 후기 */
  kind: string;
  voice: string | null;
  headline: string;
  body: string;
  /** rule = 파이프라인 규칙 각색 / ai = AI 2차 가공 */
  confidence: string;
  reviewed_at: string;
}

const COLUMNS =
  "id,program_id,program_name,program_slug,topic,kind,voice,headline,body,confidence,reviewed_at";

/** 주제 코드 → 화면 이름 (pipeline/src/home_data/reviews.py TOPICS 와 같다) */
export const REVIEW_TOPIC_LABELS: Record<string, string> = {
  haengbok: "행복주택",
  "national-rental": "국민임대",
  "maeip-rental": "매입임대",
  "jeonse-rental": "전세임대",
  "youth-safe": "청년안심주택",
  "long-term-rental": "10년 공공임대",
  documents: "서류·심사",
};

export function reviewTopicLabel(code: string | null | undefined): string {
  if (!code) return "현장 팁";
  return REVIEW_TOPIC_LABELS[code] ?? "현장 팁";
}

/** 팁 아래에 한 줄로 붙는 안내 — 출처를 밝히지 않되, 공식 정보가 아님을 분명히 한다 */
export const FIELD_TIPS_NOTE =
  "공개된 신청자 글을 읽고 다시 쓴 경험이에요. 보증금·월세·자격·기한은 공고문 원문을 확인하세요.";

/** 테이블·view 가 없을 때(005 이전) 조용히 빈 목록 — 로그는 한 번만 */
let warned = false;
function noteMissing(err: { code?: string; message?: string }) {
  if (warned) return;
  warned = true;
  console.warn(
    "[reviews] 후기 테이블이 없습니다 — 005_program_reviews.sql 을 실행하면 켜집니다:",
    err.message,
  );
}

function isMissingRelation(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false;
  const code = err.code ?? "";
  return code === "42P01" || code === "PGRST205" || /does not exist|schema cache/i.test(err.message ?? "");
}

/**
 * 공고 상세의 "청약·입주 현장 후기" — 최신순.
 *
 * 상세 페이지는 배포 때 만든 HTML(revalidate = false)이라 기본 캐시(PUBLIC_REVALIDATE)를 쓴다.
 * 후기 캐시(300초)를 쓰면 페이지 캐시 TTL 이 그쪽으로 깎여 배포 전 캐시가 5분마다 STALE 이 된다.
 */
export async function listProgramReviews(programId: string, limit = 3): Promise<FieldTip[]> {
  if (!programId) return [];
  const { data, error } = await publicDb(PUBLIC_REVALIDATE)
    .from("home_program_reviews_public")
    .select(COLUMNS)
    .eq("program_id", programId)
    .order("reviewed_at", { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingRelation(error)) noteMissing(error);
    else console.warn("[reviews] 공고 후기 조회 실패:", error.message);
    return [];
  }
  return ((data ?? []) as unknown as FieldTip[]).map(withCleanBody);
}

/** 게시판의 현장 후기 — 최신순 */
export async function listLatestReviews(limit = 8): Promise<FieldTip[]> {
  const { data, error } = await publicDb(PUBLIC_REVALIDATE)
    .from("home_program_reviews_public")
    .select(COLUMNS)
    .order("reviewed_at", { ascending: false })
    .limit(limit);
  if (error) {
    if (isMissingRelation(error)) noteMissing(error);
    else console.warn("[reviews] 현장 후기 조회 실패:", error.message);
    return [];
  }
  return ((data ?? []) as unknown as FieldTip[]).map(withCleanBody);
}

/** 화면에 내보내기 전에 고정 안내문만 떼어 낸다(글 자체는 그대로) */
function withCleanBody(tip: FieldTip): FieldTip {
  return { ...tip, body: stripTipBoilerplate(tip.body) };
}

/** 목록 카드의 `후기·팁 N` 배지 — 공고 id 여러 개를 한 번에 센다
 * 기본은 후기용 5분 캐시(REVIEW_REVALIDATE). 화면 서버 렌더는 `{ revalidate: PUBLIC_REVALIDATE }` 를
 * 넘긴다(5분 fetch 가 섞이면 화면 캐시 TTL 이 5분으로 깎인다). `/api/community/counts` 는 0(캐시 없음).
 */
export async function countFieldTips(
  programIds: string[],
  opts: { revalidate?: number } = {},
): Promise<Record<string, number>> {
  const ids = [...new Set(programIds.filter(Boolean))].slice(0, 100);
  if (!ids.length) return {};
  const { data, error } = await publicDb(opts.revalidate ?? REVIEW_REVALIDATE)
    .from("home_program_reviews_public")
    .select("program_id")
    .in("program_id", ids);
  if (error) {
    if (isMissingRelation(error)) noteMissing(error);
    return {};
  }
  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as { program_id: string | null }[]) {
    if (row.program_id) counts[row.program_id] = (counts[row.program_id] ?? 0) + 1;
  }
  return counts;
}

/** 팁 한 줄 요약 — 카드 밖(게시판)에서 쓴다. 문장이 잘려도 말이 되게 마침표에서 끊는다 */
export function tipExcerpt(body: string, max = 120): string {
  const text = stripThirdPerson(String(body ?? "")).replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("다 "), cut.lastIndexOf("요 "));
  if (end >= 40) return cut.slice(0, end + 1).trim() + "…";
  // 마침표가 없으면 낱말 중간에서 끊지 않는다
  const space = cut.lastIndexOf(" ");
  return (space > 30 ? cut.slice(0, space) : cut).trim() + "…";
}
