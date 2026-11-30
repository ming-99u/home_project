/**
 * 게시판 글 하나 (/community/[id]).
 *
 * 2026-11-30 부터 후기·꿀팁 글은 누구나 본문 전문과 댓글을 읽는다 — 첫 HTML 에 본문이 그대로 들어간다.
 * **건의·제보 글은 작성자 본인과 운영자만** 본다. 이 페이지는 5분 캐시(ISR)라 서버가 로그인한 사람을 모르므로,
 * 건의·제보는 캐시되는 HTML 에 제목·본문을 넣지 않고 PrivateSuggestionView 만 그린다 —
 * 브라우저가 세션 쿠키로 /api/community/posts/[id] 를 불러 볼 수 있을 때만 내용이 나타난다.
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CommunityPostView from "@/components/CommunityPostView";
import PrivateSuggestionView from "@/components/PrivateSuggestionView";
import { getCommunityPost } from "@/lib/community";
import { isUuid, shortDate } from "@/lib/community-rules";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// 5분마다 새로 만든다 — 글 하나도 매 요청 SSR 하면 Workers CPU 10ms 를 쉽게 넘긴다 (/community 와 같은 기준)
export const revalidate = 300;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "글을 찾을 수 없어요" };
  const found = await getCommunityPost(id, { memberId: null }).catch(() => null);
  if (!found) return { title: "글을 찾을 수 없어요" };
  // 비공개 건의·제보 — 제목도 검색·공유 카드에 남기지 않는다
  if (found.restricted || !found.post) {
    return { title: "비공개 글", robots: { index: false, follow: false } };
  }
  const { post } = found;
  const description = post.excerpt || post.body || `${post.author} 님이 남긴 ${post.title}`;
  const url = `${SITE_URL}/community/${post.id}`;
  return {
    title: post.title,
    description: description.slice(0, 150),
    alternates: { canonical: url },
    openGraph: {
      title: post.title,
      description: description.slice(0, 150),
      type: "article",
      url,
      siteName: SITE_NAME,
      locale: "ko_KR",
    },
  };
}

export default async function CommunityPostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();
  const found = await getCommunityPost(id, { memberId: null }).catch(() => null);
  if (!found) notFound();

  // 건의·제보는 서버가 내용을 모른 채 셸만 보낸다(캐시에 내용이 남지 않게) — 볼 수 있는지는 브라우저가 API 로 확인
  if (found.restricted || !found.post) {
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <div className="mx-auto max-w-3xl px-4 py-8">
          <PrivateSuggestionView id={id} />
        </div>
      </div>
    );
  }

  const { post } = found;
  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "DiscussionForumPosting",
            headline: post.title,
            datePublished: `${shortDate(post.createdAt).replace(/\./g, "-")}`,
            author: { "@type": "Person", name: post.author },
            publisher: { "@type": "Organization", name: SITE_NAME, url: SITE_URL },
            url: `${SITE_URL}/community/${post.id}`,
            articleBody: post.body,
          }),
        }}
      />
      <div className="mx-auto max-w-3xl px-4 py-8">
        <CommunityPostView post={post} comments={[]} />
      </div>
    </div>
  );
}
