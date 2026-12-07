/**
 * 회원 게시판(후기·꿀팁 / 건의·제보) — DB 접근은 이 파일 하나로 모은다.
 *
 * 지키는 것
 *  1) **후기·꿀팁 글과 댓글은 누구나 읽는다**(2026-11-30). 본문·꿀팁을 가리거나 비우지 않고 그대로 내보낸다.
 *     **건의·제보는 작성한 본인과 운영자만** 본다 — 목록·집계·상세·댓글 어디에도 남에게 내려가지 않는다
 *     (판단은 community-rules 의 canReadPost·visibleFilter 하나). 쓰기·수정·삭제는 로그인 회원(수정·삭제는 작성자 본인)이다.
 *  2) 025 마이그레이션 전 DB(테이블 없음)에서도 500 이 나지 않는다 — 빈 목록 + ready:false.
 *  3) 개인정보 코드(lib/pii.ts)를 임포트하지 않는다. 작성자 이름은 화면에 내보내지 않는다 —
 *     DB 의 author_label 은 구분용으로만 남기고(회원 = 김○○, 수집 후기 = 익명(evan)),
 *     화면·API 로는 늘 "익명" 하나로 내보낸다(DISPLAY_AUTHOR).
 *  4) 읽기는 ISR 페이지가 부를 수 있게 캐시 클라이언트(publicDb), 쓰기·로그인 화면용 읽기는 db(no-store).
 *     후기·게시판 공개 읽기만 REVIEW_REVALIDATE(5분) 캐시를 쓴다 — 공고(30분)와 주기를 나눈다.
 */
import { db, publicDb, REVIEW_REVALIDATE } from "./supabase";
import { DETAIL_STATUS } from "./program-status";
import {
  canReadPost,
  excerpt,
  isCategory,
  isEmptyRange,
  isMissingColumn,
  isMissingTable,
  isRangeNotSatisfiable,
  visibleFilter,
  type CommunityCategory,
  type PostInput,
} from "./community-rules";

export type { CommunityCategory, CommunityPost, CommunityComment, PostList } from "./community-types";
import type { CommunityPost, CommunityComment, PostList } from "./community-types";

/**
 * 화면에 보이는 작성자 — 누가 썼든 늘 "익명".
 * DB 의 author_label("익명(evan)", "김○○")은 글이 회원 글인지 수집 후기인지 구분하려고 남겨 두는 값이고,
 * 읽는 사람에게는 어느 쪽도 드러내지 않는다.
 */
const DISPLAY_AUTHOR = "익명";

/** 026 이전 DB 에도 있는 칸 */
const POST_COLS_BASE =
  "id,program_id,program_name,program_slug,member_id,author_label,category,title,content," +
  "tip_outcome,tip_duration,tip_docs,comment_count,created_at,updated_at,is_hidden";
/** 026(source_type) 이후 — 회원이 쓴 글과 파이프라인이 채운 후기 글을 구분한다(화면에는 드러내지 않는다) */
const POST_COLS_FULL = `${POST_COLS_BASE},source_type`;

/** source_type 칸이 있는지 — 처음 한 번만 알아내고 프로세스에 기억한다(026 전 DB 는 계속 빠내고 읽는다) */
let sourceTypeColumn: boolean | null = null;

interface PostQueryResult {
  data: unknown;
  error: unknown;
  count?: number | null;
}

/**
 * 글 조회 한 번 — source_type 칸이 없으면(026 전) 그 칸만 빼고 다시 읽는다.
 * 칸 하나 때문에 게시판 전체가 "준비 중" 으로 떨어지지 않게 하려는 것.
 */
async function runPostQuery<R extends PostQueryResult>(run: (cols: string) => PromiseLike<R>): Promise<R> {
  const first = await run(sourceTypeColumn === false ? POST_COLS_BASE : POST_COLS_FULL);
  const err = first.error as { code?: string; message?: string; details?: string } | null;
  if (!err) {
    sourceTypeColumn = true;
    return first;
  }
  if (sourceTypeColumn !== false && isMissingColumn(err, "source_type")) {
    sourceTypeColumn = false;
    return run(POST_COLS_BASE);
  }
  return first;
}

