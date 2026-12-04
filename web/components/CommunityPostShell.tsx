"use client";

/**
 * 배포 때 HTML 로 구워지지 않은 글의 자리 — 배포 뒤에 새로 쓴 글.
 *
 * /community/[id] 는 배포 때 구운 글만 서버 HTML 로 내보내고, 그 밖의 id 는 서버가 DB 를 읽지 않고
 * 이 껍데기만 보낸다. 내용은 브라우저가 /api/community/posts/[id] 로 받아 그린다.
 * 그래서 새 글의 첫 요청이 Workers 무료 CPU 10ms 를 넘겨 503(1102) 이 나던 길이 없다.
 * (경위: docs/isr-cache.md '게시판 글 상세')
 *
 * 응답에 맞춰 안내를 고른다 — 200 이면 글, 404 면 없는 글, 403 이면 건의·제보(작성자·운영자만).
 * 껍데기라 제목·설명은 배포 때 정한 일반 문구라, 글을 받으면 브라우저 탭 제목을 글 제목으로 바꾼다.
 */
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useEffect, useState } from "react";
import CommunityPostView from "./CommunityPostView";
import { SITE_NAME } from "@/lib/site";
import type { CommunityComment, CommunityPost } from "@/lib/community-types";

type State = "loading" | "ok" | "missing" | "private" | "error";

export default function CommunityPostShell({ id }: { id: string }) {
  const { status } = useSession();
  const pathname = usePathname();
  const [state, setState] = useState<State>("loading");
  const [post, setPost] = useState<CommunityPost | null>(null);
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setState("loading");
    void (async () => {
      try {
        const res = await fetch(`/api/community/posts/${id}`, { cache: "no-store" });
        if (!alive) return;
        if (res.status === 404) return setState("missing");
        if (res.status === 403) return setState("private");
        if (!res.ok) return setState("error");
        const data = (await res.json()) as { post: CommunityPost; comments?: CommunityComment[] };
        if (!alive || !data?.post) return setState("missing");
        setPost(data.post);
        setComments(data.comments ?? []);
        setState("ok");
        // 껍데기의 탭 제목은 일반 문구다 — 글 제목으로 바꾼다
        if (data.post.title) document.title = `${data.post.title} | ${SITE_NAME}`;
      } catch {
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [id, attempt]);

  if (state === "ok" && post) {
    return <CommunityPostView post={post} comments={comments} />;
  }

  if (state === "loading") {
    return (
      <Card padding={6}>
        <Text as="p" display="block" justify="center" size="sm" color="secondary">
          글을 불러오고 있어요…
        </Text>
      </Card>
    );
  }

  const loginHref = `/auth/login?callbackUrl=${encodeURIComponent(pathname ?? `/community/${id}`)}`;

  return (
    <div className="space-y-4">
      <Card padding={6}>
        <Heading level={1}>
          {state === "missing" ? "글을 찾을 수 없어요" : state === "private" ? "비공개 글" : "글을 불러오지 못했어요"}
        </Heading>
        <div className="mt-3">
          {state === "missing" && (
            <Banner
              status="info"
              title="이미 지워졌거나 주소가 잘못된 글이에요."
              description="게시판에서 다시 찾아보세요."
            />
          )}
          {state === "private" && (
            <Banner
              status="info"
              title="건의·제보 글은 작성한 본인과 관리자만 볼 수 있어요."
              description={
                status === "authenticated"
                  ? "이 글은 다른 회원이 남긴 건의·제보예요. 목록으로 돌아가 주세요."
                  : "내가 남긴 글이면 로그인하면 이 자리에서 볼 수 있어요."
              }
            />
          )}
          {state === "error" && (
            <Banner
              status="error"
              title="잠시 뒤 다시 시도해 주세요."
              description="연결이 끊겼거나 서버가 잠깐 바빴어요."
            />
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {state === "private" && status !== "authenticated" && (
            <Button label="로그인하고 확인" variant="primary" href={loginHref} />
          )}
          {state === "error" && (
            <Button label="다시 시도" variant="secondary" onClick={() => setAttempt((n) => n + 1)} />
          )}
          <Button label="게시판으로" variant="secondary" href="/community" />
        </div>
      </Card>
    </div>
  );
}
