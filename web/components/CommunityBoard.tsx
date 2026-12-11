"use client";

/**
 * 전체 회원 게시판(/community) — 후기 모아보기 · 건의·제보.
 *
 * 글과 댓글은 비로그인 방문자도 끝까지 읽는다(2026-11-30 부터). 쓰기만 로그인 회원이다.
 * 목록 카드는 글이 길어 화면을 덮지 않도록 앞 3줄만 접어 보여 주고 "전체 보기" 로 상세에 보낸다.
 * 처음 그림(초기 HTML)은 서버가 그려 두고, 이 컴포넌트가 로그인 상태에 맞게 다시 받는다.
 */
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { VStack } from "@astryxdesign/core/VStack";
import { Button } from "@astryxdesign/core/Button";
import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import CommunityComposer from "./CommunityComposer";
import CommunityPostCard from "./CommunityPostCard";
import { COMMUNITY_CATEGORIES, parseCategoryParam, parseWriteIntent, type WritableCategory } from "@/lib/community-rules";
import type { CommunityPost, PostList } from "@/lib/community-types";

interface Props {
  initial: PostList;
  /**
   * 같은 화면 위쪽에 읽을 거리(현장 후기 카드 등)가 이미 있는지 —
   * 있으면 빈 칸 문구를 "회원 글은 아직 없어요"로 구분한다. 게시판에 글이 없는데
   * 바로 위에 팁 7건이 있어 "글이 없다"와 "있다"가 한 화면에 뜨던 모순(2026-12-11).
   */
  hasOtherPosts?: boolean;
}

const PAGE = 20;

