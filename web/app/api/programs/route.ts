import { NextRequest, NextResponse } from "next/server";
import { listPrograms } from "@/lib/db";
import { programPageSize } from "@/lib/program-page";
import { corsHeaders, guardOffsetTraversal } from "@/lib/api-guard";
import { AGENCIES, normalizeSido } from "@/lib/regions";
import { CATEGORIES } from "@/lib/constants";

/**
 * 공개 목록 API — `limit`(또는 pageSize)·`offset` 으로 나눠 읽는다.
 *
 * 2026-12-12: 예전에는 `pageSize` 만 받고 상한이 30건이라, `?limit=100` 으로 불러도 30건만 왔고
 * 총계(total)도 없어 에이전트가 "전체 38건 중 30건"을 전부로 읽었다. 이제 `limit` 을 받아 최대 200건까지
 * 돌려주고, 응답에 `total`·`limit`·`offset` 을 함께 넣는다.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const cat = searchParams.get("cat") || "전체";
  const q = searchParams.get("q") || "";
  const region = searchParams.get("region") || "";
  const sort = searchParams.get("sort") || "deadline";
  const requested = searchParams.get("limit") ?? searchParams.get("pageSize");
  const pageSize = programPageSize(requested);
  const offset = searchParams.get("offset") || "";
  const agencyRaw = (searchParams.get("agency") || "").toUpperCase();

  // 허용 목록 검증
  const validCat =
    cat !== "전체" && (CATEGORIES as readonly string[]).includes(cat) ? cat : null;
  const validRegion = normalizeSido(region);
  const validAgency = (AGENCIES as readonly string[]).includes(agencyRaw) ? agencyRaw : null;

  // 잦은 offset 순회 차단 — DB 를 읽기 전에 끝낸다. offset 0(첫 장·필터 변경)은 세지 않는다.
  const limit = guardOffsetTraversal(req, Number.parseInt(offset || "0", 10) || 0);
  if (!limit.ok) {
    return NextResponse.json(
      { error: "요청이 너무 잦습니다. 잠시 뒤 다시 시도해 주세요", code: "RATE_LIMITED" },
      {
        status: 429,
        headers: { ...corsHeaders(req), "Retry-After": String(limit.retryAfter), "Cache-Control": "no-store" },
      }
    );
  }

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
      withTotal: true,
    });

    return NextResponse.json(
      { ...data, total: data.total ?? 0, limit: data.limit ?? pageSize, hasMore: Boolean(data.offset) },
      {
        headers: { ...corsHeaders(req), "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" },
      }
    );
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
