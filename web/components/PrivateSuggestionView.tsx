"use client";

/**
 * 비공개 건의·제보 상세 — 서버(ISR)는 제목도 본문도 그리지 않는다.
 *
 * /community/[id] 는 5분 캐시되는 정적 페이지라, 서버가 로그인한 사람을 알 수 없다. 그래서 건의·제보 글은
 * 서버 HTML 에 내용을 넣지 않고 이 컴포넌트만 두었다. 브라우저가 세션 쿠키를 달고
 * /api/community/posts/[id] 를 부르면, API 가 작성자 본인·운영자일 때만 글을 내려준다.
 * 볼 수 없으면 403 이 오고 그 자리에서 "작성한 본인과 관리자만 볼 수 있어요" 안내를 보여 준다.
 * (캐시된 HTML·검색 결과에 남의 건의·제보 내용이 남지 않게 하는 것이 이 구조의 목적이다)
 */
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import CommunityPostView from "./CommunityPostView";
import type { CommunityComment, CommunityPost } from "@/lib/community-types";

type State = "loading" | "ok" | "denied";

export default function PrivateSuggestionView({ id }: { id: string }) {
  const { status } = useSession();
  const pathname = usePathname();
  const [state, setState] = useState<State>("loading");
  const [post, setPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);

  useEffect(() => {
    // 세션을 아직 모르는 동안 부르면 비로그인으로 판정돼 403 이 올 수 있다 — 세션 확인 뒤에 부른다
    if (status === "loading") return;
    let alive = true;
    void (async () => {
      try {
        const res = await fetch(`/api/community/posts/${id}`, { cache: "no-store" });
        if (!alive) return;
        if (!res.ok) {
          setState("denied");
          return;
        }
        const data = (await res.json()) as { post: CommunityPost; comments: CommunityComment[] };
        setPost(data.post);
        setComments(data.comments ?? []);
        setState("ok");
        // 캐시된 페이지라 탭 제목은 "비결 글" 로 고정되어 있다 — 글쓴이·운영자에게는 글 제목으로 바꿔 준다
        if (data.post?.title) document.title = `${data.post.title} | 공공임대모아`;
      } catch {
        if (alive) setState("denied");
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, status]);

  if (state === "ok" && post) {
    return <CommunityPostView post={post} comments={comments} />;
  }

  if (state === "loading") {
    return (
      <Card padding={6}>
        <Text as="p" display="block" justify="center" size="sm" color="secondary">
          글을 확인하고 있어요…
        </Text>
      </Card>
    );
  }

  const loginHref = `/auth/login?callbackUrl=${encodeURIComponent(pathname)}`;
  return (
    <div className="space-y-4">
      <Card padding={6}>
        <Heading level={1}>비공개 글</Heading>
        <div className="mt-3">
          <Banner
            status="info"
            title="건의·제보 글은 작성한 본인과 관리자만 볼 수 있어요."
            description={
              status === "authenticated"
                ? "이 글은 다른 회원이 남긴 건의·제보예요. 목록으로 돌아가 주세요."
                : "내가 남긴 글이면 로그인하면 이 자리에서 볼 수 있어요."
            }
          />
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {status !== "authenticated" && (
            <Button label="로그인하고 확인" variant="primary" href={loginHref} />
          )}
          <Button label="게시판으로" variant="secondary" href="/community" />
        </div>
      </Card>
      <Text as="p" display="block" size="sm" color="secondary">
        문의·오류 제보는 <Link href="/contact">문의·오류 신고</Link> 안내를 따라 보내 주세요.
      </Text>
    </div>
  );
}
