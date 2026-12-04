"use client";

import { Card } from "@astryxdesign/core/Card";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import CategoryIcon from "./CategoryIcon";
import BookmarkButton from "./BookmarkButton";
import ReviewBadge from "./ReviewBadge";
import { CATEGORY_COLORS, categoryLabel } from "@/lib/constants";
import { AGENCY_COLORS } from "@/lib/regions";
import { deadlineDisplay, untilSuffix } from "@/lib/deadline";
import { plainText } from "@/lib/site";

interface ProgramCardProps {
  data: {
    id: string;
    fields: {
      사업명: string;
      카테고리: string;
      지원대상: string;
      지원금액: string;
      요약?: string;
      마감일?: string;
      슬러그?: string;
      공식URL?: string;
      시도?: string;
      시군구?: string;
      /** 공사 코드 (LH/SH/GH) */
      공사?: string;
      /** 정정·재공고를 원 공고로 합친 카드 — '정정' 배지 (lib/amendments.ts) */
      정정?: boolean;
      정정횟수?: number;
    };
    /** 공개된 회원 후기·꿀팁 수 — 0·없음이면 배지를 그리지 않는다 */
    reviewCount?: number;
  };
}

export default function ProgramCard({ data }: ProgramCardProps) {
  const f = data.fields;
  const color = CATEGORY_COLORS[f.카테고리] || CATEGORY_COLORS["기타복지"];
  const slug = f.슬러그;

  const dl = deadlineDisplay(f.마감일);
  const region = [f.시도, f.시군구].filter(Boolean).join(" ");
  const summary = f.요약 ? plainText(f.요약) : "";
  const target = plainText(f.지원대상);
  const reviewCount = typeof data.reviewCount === "number" && data.reviewCount > 0 ? data.reviewCount : 0;

  /** 마감 상태는 카드마다 정확히 하나만 — 우선순위대로 */
  const deadline = !f.마감일 ? (
    <Text color="secondary">일정 확인 필요</Text>
  ) : dl.days !== null && dl.days >= 0 && dl.days <= 7 ? (
    <Badge variant="error" label={dl.dday} />
  ) : dl.days === null && dl.dday === "상시" && dl.text === "상시 신청 가능" ? (
    <Text color="secondary" weight="semibold">상시모집</Text>
  ) : (
    <Text color="secondary" hasTabularNumbers>{dl.closed ? "마감" : dl.text.includes(" ~ ") ? untilSuffix(dl.text) : dl.text}</Text>
  );

  // 카드 전체는 상세로 가는 링크(stretched link)다. 안쪽에서 따로 동작해야 하는 것만 z-20 으로 위에 띄운다
  // (링크 안에 링크·버튼을 넣으면 잘못된 HTML 이 되므로 카드 밖 형제로 두고 덮는 방식을 쓴다).
  const detailHref = slug ? `/post/${encodeURIComponent(slug)}` : f.공식URL || null;
  const externalDetail = !slug && !!f.공식URL;
  // 카드에서 바로 그 사업을 물고 후기 쓰기로 — 게시판 작성 폼이 지원사업을 미리 골라 둔다
  const writeHref = data.id
    ? `/community?write=1&program_id=${encodeURIComponent(data.id)}&name=${encodeURIComponent(f.사업명)}`
    : null;

  return (
    <Card elevation="low" className={`card-hover program-card group relative flex h-full min-w-0 flex-col p-5${summary ? " has-summary" : ""}`}>
      {detailHref && (
        <Link
          href={detailHref}
          aria-label={`${f.사업명} ${slug ? "자세히 보기" : "공식 페이지로 이동 (새 창)"}`}
          {...(externalDetail ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          className="absolute inset-0 z-10 rounded-[var(--r-lg)]"
        >
          <span className="sr-only">{f.사업명} 자세히 보기</span>
        </Link>
      )}

      {/* 카테고리 — 색은 아이콘과 글자에만, 배경은 쓰지 않는다 */}
      {/* 오른쪽(후기 배지·마감 문구)은 줄어들 수 있게 둔다. 마감 원문이 긴 사업(예: "휴가를 시작한 날 이후 1개월부터…")은
          한 줄로 뻗어 카드와 화면을 오른쪽으로 밀어냈다 — 좁은 화면에서는 말줄임으로 자른다.
          지역은 2026-11-30 부터 이 줄로 올렸다. 아래 한 줄에 [지역][후기 쓰기][자세히 보기][찜] 을 다 넣으면
          `전남 여…` 처럼 잘려, 어디 사업인지가 카드에서 사라졌다(지역은 목록을 고르는 핵심 정보다). */}
      <div className="mb-3 flex items-center gap-2">
        <span
          className="inline-flex shrink-0 items-center gap-1.5 text-[13px] font-bold tracking-tight"
          style={{ color }}
        >
          <CategoryIcon name={f.카테고리} className="h-3.5 w-3.5" />
          {categoryLabel(f.카테고리)}
        </span>
        {f.공사 && (
          <span
            className="inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-bold"
            style={{ color: AGENCY_COLORS[f.공사] ?? "var(--text-subtle)", background: "var(--surface-subtle)" }}
            aria-label={`${f.공사} 공고`}
          >
            {f.공사}
          </span>
        )}
        {f.정정 && (
          <span
            className="inline-flex shrink-0 items-center rounded px-1.5 py-0.5 text-[11px] font-bold"
            style={{ color: "var(--danger)", background: "var(--danger-soft)" }}
            title="정정·재공고가 반영된 공고입니다"
          >
            정정{f.정정횟수 && f.정정횟수 > 1 ? ` ${f.정정횟수}회` : ""}
          </span>
        )}
        {region && (
          <span className="inline-flex shrink-0 items-center gap-1 text-[13px] font-medium text-[var(--text-subtle)]">
            <svg className="h-3 w-3 shrink-0" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M17.657 16.657L13.414 20.9a2 2 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span className="whitespace-nowrap">{region}</span>
          </span>
        )}
        <span className="ml-auto flex min-w-0 items-center justify-end gap-1.5">
          {/* 후기가 쌓인 사업만 — "실제로 신청해 본 사람이 있다" 는 신호가 상세로 들어갈 이유가 된다.
              회원 후기 + 블로그를 읽고 다시 쓴 현장 후기(lib/reviews.ts)를 함께 센다.
              숫자는 배포 때 HTML 에 박히므로, 마운트 뒤 ReviewBadge 가 최신 후기 수로 덮어쓴다. */}
          <ReviewBadge programId={data.id} count={reviewCount} label="후기·팁" />
          <span className="min-w-0 truncate text-right">{deadline}</span>
        </span>
      </div>

      {/* 사업명이 카드의 주인공 */}
      <Heading level={3} maxLines={2} hasTruncateTooltip={false} className="mb-3">
        {f.사업명}
      </Heading>

      {/* 한 줄 요약 — 2차 가공된 사업만 있다. 카드만 보고도 무슨 사업인지 알 수 있게 */}
      {summary && (
        <Text as="p" display="block" color="secondary" maxLines={2} hasTruncateTooltip={false} className="mb-3 text-[15px] leading-[1.6]">{summary}</Text>
      )}

      {/* 금액 — 사용자가 가장 먼저 찾는 값이라 라벨을 붙여 크게 */}
      {f.지원금액 && (
        <div className="program-amount mb-3">
          <Text display="block" color="secondary" weight="semibold">
            임대조건
          </Text>
          <Text display="block" weight="bold" maxLines={2} hasTruncateTooltip={false} className="mt-0.5 text-[15px]">
            {plainText(f.지원금액)}
          </Text>
        </div>
      )}

      {/* 대상 — 요약(2차 가공)이 있으면 카드에서는 뺀다. 카드에서 다 읽으면 상세로 들어갈 이유가 없고 휴대폰 카드가 300px 를 넘는다 */}
      {!summary && target && (
        <div className="flex-1">
          <Text as="p" display="block" color="secondary" maxLines={2} hasTruncateTooltip={false} className="text-[15px] leading-[1.6]">{target}</Text>
        </div>
      )}

      <div className="mt-4 flex items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
        <span className="flex min-w-0 items-center gap-2">
          {/* 후기 쓰기 — 그 사업을 물고 게시판 작성 폼으로 (링크 안 링크가 되지 않게 형제로 두고 위로 띄운다) */}
          {writeHref && (
            <Button href={writeHref} label={`${f.사업명} 청약 팁 쓰기`} variant="secondary" size="sm" className="relative z-20 shrink-0">
              팁 쓰기
            </Button>
          )}
          <span className="flex items-center gap-0.5 text-[13px] font-bold text-[var(--text-subtle)] transition-colors group-hover:text-[var(--accent-dark)]">
            <Text color="inherit" weight="bold">{detailHref ? "자세히 보기" : "상세 정보 준비 중"}</Text>
            <svg className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth={2.4} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" />
            </svg>
          </span>
          <span className="relative z-20">
            <BookmarkButton programId={data.id} name={f.사업명} />
          </span>
        </span>
      </div>
    </Card>
  );
}
