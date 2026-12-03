/**
 * 목록 카드의 후기 수만 다시 세어 주는 경량 API — `GET ?ids=a,b,c` → `{ counts: { <id>: n } }`.
 *
 * 화면 HTML 은 배포 때 한 번 만들고 시간 갱신을 하지 않으므로(docs/isr-cache.md) 카드의 `후기·팁 N` 이
 * 낡는다. 브라우저가 이 라우트로 그 숫자만 받아 배지를 덮어쓴다(components/ReviewBadge.tsx).
 *
 *  - 한 번에 100개까지(lib/review-counts.ts). 넘기면 400.
 *  - DB 는 캐시 없이(revalidate: 0) 센다 — 방금 쓴 글이 바로 보여야 한다.
 *  - 응답은 `Cache-Control: no-store`. CORS 는 자사 도메인만(lib/api-guard.ts corsHeaders).
 *  - 같은 IP 가 1분에 60번을 넘기면 429. 카드가 몇 장인 화면도 요청은 1번이라 정상 방문은 걸리지 않는다.
 */
import { NextRequest, NextResponse } from "next/server";
import { countCardReviews } from "@/lib/db";
import { corsHeaders, guardRequestBurst } from "@/lib/api-guard";
import { parseCountIds } from "@/lib/review-counts";

/** 요청마다 센다 — 캐시된 응답을 쓰지 않는다 */
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const headers = { ...corsHeaders(req), "Cache-Control": "no-store" };
  const { ok, ids } = parseCountIds(req.nextUrl.searchParams.get("ids"));
  if (!ok) {
    return NextResponse.json({ error: "한 번에 100개까지 물어볼 수 있어요" }, { status: 400, headers });
  }
  if (!ids.length) return NextResponse.json({ counts: {} }, { headers });

  const burst = guardRequestBurst(req, 60);
  if (!burst.ok) {
    return NextResponse.json(
      { error: "요청이 너무 잦습니다. 잠시 뒤 다시 시도해 주세요" },
      { status: 429, headers: { ...headers, "Retry-After": String(burst.retryAfter) } },
    );
  }

  try {
    const counts = await countCardReviews(ids, { revalidate: 0 });
    return NextResponse.json({ counts }, { headers });
  } catch (err) {
    console.error("[api/community/counts]", err);
    return NextResponse.json({ error: "후기 수를 불러오지 못했어요" }, { status: 500, headers });
  }
}
