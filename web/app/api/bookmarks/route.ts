/**
 * 찜하기 API (로그인 필요)
 *   GET              → { ids }            찜한 사업 id 목록
 *   GET ?full=1      → { ids, programs }  마이페이지 목록용
 *   POST { ids }     → 찜 추가 (여러 개 가능 — 로그인 전 브라우저에 저장한 찜을 옮길 때)
 *   DELETE { id }    → 찜 해제
 */
import { NextRequest, NextResponse } from "next/server";
import { addBookmarks, listBookmarkIds, listBookmarkedPrograms, removeBookmark } from "@/lib/db";
import { currentMemberId } from "@/lib/current-member";

export const dynamic = "force-dynamic";

const unauthorized = () => NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length <= 100;

export async function GET(req: NextRequest) {
  try {
    const memberId = await currentMemberId();
    if (!memberId) return unauthorized();
    if (req.nextUrl.searchParams.get("full") === "1") {
      const programs = await listBookmarkedPrograms(memberId);
      return NextResponse.json({ ids: programs.map((p) => p.id), programs });
    }
    return NextResponse.json({ ids: await listBookmarkIds(memberId) });
  } catch (err) {
    console.error("[api/bookmarks GET]", err);
    return NextResponse.json({ error: "찜 목록을 불러오지 못했어요" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const memberId = await currentMemberId();
    if (!memberId) return unauthorized();
    const body = await req.json().catch(() => ({}));
    const ids = (Array.isArray(body.ids) ? body.ids : [body.id]).filter(isId);
    if (ids.length === 0) return NextResponse.json({ error: "사업 id 가 필요해요" }, { status: 400 });
    await addBookmarks(memberId, ids);
    return NextResponse.json({ ids: await listBookmarkIds(memberId) });
  } catch (err) {
    console.error("[api/bookmarks POST]", err);
    return NextResponse.json({ error: "찜하지 못했어요" }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const memberId = await currentMemberId();
    if (!memberId) return unauthorized();
    const body = await req.json().catch(() => ({}));
    if (!isId(body.id)) return NextResponse.json({ error: "사업 id 가 필요해요" }, { status: 400 });
    await removeBookmark(memberId, body.id);
    return NextResponse.json({ ids: await listBookmarkIds(memberId) });
  } catch (err) {
    console.error("[api/bookmarks DELETE]", err);
    return NextResponse.json({ error: "찜을 해제하지 못했어요" }, { status: 500 });
  }
}
