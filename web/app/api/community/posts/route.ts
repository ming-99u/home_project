/**
 * 회원 게시판 글 API
 *   GET  ?program_id=&category=&limit=&offset=   → { items, lockedCount, total, ready }
 *        후기·꿀팁은 누구나 읽는다. 건의·제보는 **작성자 본인과 운영자에게만** 내려간다
 *        (목록·검색·total 어디에도 남의 건의는 들어가지 않는다 — 2026-11-30)
 *   POST { category, title, content, tip*, program_id? }  → { id }   로그인 회원만
 */
import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/admin";
import { currentMember } from "@/lib/current-member";
import {
  createPost, findProgramRef, listBoardPosts, listProgramPosts,
} from "@/lib/community";
import { isCategory, maskAuthor, validatePostInput } from "@/lib/community-rules";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  try {
    const memberId = await currentMember().then((m) => m?.id ?? null).catch(() => null);
    const admin = await currentAdmin().catch(() => null);
    // 로그인 회원은 캐시를 건너뛴다 — 방금 쓴 글·댓글이 바로 보여야 한다
    const viewer = { memberId, isAdmin: !!admin, fresh: !!memberId };
    const programId = p.get("program_id");
    const catParam = p.get("category");
    const category = isCategory(catParam) ? catParam : null;
    const result = programId
      ? await listProgramPosts(programId, viewer)
      : await listBoardPosts(
          { category, limit: Number(p.get("limit") ?? 20), offset: Number(p.get("offset") ?? 0) },
          viewer,
        );
    return NextResponse.json({ ...result, loggedIn: !!memberId });
  } catch (err) {
    console.error("[api/community/posts GET]", err);
    return NextResponse.json({ error: "글을 불러오지 못했어요" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const member = await currentMember().catch(() => null);
  if (!member) return NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const parsed = validatePostInput(body);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: 400 });

  try {
    // program_id 가 오면 실제 사업을 확인하고 이름·슬러그를 서버가 채운다(클라이언트가 보낸 이름을 믿지 않는다)
    const rawProgramId = (body as { program_id?: unknown }).program_id;
    const program = typeof rawProgramId === "string" && rawProgramId ? await findProgramRef(rawProgramId) : null;
    if (typeof rawProgramId === "string" && rawProgramId && !program) {
      return NextResponse.json({ error: "자료를 찾지 못했어요" }, { status: 400 });
    }
    const { id } = await createPost(member.id, maskAuthor(member.name), parsed.value, program);
    return NextResponse.json({ id });
  } catch (err) {
    console.error("[api/community/posts POST]", err);
    return NextResponse.json({ error: "글을 저장하지 못했어요" }, { status: 500 });
  }
}