interface PostRow {
  id: string;
  program_id: string | null;
  program_name: string | null;
  program_slug: string | null;
  member_id: string;
  author_label: string | null;
  category: string;
  title: string;
  content: string;
  tip_outcome: string | null;
  tip_duration: string | null;
  tip_docs: string | null;
  comment_count: number | null;
  created_at: string;
  updated_at: string | null;
  is_hidden: boolean | null;
  /** 026 — member = 회원 작성 / web_summary = 파이프라인이 채운 후기 글 (026 전 DB 면 없음) */
  source_type?: string | null;
}

interface CommentRow {
  id: string;
  post_id: string;
  parent_id: string | null;
  member_id: string;
  author_label: string | null;
  content: string;
  created_at: string;
}

/** 화면에 그대로 넘기는 글 (정의는 lib/community-types.ts) */

export interface Viewer {
  memberId: string | null;
  /** 운영자면 건의·제보도 전부 본다 (세션 `isAdmin` / currentAdmin()) */
  isAdmin?: boolean;
  /** true 면 캐시를 건너뛴다 — 로그인 회원 화면·글 쓴 직후 조회 */
  fresh?: boolean;
  /**
   * 공개 읽기 캐시 TTL(초). 기본은 REVIEW_REVALIDATE(5분) — 새 글이 5분 안에 보인다.
   * 화면 서버 렌더는 PUBLIC_REVALIDATE 를 넘긴다: 페이지 캐시 TTL 이 이 fetch TTL 로 깎이므로
   * 5분이면 배포 전 캐시가 5분마다 STALE 이 되어 간헐 500 의 원인이 된다(docs/isr-cache.md).
   * 새 글·댓글은 화면이 브라우저에서 /api/community 로 받아 덮으므로 첫 그림이 낡아도 된다.
   */
  revalidate?: number;
}

/** 테이블이 없을 때(025 이전) 조용히 빈 목록을 준다 — 로그는 한 번만 */
let warnedMissing = false;
function noteMissing(where: string, err: { code?: string; message?: string }) {
  if (warnedMissing) return;
  warnedMissing = true;
  console.warn(`[community] 게시판 테이블이 없습니다(${where}) — 025_community_reviews.sql 을 실행하면 켜집니다:`, err.message);
}

/**
 * 공개 읽기용 클라이언트 — 후기·게시판은 5분 캐시(REVIEW_REVALIDATE).
 * 로그인 회원 화면·글 쓴 직후(fresh)는 방금 쓴 글이 바로 보여야 하므로 캐시를 건너뛴다.
 */
function client(viewer: Viewer) {
  return viewer.fresh ? db() : publicDb(viewer.revalidate ?? REVIEW_REVALIDATE);
}

function categoryOf(v: string): CommunityCategory {
  // 옛 분류(question)가 남아 있어도 그대로 읽는다 — 라벨은 CATEGORY_LABEL 이 정한다
  return isCategory(v) ? v : "review";
}

/**
 * 목록·집계 쿼리에 "볼 수 있는 글" 조건을 건다 — 건의·제보는 작성자 본인과 운영자만(2026-11-30).
 * 판단 자체는 community-rules 의 visibleFilter 하나를 본다(화면·API 와 같은 규칙).
 */
function withVisibility<T>(q: T, viewer: Viewer): T {
  const f = visibleFilter({ memberId: viewer.memberId, isAdmin: viewer.isAdmin });
  if (!f) return q;
  const qq = q as unknown as { or: (s: string) => T; neq: (c: string, v: string) => T };
  if (f.or) return qq.or(f.or);
  if (f.notCategory) return qq.neq("category", f.notCategory);
  return q;
}

/**
 * 행 → 화면용 글.
 *  볼 수 있는 사람에게는 **본문 전문과 꿀팁을 그대로** 내보낸다(2026-11-30 부터 잠금 없음).
 *  건의·제보는 이 함수에 오기 전에 canReadPost 로 걸러진다.
 *  excerpt 는 목록 한 줄 소개와 검색·공유 카드의 설명글에 쓴다.
 */
