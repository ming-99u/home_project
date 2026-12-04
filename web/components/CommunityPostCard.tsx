"use client";

/**
 * 게시판 글 한 장 — 지원사업 상세의 후기 칸과 /community 목록이 같이 쓴다.
 * 누구나 읽는 글이다. 목록처럼 긴 글을 접어 보여 줄 자리(clamp)에서는 "전체 보기" 로 상세에 보낸다.
 * (접는 것은 화면 배치이고, 로그인과는 상관없다 — 2026-11-30)
 *
 * **카드 어디를 눌러도 그 글로 간다**(2026-12-04) — 예전에는 제목이나 "전체 보기" 글자만 링크라,
 * 카드 본문을 눌러도 아무 일이 없었다. 링크를 카드 위에 덮는 방식(stretched link)은 ProgramCard 와 같다:
 * 링크 안에 버튼을 넣으면 잘못된 HTML 이 되므로 덮는 링크는 형제로 두고, 수정·삭제 버튼만 z-20 으로 위에 띄운다.
 * 휴대폰에서는 카드 전체(최소 44px 이상)가 터치 영역이 된다.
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
  /** 상세 주소 — 있으면 카드 전체가 이 주소로 가는 링크가 된다 */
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
  const canEdit = !!(post.mine && (onEdit || onDelete));

  return (
    <article>
      <Card padding={4} className={href ? "card-hover group relative" : undefined}>
        {/* 카드 전체를 덮는 링크 — 안쪽 버튼(수정·삭제)은 z-20 으로 위에 선다 */}
        {href && (
          <Link
            href={href}
            aria-label={`${post.title} — 글 전체 보기`}
            className="absolute inset-0 z-10 rounded-[var(--r-lg)]"
          >
            <span className="sr-only">{post.title} 글 전체 보기</span>
          </Link>
        )}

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

        {/* 제목은 링크가 아니라 제목 그대로 두고, 위에 덮은 링크가 카드 전체를 맡는다 — 링크 안 링크를 만들지 않는다 */}
        <Heading level={4} className={href ? "mt-1.5 transition-colors group-hover:text-[var(--accent-dark)]" : "mt-1.5"}>
          {post.title}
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

        {/* 접어 둔 글 — 카드 전체가 이미 링크라 여기는 글자가 아니라 "더 있다"는 표시다 */}
        {href && clamp && post.body && (
          <span className="mt-1.5 inline-block py-1 text-[14px] font-medium text-[var(--accent-dark)]">
            전체 보기{post.commentCount > 0 ? ` · 댓글 ${post.commentCount}개` : ""} →
          </span>
        )}

        {/* 웹 후기 글은 작성자가 '웹 후기' 로 온다 — 회원이 쓴 글처럼 보이게 하지 않는다 */}

        {canEdit && (
          <div className="relative z-20 mt-2 flex gap-1">
            {onEdit && <Button label="수정" variant="ghost" size="sm" onClick={() => onEdit(post)} />}
            {onDelete && <Button label="삭제" variant="ghost" size="sm" onClick={() => onDelete(post)} />}
          </div>
        )}
      </Card>
    </article>
  );
}
