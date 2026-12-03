/**
 * 상세 페이지 하단 칸 재료 — "같은 지역에서 받을 수 있는 다른 지원", "이런 지원사업도 있어요", 원문 변경 이력.
 *
 * 2026-11-25 이전에는 상세 페이지 서버 렌더(ISR 재생성)가 이 세 가지를 직접 조회하고 카드까지 그렸다.
 * 그 무게 때문에 Workers 무료 플랜 CPU 10ms 를 넘겨 142건 중 21건의 재생성이 계속 실패하고
 * 캐시가 STALE 에 고정됐다(그중 10건은 25분 넘게 그대로). 이제 페이지는 만들어 둔 HTML 을 그대로 주고,
 * 이 칸들은 방문자 브라우저가 이 API 로 받아 그린다. SEO 본문은 서버 HTML 에 그대로 남아 있다.
 *
 * GET /api/post/related?slug=&title=&cat=&region=&district=&id=
 *   → { same: ProgramRecord[], related: ProgramRecord[], changes: ProgramChange[] }
 *   값이 없거나 이상해도 200 + 빈 목록으로 답한다 (하단 칸이 비는 것이지 페이지가 깨지는 것이 아니다)
 */
import { NextRequest, NextResponse } from "next/server";
import { listDetailRelated, listProgramChanges } from "@/lib/db";

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const slug = (p.get("slug") ?? "").trim();
  if (!slug) return NextResponse.json({ same: [], related: [], changes: [] });

  // 입력은 짧은 이름표(지역·분야)와 id 뿐이다 — 길이만 제한하고 조회 쪽에서 한 번 더 거른다
  const cut = (v: string | null, max = 40) => (v ?? "").trim().slice(0, max) || null;
  const category = cut(p.get("cat"));
  const region = cut(p.get("region"));
  const district = cut(p.get("district"));
  // 제목은 유사 공고 점수의 '핵심 낱말 겹침'에만 쓴다(lib/related.ts) — 길이만 제한한다
  const title = cut(p.get("title"), 120);
  const id = (p.get("id") ?? "").trim().slice(0, 64);

  try {
    const [lists, changes] = await Promise.all([
      listDetailRelated({ slug: slug.slice(0, 200), category, region, district, title, limit: 4 }),
      id ? listProgramChanges(id, 5) : Promise.resolve([]),
    ]);
    return NextResponse.json(
      { ...lists, changes },
      {
        // 같은 사업·같은 분야의 추천은 10분이면 충분하다. 방문자 한 명당 한 번만 부르므로
        // 이 응답이 캐시되면 재생성 실패로 고정된 페이지에서도 하단 칸은 최신으로 보인다.
        headers: { "Cache-Control": "public, s-maxage=600, stale-while-revalidate=86400" },
      }
    );
  } catch (err) {
    console.error("[api/post/related]", err);
    return NextResponse.json({ same: [], related: [], changes: [] });
  }
}