function toPost(row: PostRow, viewer: Viewer): CommunityPost {
  const content = row.content ?? "";
  const ex = excerpt(content);
  return {
    id: row.id,
    category: categoryOf(row.category),
    title: row.title,
    body: content,
    excerpt: ex.text,
    author: DISPLAY_AUTHOR,
    mine: !!viewer.memberId && row.member_id === viewer.memberId,
    programId: row.program_id,
    programName: row.program_name,
    programSlug: row.program_slug,
    tips: { outcome: row.tip_outcome, duration: row.tip_duration, docs: row.tip_docs },
    commentCount: row.comment_count ?? 0,
    createdAt: row.created_at,
    sourceType: row.source_type === "web_summary" ? "web_summary" : "member",
  };
}

// ── 자료 상세 — 그 자료의 후기·건의 ────────────────────────
/** 상세 페이지 칸에 보여 줄 만큼만 (최신 20건). 모두 전문 */
export async function listProgramPosts(programId: string, viewer: Viewer): Promise<PostList> {
  if (!programId) return { items: [], lockedCount: 0, total: 0, reviewTotal: 0, ready: true };
  const { data, error, count } = await runPostQuery((cols) =>
    withVisibility(
      client(viewer)
        .from("home_community_posts")
        .select(cols, { count: "exact" })
        .eq("program_id", programId)
        .eq("is_hidden", false)
        .order("created_at", { ascending: false })
        .limit(20),
      viewer,
    ),
  );
  if (error) {
    if (isMissingTable(error)) {
      noteMissing("listProgramPosts", error);
      return { items: [], lockedCount: 0, total: 0, reviewTotal: 0, ready: false };
    }
    throw new Error(`게시판 글 조회 실패: ${error.message}`);
  }
  const rows = (data ?? []) as unknown as PostRow[];
  const items = rows.map((r) => toPost(r, viewer));
  // 상단 메타의 "회원 후기 N" — 건의·제보는 빼고 후기·꿀팁만 센다(실패하면 0, 화면은 그대로)
  const reviewTotal = await countReviewsByProgram([programId]).then((m) => m[programId] ?? 0).catch(() => 0);
  return { items, lockedCount: 0, total: count ?? rows.length, reviewTotal, ready: true };
}

/**
 * 자료 id 목록 → **공개된 회원 후기·꿀팁 수** (없으면 0). 카드의 `후기 N` 배지가 쓴다.
 *
 * PostgREST 는 group by 를 주지 않으므로 해당 사업들의 후기 행(program_id 만)을 한 번에 받아 여기서 센다.
 * 목록 한 페이지(수십 건) 분량이라 한 번의 조회로 충분하다. 테이블이 없거나(025 전) 실패하면 빈 객체 —
 * 배지만 빠지고 목록·상세는 그대로 뜬다.
 *
 * 캐시는 기본 5분(REVIEW_REVALIDATE). 자료 상세 페이지(`/post/[slug]`) 본문에서 부를 때만
 * `{ revalidate: PUBLIC_REVALIDATE }` 를 넘긴다 — 5분 fetch 가 섞이면 그 페이지의 30분 캐시가 깎인다.
 */
export async function countReviewsByProgram(
  programIds: string[],
  opts: { revalidate?: number } = {},
): Promise<Record<string, number>> {
  const ids = Array.from(new Set(programIds.filter(Boolean))).slice(0, 100);
  if (!ids.length) return {};
  const { data, error } = await publicDb(opts.revalidate ?? REVIEW_REVALIDATE)
    .from("home_community_posts")
    .select("program_id")
    .eq("category", "review")
    .eq("is_hidden", false)
    .in("program_id", ids)
    .limit(5000);
  if (error) {
    if (isMissingTable(error)) noteMissing("countReviewsByProgram", error);
    else console.warn("[community] 후기 수 집계 실패 — 배지를 건너뜁니다:", error.message);
    return {};
  }
  const counts: Record<string, number> = {};
  for (const row of (data ?? []) as { program_id: string | null }[]) {
    if (row.program_id) counts[row.program_id] = (counts[row.program_id] ?? 0) + 1;
  }
  return counts;
}

