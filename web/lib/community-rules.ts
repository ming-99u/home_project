/**
 * 회원 게시판 규칙 — **화면에 무엇을 보여 줄지**를 정하는 순수 함수만 모은 곳.
 *
 * 2026-11-30 부터 글·댓글은 **비로그인 방문자에게도 전부 공개**한다(블러·잠금 없음).
 *   - 읽기: 누구나 본문·꿀팁·댓글까지 전체
 *   - 쓰기·수정·삭제: 로그인 회원만 (작성자 본인 글만 고칠 수 있다)
 * 그래서 이 파일에는 "무엇을 가릴지" 정하는 규칙이 없다. 가리는 규칙이 다시 생기면
 * 서버(API)와 화면이 같은 함수를 보게 여기에 둔다.
 *
 * 분류는 `청약 팁·경험`과 `건의·제보` 둘이다. `question`(질문)은 2026-11-30 에 없앤 옛 분류로,
 * 그 전에 남은 글이 있어도 읽을 때 깨지지 않게 타입·라벨에만 남겨 둔다(새로 쓰지는 못한다).
 *
 * 이 파일은 import 가 없다(tests/community-rules.test.cjs 가 그대로 실행한다).
 */

export type CommunityCategory = "review" | "question" | "suggestion";

/** 새 글·탭에서 고를 수 있는 분류 — question 은 옛 글 읽기용이라 여기 없다 */
export type WritableCategory = Exclude<CommunityCategory, "question">;

export const COMMUNITY_CATEGORIES: { value: WritableCategory; label: string; short: string; hint: string }[] = [
  { value: "review", label: "청약 팁·경험", short: "팁", hint: "직접 청약해 본 결과·소요기간·막혔던 점" },
  { value: "suggestion", label: "건의·제보", short: "건의", hint: "잘못된 정보 제보, 사이트에 바라는 점 — 작성한 본인과 관리자만 봐요" },
];

export const CATEGORY_LABEL: Record<CommunityCategory, string> = {
  review: "청약 팁·경험",
  question: "질문",
  suggestion: "건의·제보",
};

/** 청약 결과 선택지 — 자유 입력도 받는다(tip_outcome). 화면에서 빠른 선택으로 보여 준다 */
export const OUTCOME_CHOICES = ["승인", "진행중", "보류", "탈락"] as const;

export const LIMITS = {
  title: 80,
  content: 5000,
  comment: 1000,
  tip: 120,
  /** 목록 미리보기 글자 수 상한 — 2줄이 아주 길어 목록이 무너지지 않게 */
  previewChars: 240,
};

/** 읽기용 — 옛 분류(question)가 남은 글도 그대로 읽는다 */
export function isCategory(v: unknown): v is CommunityCategory {
  return v === "review" || v === "question" || v === "suggestion";
}

/** 쓰기용 — 질문 분류는 없앴다. 새 글은 청약 팁·경험과 건의·제보 둘뿐 */
export function isWritableCategory(v: unknown): v is WritableCategory {
  return v === "review" || v === "suggestion";
}

/** 본문 앞 N줄 — 빈 줄은 세지 않는다. 자른 경우 truncated=true (검색 결과·공유 카드의 설명글에 쓴다) */
export function excerpt(content: string, lines = 2): { text: string; truncated: boolean } {
  const all = String(content ?? "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  let text = all.slice(0, lines).join("\n");
  let truncated = all.length > lines;
  if (text.length > LIMITS.previewChars) {
    text = `${text.slice(0, LIMITS.previewChars).trimEnd()}…`;
    truncated = true;
  }
  return { text, truncated };
}

/**
 * 작성자 표시 이름 — 실명을 그대로 내보내지 않는다.
 * "강민구" → "강○○", 이름이 없으면 "회원". 한 글자면 그대로.
 */
export function maskAuthor(name?: string | null): string {
  const n = String(name ?? "").trim();
  if (!n) return "회원";
  const first = Array.from(n)[0];
  const rest = Math.min(Math.max(Array.from(n).length - 1, 0), 2);
  return rest === 0 ? first : `${first}${"○".repeat(rest)}`;
}

/** 이 글을 고치고 지울 수 있는가 — 작성자 본인만 (운영자는 숨기기만 할 수 있다) */
export function canEdit(post: { member_id?: string | null; memberId?: string | null }, memberId?: string | null): boolean {
  const owner = post.member_id ?? post.memberId ?? null;
  return !!memberId && !!owner && owner === memberId;
}

/**
 * "그 테이블이 없다" 로 읽히는 PostgREST 오류인지 — 025 마이그레이션 전 DB 에서도 화면이 죽지 않게.
 * 42P01 = undefined_table, PGRST205 = 스키마 캐시에 없는 테이블, PGRST204 = 없는 칸.
 */
export function isMissingTable(error: { code?: string; message?: string; details?: string } | null | undefined): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = `${error.message ?? ""} ${error.details ?? ""}`;
  return (
    code === "42P01" ||
    code === "PGRST205" ||
    code === "PGRST204" ||
    /(relation|table) .*does not exist/i.test(msg) ||
    /could not find the (table|relation)/i.test(msg) ||
    /column .* does not exist/i.test(msg)
  );
}

