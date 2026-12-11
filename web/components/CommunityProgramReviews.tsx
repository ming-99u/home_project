"use client";

/**
 * 자료 상세의 "후기·사례" 칸.
 *
 * 제목에 건수를 붙이던 자리는 `질문1` 처럼 숫자가 라벨에 붙어 보였다 — 이제 구분자와 단위를 붙인다.
 * 또 이 칸에는 회원이 쓴 글과 공개 후기를 정리한 글(source_type=web_summary)이 함께 있어서
 * "회원이 직접 신청해 본" 이라고 단정하지 않는다 (자동 요약만 있는 사업도 있다).
 *
 * 규칙 (lib/community-rules.ts · lib/community.ts 와 같은 규칙)
 *  - 읽기: 후기·꿀팁은 **누구나 전문**(블러·잠금 없음, 2026-11-30 부터). 건의·제보는 작성자·관리자만 본다.
 *  - 쓰기: 로그인 회원만. 비로그인은 "로그인하고 쓰기" 버튼으로 로그인 화면에 보낸다.
 *
 * 상세 페이지는 5분 캐시(ISR)라 회원별 화면을 서버에서 그릴 수 없다. 그래서 처음 그림(초기 HTML)은
 * 서버가 만든 판을 쓰고, 로그인 상태·새 글은 이 컴포넌트가 API 로 다시 받아 덮는다.
 */
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import CommunityComposer from "./CommunityComposer";
import CommunityPostCard from "./CommunityPostCard";
import type { CommunityPost, PostList } from "@/lib/community-types";

interface Props {
  programId: string;
  programName: string;
  /**
   * 서버가 미리 그려 준 판. 2026-11-25 부터 상세 페이지는 이 값을 넘기지 않는다 —
   * 서버 렌더에서 글 목록 조회까지 하면 ISR 재생성 CPU 가 커지기 때문에, 이 칸은 브라우저가 받아 그린다.
   * 없으면 글을 받아 오는 동안 자리만 잡아 둔다(빈 목록 문구가 깜박이지 않게).
   */
  initial?: PostList;
  /**
   * 이 글에 함께 실린 경험 글 수(해설 후기·현장 후기 카드) —
   * 있으면 빈 칸 문구를 "회원 후기는 아직 없어요"로 구분한다. 웹 후기 2건이 본문에 실려 있는데
   * "아직 회원이 남긴 후기가 없어요"가 함께 떠서 후기가 없는 줄 알고 나가던 모순(2026-12-11).
   */
  otherReviews?: number;
}