// ── 전체 게시판 ───────────────────────────────────────────────
/** /community 목록 — 누구나 전문. (목록 카드가 줄 수로 접어 보여 주는 것은 화면의 일이다) */
export async function listBoardPosts(
  opts: { category?: CommunityCategory | null; limit?: number; offset?: number },
  viewer: Viewer,
): Promise<PostList> {
  const limit = Math.min(Math.max(opts.limit ?? 20, 1), 50);
  const offset = Math.max(Math.floor(Number(opts.offset ?? 0)) || 0, 0);
  // offset 이 총 건수를 넘으면(글 0건 포함) 보여 줄 글이 없다. 그대로 range 조회하면
  // Supabase 가 416(PGRST103)을 돌려주고 API 가 500 이 된다 — 먼저 세어 보고 빈 목록으로 끝낸다.
  if (offset > 0) {
    const total = await countBoardPosts(opts.category ?? null, viewer);
    if (total !== null && isEmptyRange(offset, total)) return { items: [], lockedCount: 0, total, ready: true };
  }
  const { data, error, count } = await runPostQuery((cols) => {
    let q = withVisibility(
      client(viewer)
        .from("home_community_posts")
        .select(cols, { count: "exact" })
        .eq("is_hidden", false)
        .order("created_at", { ascending: false })
        .range(offset, offset + limit - 1),
      viewer,
    );
    if (opts.category) q = q.eq("category", opts.category);
    return q;
  });
  if (error) {
    if (isMissingTable(error)) {
      noteMissing("listBoardPosts", error);
      return { items: [], lockedCount: 0, total: 0, ready: false };
    }
    if (isRangeNotSatisfiable(error)) {
      // 그사이 글이 지워져 range 가 만족되지 않은 경우 — 오류가 아니라 "마지막 페이지" 다
      const total = (await countBoardPosts(opts.category ?? null, viewer)) ?? 0;
      return { items: [], lockedCount: 0, total, ready: true };
    }
    throw new Error(`게시판 글 조회 실패: ${error.message}`);
  }
  const rows = (data ?? []) as unknown as PostRow[];
  const items = rows.map((r) => toPost(r, viewer));
  return { items, lockedCount: 0, total: count ?? rows.length, ready: true };
}

/** 전체 게시판 글 수 — `더 보기` 가 넘어간 구간(offset >= total)을 판정할 때 쓴다. 셀 수 없으면 null */
async function countBoardPosts(category: CommunityCategory | null, viewer: Viewer): Promise<number | null> {
  let q = withVisibility(
    client(viewer).from("home_community_posts").select("id", { count: "exact", head: true }).eq("is_hidden", false),
    viewer,
  );
  if (category) q = q.eq("category", category);
  const { count, error } = await q;
  if (error) return null; // 셀 수 없으면(표 없음·일시 오류) 원래 조회로 넘겨 표 없음·오류 처리를 그대로 하게 둔다
  return count ?? 0;
}

/**
 * 글 하나 — 없거나(숨김 포함) 주소가 틀리면 null.
 *
 * `건의·제보` 는 **작성자 본인과 운영자만** 볼 수 있다(2026-11-30). 그 외에는 `post` 대신 `restricted: true` 를
 * 돌려준다 — 제목·본문을 한 글자도 내보내지 않는다(캐시된 상세 페이지·API 응답 포함).
 */
export interface PostLookup {
  /** 볼 수 있는 글 — 볼 수 없으면 null */
  post: CommunityPost | null;
  /** 글은 있는데 내가 볼 수 없다 (비공개 건의·제보) */
  restricted: boolean;
  hasComments: number;
}

