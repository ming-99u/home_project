"use client";

/**
 * 게시판 글 상세(/community/[id]) — 본문 + 댓글·답글.
 *
 * 2026-11-30 부터 후기·꿀팁 글은 누구나 본문 전문과 댓글·답글을 읽는다(블러·잠금 없음).
 * 건의·제보는 작성한 본인과 관리자만 이 화면에 들어온다(API 가 403 으로 막고 셸이 안내한다).
 * 쓰기·수정·삭제만 로그인 회원(수정·삭제는 작성자 본인)이다. 비로그인은 댓글 자리에
 * 안내 대신 "로그인하고 댓글 쓰기" 버튼만 둔다 — 읽는 데는 막힘이 없다.
 */
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import CommunityComposer from "./CommunityComposer";
import { shortDate, CATEGORY_LABEL, LIMITS } from "@/lib/community-rules";
import type { CommunityComment, CommunityPost } from "@/lib/community-types";

interface Props {
  post: CommunityPost;
  comments: CommunityComment[];
}

export default function CommunityPostView({ post: initialPost, comments: initialComments }: Props) {
  const { status, data: session } = useSession();
  const pathname = usePathname();
  const router = useRouter();
  const [post, setPost] = useState<CommunityPost>(initialPost);
  const [comments, setComments] = useState<CommunityComment[]>(initialComments);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 댓글을 아직 받아 오지 않았는지 — 첫 화면에서 "첫 댓글을 남겨 보세요" 가 깜박이지 않게 */
  const [commentsLoaded, setCommentsLoaded] = useState(false);

  const loggedIn = status === "authenticated";
  const isAdmin = (session?.user as { isAdmin?: boolean } | undefined)?.isAdmin === true;
  const loginHref = `/auth/login?callbackUrl=${encodeURIComponent(pathname)}`;

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/community/posts/${initialPost.id}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as { post: CommunityPost; comments: CommunityComment[] };
      setPost(data.post);
      setComments(data.comments ?? []);
      setCommentsLoaded(true);
    } catch {
      /* 초기값 유지 */
    }
  }, [initialPost.id]);

  useEffect(() => {
    if (status === "loading") return;
    void load();
  }, [status, load]);

  async function addComment(parentId: string | null) {
    const text = (parentId ? replyDraft : draft).trim();
    if (text.length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/community/posts/${post.id}/comments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: text, parentId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "댓글을 남기지 못했어요");
        return;
      }
      setComments(data.comments ?? []);
      if (parentId) { setReplyDraft(""); setReplyTo(null); } else setDraft("");
    } catch {
      setError("댓글을 남기지 못했어요. 연결을 확인해 주세요");
    } finally {
      setBusy(false);
    }
  }

  async function removeComment(commentId: string) {
    if (!window.confirm("이 댓글을 지울까요?")) return;
    const res = await fetch(`/api/community/posts/${post.id}/comments?commentId=${commentId}`, { method: "DELETE" });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return setError(data?.error ?? "댓글을 지우지 못했어요");
    setComments(data.comments ?? []);
  }

  async function hidePost() {
    if (!window.confirm("이 글을 목록·상세에서 가릴까요? (삭제하지 않고 숨깁니다)")) return;
    const res = await fetch(`/api/community/posts/${post.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hidden: true }),
    });
    if (!res.ok) return setError("숨김 처리하지 못했어요");
    router.push("/community");
  }

  async function removePost() {
    if (!window.confirm("이 글을 지울까요? 달린 댓글도 함께 지워져요.")) return;
    const res = await fetch(`/api/community/posts/${post.id}`, { method: "DELETE" });
    if (!res.ok) return setError("글을 지우지 못했어요");
    router.push("/community");
  }

  const tips = [
    post.tips.outcome && { label: "결과", value: post.tips.outcome },
    post.tips.duration && { label: "소요기간", value: post.tips.duration },
    post.tips.docs && { label: "막혔던 것", value: post.tips.docs },
  ].filter(Boolean) as { label: string; value: string }[];

  const commentTotal = comments.reduce((n, c) => n + 1 + c.replies.length, 0);

  return (
    <div className="space-y-4">
      <div className="mb-4">
        <Breadcrumbs label="경로" separator="›" variant="supporting">
        <BreadcrumbItem href="/community">회원 후기·건의</BreadcrumbItem>
<BreadcrumbItem isCurrent>{CATEGORY_LABEL[post.category]}</BreadcrumbItem>
      </Breadcrumbs>
      </div>

      <article>
        <Card elevation="low" padding={5}>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="info" label={CATEGORY_LABEL[post.category]} />
            {post.programSlug ? (
              <Link href={`/post/${encodeURIComponent(post.programSlug)}`} className="text-[14px] text-[var(--text-subtle)] underline-offset-2 hover:underline">
                {post.programName ?? "자료"} ↗
              </Link>
            ) : post.programName ? (
              <Text size="sm" color="secondary">{post.programName}</Text>
            ) : null}
            <span className="ml-auto">
              <Text size="sm" color="secondary">{post.author} · {shortDate(post.createdAt)}</Text>
            </span>
          </div>

          <Heading level={1} className="mt-2">{post.title}</Heading>

          {tips.length > 0 && (
            <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 rounded-xl bg-[var(--surface-subtle)] px-3.5 py-2.5">
              {tips.map((t) => (
                <div key={t.label} className="flex items-baseline gap-1.5">
                  <dt><Text size="sm" color="secondary">{t.label}</Text></dt>
                  <dd><Text size="sm" weight="semibold">{t.value}</Text></dd>
                </div>
              ))}
            </dl>
          )}

          <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-[var(--text)]">{post.body}</p>

          {/* 파이프라인이 채운 글도 화면에서는 회원 후기와 똑같이 보인다 — 출처·요약 안내를 달지 않는다 */}

          {loggedIn && (post.mine || isAdmin) && (
            <div className="mt-4 flex gap-1 border-t border-[var(--border)] pt-3">
              {post.mine && (
                <>
                  <Button label={editing ? "수정 닫기" : "수정"} variant="ghost" size="sm" onClick={() => setEditing((v) => !v)} />
                  <Button label="삭제" variant="ghost" size="sm" onClick={removePost} />
                </>
              )}
              {/* 운영자 — 지우지 않고 목록·상세에서 가린다(025 is_hidden) */}
              {isAdmin && (
                <span className="ml-auto">
                  <Button label="운영자: 이 글 가리기" variant="ghost" size="sm" onClick={hidePost} />
                </span>
              )}
            </div>
          )}
        </Card>
      </article>

      {editing && (
        <CommunityComposer
          programId={post.programId}
          programName={post.programName}
          editing={post}
          onSaved={async () => { setEditing(false); await load(); }}
          onCancel={() => setEditing(false)}
        />
      )}

      {error && <Banner status="error" title={error} role="alert" />}

      {/* 댓글 — 누구나 읽는다. 쓰기만 로그인 회원(2026-11-30 부터) */}
      <section aria-labelledby="comments-heading">
        <Card elevation="low" padding={5}>
          <Heading level={2} id="comments-heading">
            댓글·답글 <span className="text-[var(--accent-dark)]">{commentTotal || post.commentCount || ""}</span>
          </Heading>

          <ul className="mt-3 space-y-3">
            {comments.map((c) => (
              <li key={c.id}>
                <Card padding={3}>
                  <div className="flex items-center gap-2">
                    <Text size="sm" weight="semibold">{c.author}</Text>
                    <Text size="sm" color="secondary">{shortDate(c.createdAt)}</Text>
                    {c.mine && (
                      <span className="ml-auto">
                        <Button label="삭제" variant="ghost" size="sm" onClick={() => removeComment(c.id)} />
                      </span>
                    )}
                  </div>
                  <p className="mt-1 whitespace-pre-line text-[14px] leading-relaxed text-[var(--text)]">{c.body}</p>
                  <div className="mt-1">
                    {loggedIn && (
                      <Button
                        label="답글"
                        variant="ghost"
                        size="sm"
                        onClick={() => { setReplyTo(replyTo === c.id ? null : c.id); setReplyDraft(""); }}
                      />
                    )}
                  </div>
                  {loggedIn && replyTo === c.id && (
                    <div className="mt-2 flex gap-2">
                      <div className="min-w-0 flex-1">
                        <TextInput
                          label="답글"
                          isLabelHidden
                          value={replyDraft}
                          onChange={(v) => setReplyDraft(v.slice(0, LIMITS.comment))}
                          placeholder="답글을 남겨 보세요"
                          width="100%"
                        />
                      </div>
                      <Button label="등록" variant="primary" onClick={() => addComment(c.id)} isDisabled={busy} />
                    </div>
                  )}

                  {c.replies.length > 0 && (
                    <ul className="mt-2 space-y-2 border-l-2 border-[var(--border)] pl-3">
                      {c.replies.map((r) => (
                        <li key={r.id}>
                          <div className="flex items-center gap-2">
                            <Text size="sm" weight="semibold">{r.author}</Text>
                            <Text size="sm" color="secondary">{shortDate(r.createdAt)}</Text>
                            {r.mine && (
                              <span className="ml-auto">
                                <Button label="삭제" variant="ghost" size="sm" onClick={() => removeComment(r.id)} />
                              </span>
                            )}
                          </div>
                          <p className="whitespace-pre-line text-[14px] leading-relaxed text-[var(--text-muted)]">{r.body}</p>
                        </li>
                      ))}
          </ul>
                  )}
                </Card>
              </li>
            ))}
            {comments.length === 0 && commentsLoaded && (
              <li className="py-3 text-center">
                <Text size="sm" color="secondary">아직 댓글이 없어요. 첫 댓글을 남겨 보세요.</Text>
              </li>
            )}
            {comments.length === 0 && !commentsLoaded && (post.commentCount ?? 0) > 0 && (
              <li className="py-3 text-center">
                <Text size="sm" color="secondary">댓글을 불러오고 있어요…</Text>
              </li>
            )}
          </ul>

          {loggedIn ? (
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <div className="min-w-0 flex-1">
                <TextInput
                  label="댓글"
                  isLabelHidden
                  value={draft}
                  onChange={(v) => setDraft(v.slice(0, LIMITS.comment))}
                  placeholder="댓글을 남겨 보세요"
                  width="100%"
                />
              </div>
              <Button label="댓글 등록" variant="primary" onClick={() => addComment(null)} isDisabled={busy} />
            </div>
          ) : (
            <Card variant="muted" padding={4} className="mt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Text size="sm" color="secondary">
                  {post.category === "suggestion"
                    ? "댓글은 이 글을 볼 수 있는 사람만 볼 수 있어요. 쓰려면 로그인해 주세요."
                    : "댓글은 누구나 읽을 수 있어요. 쓰려면 로그인해 주세요."}
                </Text>
                <Button label="로그인하고 댓글 쓰기" variant="secondary" href={loginHref} />
              </div>
            </Card>
          )}
        </Card>
      </section>
    </div>
  );
}
