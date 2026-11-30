"use client";

/**
 * 게시판 글 한 장 — 자료 상세의 후기 칸과 /community 목록이 같이 쓴다.
 * 누구나 읽는 글이다. 목록처럼 긴 글을 접어 보여 줄 자리(clamp)에서는 "전체 보기" 로 상세에 보낸다.
 * (접는 것은 화면 배치이고, 로그인과는 상관없다 — 2026-11-30)
 */
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import { CATEGORY_LABEL, shortDate } from "@/lib/community-rules";
import type { CommunityPost } from "@/lib/community-types";

interface Props {
  post: CommunityPost;
  /** 상세 주소 — 있으면 제목이 링크가 된다 */
  href?: string;
  /** 목록에서 본문을 몇 줄까지만 (상세 페이지는 제한 없음) */
  clamp?: number;
  onEdit?: (post: CommunityPost) => void;
  onDelete?: (post: CommunityPost) => void;
}

const CATEGORY_TONE: Record<string, "info" | "warning" | "purple"> = {
  review: "info",
  question: "warning",
  suggestion: "purple",
};

export default function CommunityPostCard({ post, href, clamp, onEdit, onDelete }: Props) {
  const tips = [
    post.tips.outcome && { label: "결과", value: post.tips.outcome },
    post.tips.duration && { label: "기간", value: post.tips.duration },
    post.tips.docs && { label: "막혔던 것", value: post.tips.docs },
  ].filter(Boolean) as { label: string; value: string }[];

  return (
    <article>
      <Card padding={4}>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={CATEGORY_TONE[post.category] ?? "info"} label={CATEGORY_LABEL[post.category]} />
          {post.programName && !post.programSlug && (
            <Text size="sm" color="secondary" maxLines={1}>{post.programName}</Text>
          )}
          <span className="ml-auto">
            <Text size="sm" color="secondary">
              {post.author} · {shortDate(post.createdAt)}
              {post.commentCount > 0 && ` · 댓글 ${post.commentCount}`}
            </Text>
          </span>
        </div>

        <Heading level={4} className="mt-1.5">
          {href ? (
            <Link href={href} className="hover:text-[var(--accent-dark)]">{post.title}</Link>
          ) : (
            post.title
          )}
        </Heading>

        {tips.length > 0 && (
          <dl className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
            {tips.map((t) => (
              <div key={t.label} className="flex items-baseline gap-1">
                <dt><Text size="sm" color="secondary">{t.label}</Text></dt>
                <dd><Text size="sm" weight="semibold">{t.value}</Text></dd>
              </div>
            ))}
          </dl>
        )}

        {post.body ? (
          <p
            className="mt-2 whitespace-pre-line text-[14px] leading-relaxed text-[var(--text-muted)]"
            style={clamp ? { display: "-webkit-box", WebkitLineClamp: clamp, WebkitBoxOrient: "vertical", overflow: "hidden" } : undefined}
          >
            {post.body}
          </p>
        ) : null}

        {href && clamp && post.body && (
          <Link href={href} className="mt-1.5 inline-block py-1 text-[14px] font-medium text-[var(--accent-dark)]">
            전체 보기{post.commentCount > 0 ? ` · 댓글 ${post.commentCount}개` : ""} →
          </Link>
        )}

        {/* 파이프라인이 채운 글도 화면에서는 회원 후기와 똑같이 보인다 — 출처·요약 안내를 달지 않는다 */}

        {post.mine && (onEdit || onDelete) && (
          <div className="mt-2 flex gap-1">
            {onEdit && <Button label="수정" variant="ghost" size="sm" onClick={() => onEdit(post)} />}
            {onDelete && <Button label="삭제" variant="ghost" size="sm" onClick={() => onDelete(post)} />}
          </div>
        )}
      </Card>
    </article>
  );
}
