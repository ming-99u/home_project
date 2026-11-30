/**
 * 게시판 글 하나 — 상세 · 수정 · 삭제
 *   GET                     → { post, comments, loggedIn }
 *                             후기·꿀팁은 누구나, 건의·제보는 **작성자·운영자만**(2026-11-30).
 *                             볼 수 없는 건의·제보는 403 `private` — 제목·본문을 내리지 않는다.
 *   PATCH { title, content, category, tip* }  작성자 본인
 *         { hidden: true|false }              운영자만 (지우지 않고 가리기)
 *   DELETE                  작성자 본인
 */
import { NextRequest, NextResponse } from "next/server";
import { currentMember } from "@/lib/current-member";
import { currentAdmin } from "@/lib/admin";
import { deletePost, getCommunityPost, listComments, setPostHidden, updatePost } from "@/lib/community";
import { isUuid, validatePostInput } from "@/lib/community-rules";

export const dynamic = "force-dynamic";

const notFound = () => NextResponse.json({ error: "글을 찾을 수 없어요" }, { status: 404 });
/** 작성자·운영자만 볼 수 있는 글 — 문이 닫힌 것이지 없는 것이 아니라고 알려 준다 */
const isPrivate = () =>
  NextResponse.json({ error: "건의·제보 글은 작성한 본인과 관리자만 볼 수 있어요", private: true }, { status: 403 });

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return notFound();
  try {
    const member = await currentMember().catch(() => null);
    const admin = await currentAdmin().catch(() => null);
    const viewer = { memberId: member?.id ?? null, isAdmin: !!admin, fresh: !!member };
    const found = await getCommunityPost(id, viewer);
    if (!found) return notFound();
    if (found.restricted || !found.post) return isPrivate();
    // 댓글도 같은 규칙 — 볼 수 있는 글의 댓글만 내려간다
    const comments = await listComments(id, viewer);
    return NextResponse.json({ post: found.post, comments, loggedIn: !!member, isAdmin: !!admin });
  } catch (err) {
    console.error("[api/community/posts/[id] GET]", err);
    return NextResponse.json({ error: "글을 불러오지 못했어요" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return notFound();
  const body = await req.json().catch(() => ({}));

  // 운영자 숨김 — 글 내용과 무관한 별도 조작이라 먼저 처리한다
  if (typeof (body as { hidden?: unknown }).hidden === "boolean") {
    const admin = await currentAdmin().catch(() => null);
    if (!admin) return NextResponse.json({ error: "운영자만 할 수 있어요" }, { status: 403 });
    try {
      await setPostHidden(id, (body as { hidden: boolean }).hidden);
      return NextResponse.json({ ok: true, hidden: (body as { hidden: boolean }).hidden });
    } catch (err) {
      console.error("[api/community/posts/[id] PATCH hidden]", err);
      return NextResponse.json({ error: "숨김 처리하지 못했어요" }, { status: 500 });
    }
  }

  const member = await currentMember().catch(() => null);
  if (!member) return NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });
  const parsed = validatePostInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });
  try {
    const ok = await updatePost(member.id, id, parsed.value);
    if (!ok) return NextResponse.json({ error: "내가 쓴 글만 고칠 수 있어요" }, { status: 403 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[api/community/posts/[id] PATCH]", err);
    return NextResponse.json({ error: "글을 고치지 못했어요" }, { status: 500 });
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return notFound();
  const member = await currentMember().catch(() => null);
  if (!member) return NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });
  try {
    const ok = await deletePost(member.id, id);
    if (!ok) return NextResponse.json({ error: "내가 쓴 글만 지울 수 있어요" }, { status: 403 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[api/community/posts/[id] DELETE]", err);
    return NextResponse.json({ error: "글을 지우지 못했어요" }, { status: 500 });
  }
}
