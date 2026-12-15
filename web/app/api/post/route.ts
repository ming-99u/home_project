import { NextRequest, NextResponse } from "next/server";
import { findPostBySlug, findProgramBySlug } from "@/lib/db";
import { stripTransitionExampleLead } from "@/lib/rental-terms";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const slug = searchParams.get("slug");

  if (!slug) {
    return NextResponse.json({ error: "slug 파라미터 필요" }, { status: 400 });
  }

  // 1순위: home_blog_posts
  try {
    const post = await findPostBySlug(slug);
    if (post) {
      return NextResponse.json(
        {
          record: {
            제목: post.title,
            슬러그: post.slug,
            카테고리: post.category,
            지원금액: post.amount,
            지원대상: post.target,
            공식URL: post.url,
            메타설명: post.meta_description,
            본문_HTML: post.content_html,
            발행일: post.published_at,
          },
          source: "post",
        },
        { headers: { "Cache-Control": "s-maxage=600, stale-while-revalidate" } }
      );
    }
  } catch (err) {
    console.error("[api/post] home_blog_posts 조회 실패:", err);
    // 폴백으로 계속 진행
  }

  // 2순위(폴백): home_programs 원본
  try {
    const program = await findProgramBySlug(slug);
    if (!program) {
      return NextResponse.json({ error: "콘텐츠를 찾을 수 없습니다" }, { status: 404 });
    }

    return NextResponse.json(
      {
        record: {
          제목: program.name,
          슬러그: program.slug,
          카테고리: program.category,
          지원금액: program.amount,
          지원대상: program.target,
          신청방법: program.apply_method,
          마감일: program.deadline,
          공식URL: program.url,
          시도: program.region,
          시군구: program.district,
          메타설명: `${program.target ?? ""} 대상 ${program.name} 자료`,
          본문_HTML:
            stripTransitionExampleLead(program.content_html, {
              category: program.category,
              hasTerms: !!(program.deposit_min || program.deposit_max || program.rent_min || program.rent_max),
            }) || null,
        },
        source: "program",
      },
      { headers: { "Cache-Control": "s-maxage=300, stale-while-revalidate" } }
    );
  } catch (err) {
    console.error("[api/post] home_programs 조회 실패:", err);
    return NextResponse.json({ error: "데이터를 불러올 수 없습니다" }, { status: 500 });
  }
}