/**
 * "그 칸이 없다" 로 읽히는 PostgREST 오류인지 — 026 마이그레이션 전 DB(source_type 칸 없음)에서도 화면이 죽지 않게.
 * PGRST204 = 스키마 캐시에 없는 칸, 42703 = undefined_column. column 이름을 주면 그 칸인지까지 본다.
 */
export function isMissingColumn(
  error: { code?: string; message?: string; details?: string } | null | undefined,
  column?: string,
): boolean {
  if (!error) return false;
  const code = error.code ?? "";
  const msg = `${error.message ?? ""} ${error.details ?? ""}`;
  const missing = code === "PGRST204" || code === "42703" || /column .* does not exist/i.test(msg) || /could not find the '.*' column/i.test(msg);
  if (!missing) return false;
  return column ? msg.includes(column) || code === "42703" || code === "PGRST204" : true;
}

/**
 * "보여 줄 글이 없는 구간" 인가 — offset 이 총 건수 이상이면 목록 조회는 빈 결과다.
 * Supabase(PostgREST)는 그런 range 요청을 PGRST103(416 Range Not Satisfiable) 오류로 돌려주므로,
 * 조회 전에 이 함수로 걸러 500 이 아니라 빈 목록(`더 보기` 끝)으로 끝낸다.
 */
export function isEmptyRange(offset: number, total: number | null | undefined): boolean {
  return Number.isFinite(offset) && offset > 0 && typeof total === "number" && Number.isFinite(total) && offset >= total;
}

/**
 * range 요청이 만족될 수 없어 생긴 오류인지 — PGRST103 / HTTP 416.
 * 경합(그사이 글이 지워짐)으로도 날 수 있어 조회 뒤에도 한 번 더 본다.
 */
export function isRangeNotSatisfiable(error: { code?: string; message?: string; details?: string } | null | undefined): boolean {
  if (!error) return false;
  if ((error.code ?? "") === "PGRST103") return true;
  const msg = `${error.message ?? ""} ${error.details ?? ""}`;
  return /range not satisfiable/i.test(msg) || /\b416\b/.test(msg);
}

function text(v: unknown, max: number): string {
  return typeof v === "string" ? v.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
}

export interface PostInput {
  category: WritableCategory;
  title: string;
  content: string;
  tipOutcome: string | null;
  tipDuration: string | null;
  tipDocs: string | null;
}

export type Validated<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * 글 작성·수정 입력 검증 — 서버에서만 부른다(클라이언트 검증은 안내용).
 * 청약 팁(review)이 아니면 tip_* 는 버린다 — 건의·제보에 결과 칸이 붙지 않게.
 */
export function validatePostInput(raw: unknown): Validated<PostInput> {
  const body = (raw ?? {}) as Record<string, unknown>;
  if (!isWritableCategory(body.category)) return { ok: false, error: "글 종류를 골라 주세요" };
  const title = text(body.title, LIMITS.title + 1);
  if (title.length < 2) return { ok: false, error: "제목을 2자 이상 적어 주세요" };
  if (title.length > LIMITS.title) return { ok: false, error: `제목은 ${LIMITS.title}자까지 쓸 수 있어요` };
  const content = text(body.content, LIMITS.content + 1);
  if (content.length < 10) return { ok: false, error: "내용을 10자 이상 적어 주세요" };
  if (content.length > LIMITS.content) return { ok: false, error: `내용은 ${LIMITS.content}자까지 쓸 수 있어요` };
  const isReview = body.category === "review";
  const tip = (v: unknown) => {
    const s = text(v, LIMITS.tip);
    return s ? s : null;
  };
  return {
    ok: true,
    value: {
      category: body.category,
      title,
      content,
      tipOutcome: isReview ? tip(body.tipOutcome) : null,
      tipDuration: isReview ? tip(body.tipDuration) : null,
      tipDocs: isReview ? tip(body.tipDocs) : null,
    },
  };
}

/** 댓글·답글 입력 검증 */
export function validateCommentInput(raw: unknown): Validated<{ content: string; parentId: string | null }> {
  const body = (raw ?? {}) as Record<string, unknown>;
  const content = text(body.content, LIMITS.comment + 1);
  if (content.length < 2) return { ok: false, error: "댓글을 2자 이상 적어 주세요" };
  if (content.length > LIMITS.comment) return { ok: false, error: `댓글은 ${LIMITS.comment}자까지 쓸 수 있어요` };
  const parentId = typeof body.parentId === "string" && body.parentId ? body.parentId : null;
  return { ok: true, value: { content, parentId } };
}

