/**
 * 글의 댓글·답글 API
 *   GET                        → { comments }        후기·꿀팁은 누구나, 건의·제보는 작성자·운영자만(403)
 *   POST  { content, parentId? } → { id }   (답글은 한 단계까지만)  로그인 회원 + 글을 볼 수 있는 사람만
 *   DELETE ?commentId=...      → { ok }     내 댓글만
 */
import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/admin";
import { currentMember } from "@/lib/current-member";
import { createComment, deleteComment, getCommunityPost, listComments } from "@/lib/community";
import { isUuid, maskAuthor, validateCommentInput } from "@/lib/community-rules";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });
const isPrivate = () =>
  NextResponse.json({ error: "건의·제보 글은 작성한 본인과 관리자만 볼 수 있어요", private: true }, { status: 403 });

/** 글을 볼 수 있는 사람인가 — 댓글은 그 글의 일부라 같은 문을 지난다 */
async function canReadPostComments(id: string, viewer: { memberId: string | null; isAdmin?: boolean; fresh?: boolean }) {
  const found = await getCommunityPost(id, viewer);
  if (!found) return { ok: false as const, missing: true };
  if (found.restricted || !found.post) return { ok: false as const, missing: false };
  return { ok: true as const };
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "글을 찾을 수 없어요" }, { status: 404 });
  // 로그인한 회원은 방금 쓴 댓글이 보이도록 캐시를 건너뛴다
  const member = await currentMember().catch(() => null);
  const admin = await currentAdmin().catch(() => null);
  const viewer = { memberId: member?.id ?? null, isAdmin: !!admin, fresh: !!member };
  try {
    const access = await canReadPostComments(id, viewer);
    if (!access.ok) {
      return access.missing ? NextResponse.json({ error: "글을 찾을 수 없어요" }, { status: 404 }) : isPrivate();
    }
    return NextResponse.json({ comments: await listComments(id, viewer) });
  } catch (err) {
    console.error("[api/community/comments GET]", err);
    return NextResponse.json({ error: "댓글을 불러오지 못했어요" }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return NextResponse.json({ error: "글을 찾을 수 없어요" }, { status: 404 });
  const member = await currentMember().catch(() => null);
  if (!member) return unauthorized();

  const body = await req.json().catch(() => ({}));
  const parsed = validateCommentInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const admin = await currentAdmin().catch(() => null);
    const access = await canReadPostComments(id, { memberId: member.id, isAdmin: !!admin, fresh: true });
    if (!access.ok) {
      return access.missing ? NextResponse.json({ error: "글을 찾을 수 없어요" }, { status: 404 }) : isPrivate();
    }
    const { id: commentId } = await createComment(member.id, maskAuthor(member.name), id, parsed.value);
    const comments = await listComments(id, { memberId: member.id, fresh: true });
    return NextResponse.json({ id: commentId, comments });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "";
    // "답글에는 다시 답글을…" 같은 사용자에게 보여 줄 안내는 400 으로
    if (/답글|찾지 못했어요/.test(msg)) return NextResponse.json({ error: msg }, { status: 400 });
    console.error("[api/community/comments POST]", err);
    return NextResponse.json({ error: "댓글을 저장하지 못했어요" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const commentId = req.nextUrl.searchParams.get("commentId") ?? "";
  if (!isUuid(id) || !isUuid(commentId)) return NextResponse.json({ error: "댓글을 찾을 수 없어요" }, { status: 404 });
  const member = await currentMember().catch(() => null);
  if (!member) return unauthorized();
  try {
    const ok = await deleteComment(member.id, id, commentId);
    if (!ok) return NextResponse.json({ error: "내가 쓴 댓글만 지울 수 있어요" }, { status: 403 });
    // 글을 볼 수 없게 바뀌었으면(건의로 분류가 바뀐 글 등) 댓글 목록은 돌려주지 않는다
    const admin = await currentAdmin().catch(() => null);
    const access = await canReadPostComments(id, { memberId: member.id, isAdmin: !!admin, fresh: true });
    if (!access.ok) return NextResponse.json({ ok: true });
    const comments = await listComments(id, { memberId: member.id, fresh: true });
    return NextResponse.json({ ok: true, comments });
  } catch (err) {
    console.error("[api/community/comments DELETE]", err);
    return NextResponse.json({ error: "댓글을 지우지 못했어요" }, { status: 500 });
  }
}
