import { NextRequest, NextResponse } from "next/server";
import { listConversionTextsByIds, listPrograms } from "@/lib/db";
import { programPageSize } from "@/lib/program-page";
import { corsHeaders, guardOffsetTraversal } from "@/lib/api-guard";
import { AGENCIES, normalizeSido } from "@/lib/regions";
import { CATEGORIES } from "@/lib/constants";
import { conversionRate } from "@/lib/rental-terms";
import { SITE_URL } from "@/lib/site";

/**
 * 공개 목록 API — `limit`(또는 pageSize)·`offset` 으로 나눠 읽는다.
 *
 * 2026-12-12: 예전에는 `pageSize` 만 받고 상한이 30건이라, `?limit=100` 으로 불러도 30건만 왔고
 * 총계(total)도 없어 에이전트가 "전체 38건 중 30건"을 전부로 읽었다. 이제 `limit` 을 받아 최대 200건까지
 * 돌려주고, 응답에 `total`·`limit`·`offset` 을 함께 넣는다.
 *
 * 2026-12-14: 레코드마다 `apply_start`(접수 시작일) · `conversion_rate`(공고문 전환 이율 %, 있는 경우) ·
 * `detail_url`(이 사이트 상세 주소)을 더한다 — 에이전트가 "언제부터 접수"·"전환 이율로 계산"에
 * 답할 수 없었다. 기존 소비처(웹·피클 스크립트)가 읽는 `id`·`fields` 는 그대로 두고 **칸만 더한다**.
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

    // 전환 이율은 이 장의 글만 한 번 더 읽어 채운다 (guide 는 목록 쿼리에 싣지 않는다)
    const conversions = await listConversionTextsByIds(data.records.map((record) => record.id));
    const records = data.records.map((record) => {
      const slug = record.fields.슬러그 ?? "";
      const rate = conversionRate({ conversion: conversions[record.id] });
      return {
        ...record,
        ...(record.applyStart ? { apply_start: record.applyStart } : {}),
        ...(rate !== null ? { conversion_rate: rate } : {}),
        ...(slug ? { detail_url: `${SITE_URL}/post/${encodeURIComponent(slug)}` } : {}),
      };
    });

    return NextResponse.json(
      { ...data, records, total: data.total ?? 0, limit: data.limit ?? pageSize, hasMore: Boolean(data.offset) },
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