export default function CommunityBoard({ initial, hasOtherPosts = false }: Props) {
  const { status } = useSession();
  const pathname = usePathname();
  const [category, setCategory] = useState<WritableCategory | null>(null);
  const [data, setData] = useState<PostList>(initial);
  const [loading, setLoading] = useState(false);
  const [writing, setWriting] = useState(false);
  const [editing, setEditing] = useState<CommunityPost | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** 카드에서 `후기 쓰기` 로 들어왔는지 — 비로그인이면 무엇을 하려던 참인지 알려 준다 */
  const [writeIntent, setWriteIntent] = useState(false);
  /** 카드에서 넘겨준 자료 — 작성 폼이 미리 그 자료를 물고 있다 */
  const [composerProgram, setComposerProgram] = useState<{ id: string; name: string } | null>(null);
  /** 로그인 뒤에도 "이 사업 후기" 의도가 남도록 주소 조건을 붙인다 */
  const [loginHref, setLoginHref] = useState(`/auth/login?callbackUrl=${encodeURIComponent(pathname)}`);

  const loggedIn = status === "authenticated";

  // 카드의 "후기 쓰기" 링크(?write=1&program_id=…)로 들어오면 작성 폼을 바로 열고 그 사업을 골라 둔다
  useEffect(() => {
    const search = window.location.search || "";
    setLoginHref(`/auth/login?callbackUrl=${encodeURIComponent(pathname + search)}`);
    const intent = parseWriteIntent(search);
    if (intent.write) {
      setWriteIntent(true);
      setWriting(true);
      if (intent.programId) setComposerProgram({ id: intent.programId, name: intent.programName ?? "" });
    }
    // 문의 안내(/contact 등)가 보낸 `?category=suggestion` 이면 그 분류로 바로 열어 준다
    const cat = parseCategoryParam(search);
    if (cat) setCategory(cat);
  }, [pathname]);

  /** offset 을 인자로 받는다 — 목록 길이에 기대면 "더 보기" 마다 함수가 새로 만들어져 다시 불러온다 */
  const load = useCallback(async (cat: WritableCategory | null, offset = 0) => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: String(PAGE) });
      if (cat) qs.set("category", cat);
      if (offset > 0) qs.set("offset", String(offset));
      const res = await fetch(`/api/community/posts?${qs.toString()}`, { cache: "no-store" });
      if (!res.ok) return;
      const next = (await res.json()) as PostList;
      setData((prev) => (offset > 0 ? { ...next, items: [...prev.items, ...next.items] } : next));
    } catch {
      /* 초기값 유지 */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (status === "loading") return;
    void load(category);
  }, [status, category, load]);

  async function remove(post: CommunityPost) {
    if (!window.confirm("이 글을 지울까요? 달린 댓글도 함께 지워져요.")) return;
    const res = await fetch(`/api/community/posts/${post.id}`, { method: "DELETE" });
    setNotice(res.ok ? "글을 지웠어요." : "글을 지우지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    if (res.ok) await load(category);
  }

  const tabs: { value: WritableCategory | null; label: string }[] = [
    { value: null, label: "전체" },
    ...COMMUNITY_CATEGORIES.map((c) => ({ value: c.value, label: c.label })),
  ];
  const hasMore = data.items.length < data.total;
  /** 안내 배너에 쓸 사업명 — 긴 제목(금액까지 붙은 것)은 잘라 제목이 세 줄로 늘어지지 않게 */
  const intentName = (composerProgram?.name ?? "").trim();
  const programLabel = intentName ? (intentName.length > 22 ? `${intentName.slice(0, 22)}…` : intentName) : "이 사업";

  return (
    <div className="space-y-4">
      <Card elevation="low" padding={5}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <VStack gap={1.5}>
            <Heading level={1}>청약 팁·경험 &amp; 건의</Heading>
            <Text as="p" display="block" size="sm" color="secondary">
              공고를 보며 청약해 본 결과·소요기간·막혔던 점을 모은 팁·경험과, 잘못된 정보 제보·바라는 점을 받는
              건의·제보가 있어요. 팁·경험은 누구나 끝까지 읽을 수 있고, 건의·제보는 작성한 본인과 관리자만 봐요.
              글쓰기는 로그인하면 됩니다.
            </Text>
          </VStack>
          {loggedIn ? (
            <Button label={writing ? "닫기" : "글쓰기"} variant="primary" onClick={() => { setEditing(null); setComposerProgram(null); setWriting((v) => !v); }} />
          ) : (
            <Button label="로그인하고 글쓰기" variant="primary" href={loginHref} />
          )}
        </div>

        {/* 글이 하나도 없으면 분류 탭을 그리지 않는다 — 빈 칸이 게시판처럼 보이지 않게(2026-12-04) */}
        {data.ready && data.total > 0 ? (
          <nav aria-label="게시판 분류" className="mt-4 flex flex-wrap gap-1.5">
            {tabs.map((t) => (
              <ToggleButton
                key={t.value ?? "all"}
                label={t.label}
                isPressed={category === t.value}
                onPressedChange={() => setCategory(t.value)}
              />
            ))}
          </nav>
        ) : null}

        {/* 건의·제보는 비공개(작성자·운영자만) — 탭을 열었을 때 왜 글이 몇 건 없어 보이는지 알려 준다 */}
        {category === "suggestion" && (
          <div className="mt-3">
            <Banner
              status="info"
              title="건의·제보 글은 작성한 본인과 관리자만 볼 수 있어요."
              description={
                loggedIn
                  ? "이 탭에는 내가 남긴 건의·제보만 보여요. 다른 회원의 글은 보이지 않아요."
                  : "로그인하면 내가 남긴 건의·제보를 볼 수 있어요. 다른 회원의 글은 보이지 않아요."
              }
            />
          </div>
        )}
      </Card>

      {notice && <Banner status="info" title={notice} role="status" />}

      {/* 카드의 `후기 쓰기` 로 들어왔는데 로그인이 안 돼 있으면, 예전에는 화면이 평범한 목록 그대로라
          링크를 눌러도 아무 일이 없는 것처럼 보였다. 무엇을 쓰려던 참인지와 로그인 버튼을 맨 위에 띄운다.
          로그인 뒤에는 callbackUrl 로 원래 `?write=1&program_id=…` 으로 돌아와 작성 폼이 그 사업을 물고 열린다.
          버튼은 endContent 가 아니라 설명글 아래에 둔다 — 휴대폰에서 오른쪽 버튼이 글자 칸을 짜부라뜨렸다. */}
      {writeIntent && status === "unauthenticated" && (
        <Banner
          status="info"
          title={`‘${programLabel}’ 청약 팁을 쓰려면 로그인해 주세요`}
          description={
            <>
              <span className="block">
                로그인하면 방금 누른 공고가 그대로 선택된 작성 화면으로 이어져요. 글·댓글 읽기는 로그인하지 않아도 됩니다.
              </span>
              <Button className="mt-3" label="로그인하고 팁 쓰기" variant="primary" href={loginHref} />
            </>
          }
        />
      )}

      {writing && loggedIn && (
        <CommunityComposer
          key={editing?.id ?? `new-${category ?? "all"}-${composerProgram?.id ?? "none"}`}
          defaultCategory={category ?? "review"}
          programId={composerProgram?.id ?? null}
          programName={composerProgram?.name ?? null}
          allowProgramChange
          editing={editing}
          onSaved={async () => {
            setWriting(false);
            setEditing(null);
            setComposerProgram(null);
            setNotice(editing ? "글을 고쳤어요." : "글을 남겼어요. 고마워요!");
            // 한 번 쓴 뒤 새로고침해도 작성 폼이 다시 열리지 않게 주소를 정리한다
            if (typeof window !== "undefined" && window.location.search) {
              window.history.replaceState({}, "", window.location.pathname);
            }
            await load(category);
          }}
          onCancel={() => { setWriting(false); setEditing(null); setComposerProgram(null); }}
        />
      )}

      {!data.ready ? (
        <Card padding={8}>
          <Text as="p" display="block" justify="center" size="sm" color="secondary">
            회원 게시판을 준비하고 있어요. 곧 이 자리에서 후기와 건의를 볼 수 있어요.
          </Text>
        </Card>
      ) : data.items.length === 0 ? (
        <Card>
          <EmptyState
            isCompact
            title={
              category === "suggestion"
                ? "내가 남긴 건의·제보가 아직 없어요"
                : category
                  ? "이 분류에는 아직 회원 글이 없어요"
                  : hasOtherPosts
                    ? "회원 글은 아직 없어요"
                    : "아직 등록된 글이 없어요"
            }
            description={
              category === "suggestion"
                ? "문의·오류 제보를 남기면 여기에서 내 글로만 보이고, 관리자도 함께 확인해요."
                : hasOtherPosts && !category
                  ? "위에 정리한 현장 후기는 공개 글을 읽고 다시 쓴 글이에요. 직접 겪은 점을 남기면 다음 사람에게 가장 큰 도움이 돼요."
                  : "첫 글을 남기면 다음 사람에게 가장 큰 도움이 돼요."
            }
          />
        </Card>
      ) : (
        <ul className={`space-y-2.5 ${loading ? "opacity-60" : ""}`}>
          {data.items.map((post) => (
            <li key={post.id}>
              <CommunityPostCard
                post={post}
                href={`/community/${post.id}`}
                clamp={3}
                onEdit={loggedIn ? (p) => { setEditing(p); setWriting(true); } : undefined}
                onDelete={loggedIn ? remove : undefined}
              />
            </li>
          ))}
        </ul>
      )}

      {hasMore && (
        <div className="text-center">
          <Button
            label={loading ? "불러오는 중…" : "더 보기"}
            variant="secondary"
            isDisabled={loading}
            onClick={() => load(category, data.items.length)}
          />
        </div>
      )}

    </div>
  );
}