/** 목록·상세에 쓰는 짧은 날짜 — "2026-11-24T…" → "2026.11.24" (시간대 변환 없이 날짜만) */
export function shortDate(iso?: string | null): string {
  const s = String(iso ?? "");
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10).replace(/-/g, ".") : "";
}

/** UUID 모양인지 — 주소(/community/[id])로 들어온 값을 DB 에 그대로 넘기지 않게 */
export function isUuid(v: unknown): v is string {
  return typeof v === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

/**
 * 자료 id 모양인지 — 공공임대모아의 `home_programs.id` 는 UUID 가 아니라 `소스:글번호`
 * (예: `cbe_welfare:1569968`). 주소로 들어온 값을 DB 로 그대로 넘기지 않게 글자 종류를 제한한다.
 */
export function isProgramId(v: unknown): v is string {
  return typeof v === "string" && /^[A-Za-z0-9_:-]{3,80}$/.test(v);
}

/**
 * 게시판 주소의 "바로 쓰기" 의도 — `/community?write=1&program_id=…&name=…`.
 * 카드에서 넘어올 때 지원사업을 미리 골라 두려고 쓴다. program_id 가 UUID 가 아니면 버린다
 * (주소에 실린 값을 DB 로 그대로 넘기지 않는다).
 */
export interface WriteIntent {
  /** 작성 폼을 바로 열까 */
  write: boolean;
  /** 미리 골라 둘 지원사업 id (선택) */
  programId: string | null;
  /** 그 사업 이름 — 보여 주기용. id 가 없으면 쓰지 않는다 */
  programName: string | null;
}

export function parseWriteIntent(search: string): WriteIntent {
  const q = new URLSearchParams(String(search ?? "").replace(/^\?/, ""));
  const write = q.get("write") === "1" || q.get("write") === "true";
  const rawId = (q.get("program_id") ?? "").trim();
  const programId = isProgramId(rawId) ? rawId : null;
  const name = (q.get("name") ?? "").trim().slice(0, 120);
  return { write, programId, programName: programId && name ? name : null };
}

/**
 * 게시판 주소가 처음에 열 분류 — `/community?category=suggestion`.
 * 문의·오류 제보·개인정보 문의를 "건의·제보"로 바로 보내는 안내(/contact·/privacy·/terms)가 쓴다.
 * 읽기용 옛 분류(question)나 모르는 값이 오면 전체 목록(null) 그대로 둔다.
 */
export function parseCategoryParam(search: string): WritableCategory | null {
  const q = new URLSearchParams(String(search ?? "").replace(/^\?/, ""));
  const v = (q.get("category") ?? "").trim();
  return isWritableCategory(v) ? v : null;
}

/**
 * 글을 볼 수 있는 사람 — `건의·제보` 는 **작성한 본인과 운영자**만 읽는다(2026-11-30).
 *
 * 건의·제보에는 개인 사정(계정·신청 상황·연락처)이 적히기 쉬워서 공개 목록에 두지 않는다.
 * 청약 팁·경험과 옛 질문(question) 글은 지금처럼 누구나 읽는다.
 * 화면·API·목록 필터가 모두 이 판단 하나를 보게 여기에 둔다(서버와 클라이언트 둘 다 임포트 없는 순수 함수).
 */
export function canReadPost(
  post: { category: CommunityCategory; memberId: string | null | undefined },
  viewer: { memberId: string | null; isAdmin?: boolean },
): boolean {
  if (post.category !== "suggestion") return true;
  if (viewer.isAdmin) return true;
  return !!viewer.memberId && !!post.memberId && post.memberId === viewer.memberId;
}

/**
 * 목록 쿼리에 걸 "볼 수 있는 글" 조건 — canReadPost 와 같은 판단을 SQL 필터로 옮긴 것.
 *  - 운영자: 조건 없음(null)
 *  - 로그인 회원: 청약 팁·질문 전부 + 내가 쓴 건의·제보
 *  - 비로그인: 건의·제보 제외
 * PostgREST 의 or 식이므로 회원 id 는 UUID 모양일 때만 넣고, 아니면 비로그인과 같게 본다.
 */
export function visibleFilter(viewer: { memberId: string | null; isAdmin?: boolean }): { or?: string; notCategory?: CommunityCategory } | null {
  if (viewer.isAdmin) return null;
  const me = viewer.memberId && isUuid(viewer.memberId) ? viewer.memberId : null;
  if (!me) return { notCategory: "suggestion" };
  // "청약 팁·질문이거나, 내가 쓴 글" — 건의·제보 중에서는 내 글만 남는다(중첩 and 없이 단순한 모양)
  return { or: `category.neq.suggestion,member_id.eq.${me}` };
}