export default function CommunityProgramReviews({ programId, programName, initial, otherReviews = 0 }: Props) {
  const { status } = useSession();
  const pathname = usePathname();
  const [data, setData] = useState<PostList | null>(initial ?? null);
  const [writing, setWriting] = useState(false);
  const [editing, setEditing] = useState<CommunityPost | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loggedIn = status === "authenticated";
  const loginHref = `/auth/login?callbackUrl=${encodeURIComponent(`${pathname}#community`)}`;

  // 서버가 그리는 상세 HTML 에는 이 칸의 글 목록이 없다(위 initial 설명). 그래서 처음 그림에서
  // "후기를 불러오고 있어요…" 를 그리면 그 문구가 캐시된 상세 HTML 전부에 박혀, 자바스크립트가 붙기 전
  // 화면과 검색 로봇·AI 크롤러에게 빈 로딩 문구만 보인다(2026-12-08). 처음 그림은 제목·설명·쓰기
  // 버튼만 두고, 로딩 문구는 브라우저에서 마운트된 뒤에만 보여 준다 — 복지모아·비즈모아와 같다.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/community/posts?program_id=${encodeURIComponent(programId)}`, { cache: "no-store" });
      if (!res.ok) return;
      setData((await res.json()) as PostList);
    } catch {
      /* 화면은 서버가 그린 초기값을 그대로 둔다 */
    }
  }, [programId]);

  useEffect(() => {
    if (status === "loading") return;
    void load();
  }, [status, load]);

  async function remove(post: CommunityPost) {
    if (!window.confirm("이 글을 지울까요? 달린 댓글도 함께 지워져요.")) return;
    const res = await fetch(`/api/community/posts/${post.id}`, { method: "DELETE" });
    if (!res.ok) {
      setNotice("글을 지우지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      return;
    }
    setNotice("글을 지웠어요.");
    await load();
  }

  // 아직 글을 받아 오는 중 — 이 칸의 제목·설명만 그리고, 로딩 문구는 브라우저에서만
  if (!data) {
    return (
      <section id="community" aria-labelledby="community-heading" className="scroll-mt-20">
        <Card variant="muted" padding={6}>
          <VStack gap={1}>
            <Heading level={2} id="community-heading">후기·사례</Heading>
            <Text as="p" display="block" size="sm" color="secondary">
              이 자료의 이용 경험을 모아 둔 칸이에요. 공개된 후기를 정리한 글과 회원이 직접 쓴 글이 함께 있고,
              결과·소요기간·막혔던 점을 적었어요.
            </Text>
          </VStack>
          {mounted && (
            <Text as="p" display="block" size="sm" color="secondary" className="mt-3">
              후기를 불러오고 있어요…
            </Text>
          )}
        </Card>
      </section>
    );
  }

  const total = Math.max(data.total, data.items.length);

  return (
    <section id="community" aria-labelledby="community-heading" className="scroll-mt-20">
      <Card variant="muted" padding={6}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <VStack gap={1}>
            <Heading level={2} id="community-heading">
              후기·사례
              {total > 0 && (
                <span className="ml-2 align-middle text-[15px] font-semibold tracking-normal text-[var(--accent-dark)]">
                  · {total}건
                </span>
              )}
            </Heading>
            <Text as="p" display="block" size="sm" color="secondary">
              이 자료의 이용 경험을 모아 둔 칸이에요. 공개된 후기를 정리한 글과 회원이 직접 쓴 글이 함께 있고,
              결과·소요기간·막혔던 점을 적었어요.
            </Text>
          </VStack>
          {loggedIn ? (
            <Button label={writing ? "닫기" : "후기 쓰기"} variant="secondary" onClick={() => { setEditing(null); setWriting((v) => !v); }} />
          ) : (
            <Button label="로그인하고 쓰기" variant="secondary" href={loginHref} />
          )}
        </div>

        {notice && (
          <div className="mt-3">
            <Banner status="info" title={notice} role="status" />
          </div>
        )}

        {writing && loggedIn && (
          <div className="mt-4">
            <CommunityComposer
              key={editing?.id ?? "new"}
              programId={programId}
              programName={programName}
              editing={editing}
              onSaved={async () => { setWriting(false); setEditing(null); setNotice(editing ? "글을 고쳤어요." : "후기를 남겼어요. 고마워요!"); await load(); }}
              onCancel={() => { setWriting(false); setEditing(null); }}
            />
          </div>
        )}

        {data.items.length > 0 ? (
          <ul className="mt-4 space-y-2.5">
            {data.items.map((post) => (
              <li key={post.id}>
                <CommunityPostCard
                  post={post}
                  href={`/community/${post.id}`}
                  onEdit={loggedIn ? (p) => { setEditing(p); setWriting(true); } : undefined}
                  onDelete={loggedIn ? remove : undefined}
                />
              </li>
            ))}
          </ul>
        ) : null}

        {!data.ready ? (
          <Card padding={6} className="mt-4">
            <Text as="p" display="block" justify="center" size="sm" color="secondary">
              회원 후기 게시판을 준비하고 있어요. 곧 이 자리에서 실제 후기를 볼 수 있어요.
            </Text>
          </Card>
        ) : data.items.length === 0 ? (
          <Card className="mt-4">
            <EmptyState
              isCompact
              title={otherReviews > 0 ? "회원 후기는 아직 없어요" : "아직 등록된 후기가 없어요"}
              description={
                otherReviews > 0
                  ? "이 글 아래에 공개 글을 읽고 정리한 후기가 있어요. 직접 겪은 점을 남기면 다음 사람에게 가장 큰 도움이 돼요."
                  : "첫 후기를 남기면 다음 사람에게 가장 큰 도움이 돼요."
              }
              actions={
                loggedIn ? (
                  <Button label="첫 후기 남기기" variant="secondary" onClick={() => setWriting(true)} />
                ) : (
                  <Button label="로그인하고 첫 후기 남기기" variant="secondary" href={loginHref} />
                )
              }
            />
          </Card>
        ) : null}
      </Card>
    </section>
  );
}