export async function getCommunityPost(id: string, viewer: Viewer): Promise<PostLookup | null> {
  const { data, error } = await runPostQuery((cols) =>
    client(viewer).from("home_community_posts").select(cols).eq("id", id).eq("is_hidden", false).maybeSingle(),
  );
  if (error) {
    if (isMissingTable(error)) {
      noteMissing("getCommunityPost", error);
      return null;
    }
    throw new Error(`게시판 글 조회 실패: ${error.message}`);
  }
  if (!data) return null;
  const row = data as unknown as PostRow;
  const category = categoryOf(row.category);
  if (!canReadPost({ category, memberId: row.member_id }, viewer)) {
    return { post: null, restricted: true, hasComments: 0 };
  }
  return { post: toPost(row, viewer), restricted: false, hasComments: row.comment_count ?? 0 };
}

// ── 쓰기 ─────────────────────────────────────────────────────
export interface ProgramRef {
  id: string;
  name: string | null;
  slug: string | null;
}

/**
 * 사업명·슬러그 스냅샷 — 프로그램이 실제로 있는지 서버에서 확인한다(클라이언트가 보낸 이름을 믿지 않는다).
 * 상세 페이지가 열리는 글만 받는다 — AI 가공 대기(pending)·건너뜀(skipped) 글의 이름이 게시글에 실리지 않게.
 */
export async function findProgramRef(programId: string): Promise<ProgramRef | null> {
  const { data, error } = await db().from("home_programs").select("id,name,slug").eq("id", programId).in("status", DETAIL_STATUS).limit(1).maybeSingle();
  if (error) throw new Error(`자료 조회 실패: ${error.message}`);
  return (data as ProgramRef | null) ?? null;
}

export async function createPost(
  memberId: string,
  authorLabel: string,
  input: PostInput,
  program: ProgramRef | null,
): Promise<{ id: string }> {
  const row = {
    program_id: program?.id ?? null,
    program_name: program?.name ?? null,
    program_slug: program?.slug ?? null,
    member_id: memberId,
    author_label: authorLabel,
    category: input.category,
    title: input.title,
    content: input.content,
    tip_outcome: input.tipOutcome,
    tip_duration: input.tipDuration,
    tip_docs: input.tipDocs,
  };
  const { data, error } = await db().from("home_community_posts").insert(row).select("id").single();
  if (error) throw new Error(`글 저장 실패: ${error.message}`);
  return { id: (data as { id: string }).id };
}

