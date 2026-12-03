import { NextRequest, NextResponse } from "next/server";
import { listProgramsByIds } from "@/lib/db";
import { corsHeaders } from "@/lib/api-guard";

/** 비회원 찜 목록 — 브라우저에 저장된 id 로 공개 카드 정보만 돌려준다 (최대 50개) */
export async function GET(req: NextRequest) {
  const ids = (req.nextUrl.searchParams.get("ids") || "").split(",").map((s) => s.trim()).filter(Boolean).slice(0, 50);
  if (ids.length === 0) return NextResponse.json({ programs: [] }, { headers: corsHeaders(req) });
  try {
    const programs = await listProgramsByIds(ids);
    return NextResponse.json({ programs }, { headers: { ...corsHeaders(req), "Cache-Control": "private, no-store" } });
  } catch (err) {
    console.error("[api/programs/by-ids]", err);
    return NextResponse.json({ error: "찜 목록을 불러오지 못했어요" }, { status: 500 });
  }
}
