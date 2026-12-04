/**
 * 게시판 글 하나 (/community/[id]).
 *
 * 2026-11-30 부터 후기·꿀팁 글은 누구나 본문 전문과 댓글을 읽는다 — 첫 HTML 에 본문이 그대로 들어간다.
 * **건의·제보 글은 작성자 본인과 운영자만** 본다. 이 페이지는 배포 때 만든 캐시 HTML 이라 서버가 로그인한 사람을 모르므로,
 * 건의·제보는 캐시되는 HTML 에 제목·본문을 넣지 않고 PrivateSuggestionView 만 그린다 —
 * 브라우저가 세션 쿠키로 /api/community/posts/[id] 를 불러 볼 수 있을 때만 내용이 나타난다.
 *
 * 2026-12-04 — **배포 때 구운 글과 배포 뒤 새 글을 나눈다.**
 * generateStaticParams 가 배포 때 공개 글의 HTML 을 다 만들어 두므로(lib/community-static-ids.json),
 * 그 글이 열릴 때는 서버가 아무것도 그리지 않는다. 배포 뒤에 새로 쓴 글은 구운 HTML 이 없어서, 예전에는
 * 그 주소의 첫 요청이 서버에서 DB 를 읽고 화면을 그렸다 — 그 렌더가 Workers 무료 CPU 10ms 를 넘기면
 * 503(1102) 이 났다. 이제 목록에 없는 id 는 DB 를 읽지 않고 가벼운 껍데기(CommunityPostShell)만 보내고,
 * 내용은 브라우저가 API 로 받아 그린다. 경위·되돌리는 법: docs/isr-cache.md '게시판 글 상세'
 */
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import CommunityPostShell from "@/components/CommunityPostShell";
import CommunityPostView from "@/components/CommunityPostView";
import PrivateSuggestionView from "@/components/PrivateSuggestionView";
import { getCommunityPost } from "@/lib/community";
import staticIds from "@/lib/community-static-ids.json";
import { PUBLIC_REVALIDATE } from "@/lib/supabase";
import { isUuid, shortDate } from "@/lib/community-rules";
import { SITE_NAME, SITE_URL } from "@/lib/site";

// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음(docs/isr-cache.md).
// 새 글·댓글은 CommunityPostView 가 브라우저에서 /api/community 로 받아 덮는다.
export const revalidate = false;

/** 배포 때 구운 글 id — scripts/community-ids.mjs 가 `npm run build` 앞에서 채운다 */
const BAKED = new Set<string>((staticIds as string[]).map((id) => String(id).toLowerCase()));
const isBaked = (id: string) => BAKED.has(id.toLowerCase());

/** 배포 때 공개 글의 HTML 을 미리 다 그려 둔다 — 첫 요청이 그리지 않게(Workers CPU 절약) */
export function generateStaticParams() {
  return [...BAKED].map((id) => ({ id }));
}

// 목록에 없는 id(배포 뒤 새 글)도 404 가 아니라 껍데기로 연다
export const dynamicParams = true;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!isUuid(id)) return { title: "글을 찾을 수 없어요" };
  // 배포 뒤 새 글 — 서버가 DB 를 읽지 않는다. 내용은 브라우저가 받아 그리고 탭 제목도 바꾼다.
  // (다음 배포에서 이 글도 구워지면 그때부터 진짜 제목·설명이 HTML 에 들어간다)
  if (!isBaked(id)) return { title: "게시판 글", robots: { index: false, follow: true } };
  const found = await getCommunityPost(id, { memberId: null, revalidate: PUBLIC_REVALIDATE }).catch(() => null);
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

  // 배포 뒤 새 글 — 서버에서 DB 를 읽지 않고 껍데기만 보낸다(Workers CPU 10ms 초과 503 방지)
  if (!isBaked(id)) {
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <div className="mx-auto max-w-3xl px-4 py-8">
          <CommunityPostShell id={id} />
        </div>
      </div>
    );
  }

  const found = await getCommunityPost(id, { memberId: null, revalidate: PUBLIC_REVALIDATE }).catch(() => null);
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