/** 수정 — **본인 글만** (id + member_id 조건을 함께 건다. 남의 글이면 0행) */
export async function updatePost(memberId: string, id: string, input: PostInput): Promise<boolean> {
  const { data, error } = await db()
    .from("home_community_posts")
    .update({
      category: input.category,
      title: input.title,
      content: input.content,
      tip_outcome: input.tipOutcome,
      tip_duration: input.tipDuration,
      tip_docs: input.tipDocs,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("member_id", memberId)
    .select("id");
  if (error) throw new Error(`글 수정 실패: ${error.message}`);
  return (data ?? []).length > 0;
}

/** 삭제 — 본인 글만. 댓글은 FK CASCADE 로 함께 지워진다 */
export async function deletePost(memberId: string, id: string): Promise<boolean> {
  const { data, error } = await db()
    .from("home_community_posts")
    .delete()
    .eq("id", id)
    .eq("member_id", memberId)
    .select("id");
  if (error) throw new Error(`글 삭제 실패: ${error.message}`);
  return (data ?? []).length > 0;
}

/** 운영자 숨김 — 지우지 않고 목록·상세에서만 뺀다 */
export async function setPostHidden(id: string, hidden: boolean): Promise<void> {
  const { error } = await db().from("home_community_posts").update({ is_hidden: hidden }).eq("id", id);
  if (error) throw new Error(`글 숨김 처리 실패: ${error.message}`);
}

/** 운영자·작성자에게 보여 줄 신고·숨김 상태 확인용 */
export async function isPostOwner(id: string, memberId: string): Promise<boolean> {
  const { data, error } = await db().from("home_community_posts").select("member_id").eq("id", id).limit(1).maybeSingle();
  if (error) throw new Error(`글 확인 실패: ${error.message}`);
  return !!data && (data as { member_id: string }).member_id === memberId;
}

// ── 댓글 ─────────────────────────────────────────────────────
/**
 * 댓글 목록 — **누구나 읽는다**(2026-11-30 부터). 쓰기·삭제만 로그인 회원이다(라우트가 확인).
 * 답글은 부모 아래로 묶어 준다. 볼 사람이 없으면 로그인 여부만 다르고 내용은 같다.
 */
export async function listComments(postId: string, viewer: Viewer): Promise<CommunityComment[]> {
  const { data, error } = await client(viewer)
    .from("home_community_comments")
    .select("id,post_id,parent_id,member_id,author_label,content,created_at")
    .eq("post_id", postId)
    .eq("is_hidden", false)
    .order("created_at", { ascending: true })
    .limit(200);
  if (error) {
    if (isMissingTable(error)) {
      noteMissing("listComments", error);
      return [];
    }
    throw new Error(`댓글 조회 실패: ${error.message}`);
  }
  const rows = (data ?? []) as CommentRow[];
  const toComment = (r: CommentRow): CommunityComment => ({
    id: r.id,
    body: r.content,
    author: DISPLAY_AUTHOR,
    mine: !!viewer.memberId && r.member_id === viewer.memberId,
    createdAt: r.created_at,
    replies: [],
  });
  const tops = rows.filter((r) => !r.parent_id).map(toComment);
  const byId = new Map(tops.map((c) => [c.id, c]));
  for (const r of rows) {
    if (!r.parent_id) continue;
    byId.get(r.parent_id)?.replies.push(toComment(r));
  }
  return tops;
}

/** 댓글·답글 작성 — 답글은 같은 글의 일반 댓글에만 달 수 있다(2단계까지만) */
export async function createComment(
  memberId: string,
  authorLabel: string,
  postId: string,
  input: { content: string; parentId: string | null },
): Promise<{ id: string }> {
  if (input.parentId) {
    const { data, error } = await db()
      .from("home_community_comments")
      .select("id,post_id,parent_id")
      .eq("id", input.parentId)
      .maybeSingle();
    if (error) throw new Error(`댓글 확인 실패: ${error.message}`);
    const parent = data as { id: string; post_id: string; parent_id: string | null } | null;
    if (!parent || parent.post_id !== postId) throw new Error("답글을 달 댓글을 찾지 못했어요");
    if (parent.parent_id) throw new Error("답글에는 다시 답글을 달 수 없어요");
  }
  const { data, error } = await db()
    .from("home_community_comments")
    .insert({
      post_id: postId,
      parent_id: input.parentId,
      member_id: memberId,
      author_label: authorLabel,
      content: input.content,
    })
    .select("id")
    .single();
  if (error) throw new Error(`댓글 저장 실패: ${error.message}`);
  await recountComments(postId);
  return { id: (data as { id: string }).id };
}

/** 댓글 삭제 — 본인 댓글만 */
export async function deleteComment(memberId: string, postId: string, commentId: string): Promise<boolean> {
  const { data, error } = await db()
    .from("home_community_comments")
    .delete()
    .eq("id", commentId)
    .eq("post_id", postId)
    .eq("member_id", memberId)
    .select("id");
  if (error) throw new Error(`댓글 삭제 실패: ${error.message}`);
  const deleted = (data ?? []).length > 0;
  if (deleted) await recountComments(postId);
  return deleted;
}

/** comment_count 캐시를 실제 개수로 맞춘다 — 실패해도 댓글 자체는 남으므로 치명적이지 않다 */
async function recountComments(postId: string): Promise<void> {
  try {
    const { count } = await db()
      .from("home_community_comments")
      .select("id", { count: "exact", head: true })
      .eq("post_id", postId)
      .eq("is_hidden", false);
    await db()
      .from("home_community_posts")
      .update({ comment_count: count ?? 0 })
      .eq("id", postId);
  } catch (err) {
    console.error("[community] 댓글 수 갱신 실패:", err);
  }
}
