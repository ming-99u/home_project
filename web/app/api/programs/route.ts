import { NextRequest, NextResponse } from "next/server";
import { listPrograms } from "@/lib/db";
import { AGENCIES, normalizeSido } from "@/lib/regions";
import { CATEGORIES } from "@/lib/constants";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const cat = searchParams.get("cat") || "전체";
  const q = searchParams.get("q") || "";
  const region = searchParams.get("region") || "";
  const sort = searchParams.get("sort") || "latest";
  const pageSize = Math.min(parseInt(searchParams.get("pageSize") || "30", 10) || 30, 100);
  const offset = searchParams.get("offset") || "";
  const agencyRaw = (searchParams.get("agency") || "").toUpperCase();

  // 허용 목록 검증
  const validCat =
    cat !== "전체" && (CATEGORIES as readonly string[]).includes(cat) ? cat : null;
  const validRegion = normalizeSido(region);
  const validAgency = (AGENCIES as readonly string[]).includes(agencyRaw) ? agencyRaw : null;

  try {
    const data = await listPrograms({
      includeCommon: searchParams.get("common") === "1",
      cat: validCat,
      agency: validAgency,
      q,
      region: validRegion,
      sort,
      pageSize,
      offset,
    });

    return NextResponse.json(data, {
      headers: { "Cache-Control": "s-maxage=300, stale-while-revalidate" },
    });
  } catch (err) {
    console.error("[api/programs]", err);
    const message = err instanceof Error ? err.message : String(err);
    const unavailable = /gateway timeout|fetch failed|timed out|timeout/i.test(message);
    return NextResponse.json(
      {
        error: unavailable
          ? "자료 서버가 응답하지 않습니다. Supabase 프로젝트 상태를 확인해 주세요."
          : "데이터를 불러올 수 없습니다",
        code: unavailable ? "DATA_PROVIDER_UNAVAILABLE" : "PROGRAMS_QUERY_FAILED",
      },
      { status: unavailable ? 503 : 500, headers: { "Retry-After": "30" } }
    );
  }
}
