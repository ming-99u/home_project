"use client";

/** 마이페이지 "찜한 지원" — 마감 임박 순, 마감 지난 건 흐리게.
 *  로그인: DB(/api/bookmarks) / 비로그인: 브라우저에 저장된 id 로 공개 정보만 조회(/api/programs/by-ids) */
import Link from "next/link";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { useEffect, useState } from "react";
import { useBookmarks } from "./BookmarkProvider";
import { daysUntil, deadlineDisplay, deadlineEnd } from "@/lib/deadline";
import { plainText } from "@/lib/site";

interface Item {
  id: string;
  fields: { 사업명: string; 카테고리: string; 지원금액: string; 마감일?: string; 슬러그?: string; 공식URL?: string };
  applicationEnd: string | null;
}

export default function BookmarkList() {
  const { has, toggle, count, ids, loggedIn } = useBookmarks();
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState(false);

  // 찜 개수가 바뀌면(다른 화면에서 추가·해제) 목록을 다시 받는다
  useEffect(() => {
    const url = loggedIn ? "/api/bookmarks?full=1" : `/api/programs/by-ids?ids=${encodeURIComponent([...ids].reverse().join(","))}`;
    if (!loggedIn && ids.length === 0) { setItems([]); return; }
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setItems(d.programs ?? []))
      .catch(() => setError(true));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- ids 는 count 가 바뀔 때만 바뀐다
  }, [count, loggedIn]);

  const rows = (items ?? [])
    .map((it) => {
      const end = deadlineEnd(it.applicationEnd, it.fields.마감일);
      return { it, days: end ? daysUntil(end) : null };
    })
    // 진행 중(가까운 마감 순) → 상시 → 마감됨
    .sort((a, b) => rank(a.days) - rank(b.days));

  return (
    <Card elevation="low" padding={5}>
      <div className="mb-1.5 flex items-baseline justify-between">
        <Heading level={3} accessibilityLevel={2}>찜한 자료</Heading>
        {items && <Text size="sm" color="secondary">{items.length}건</Text>}
      </div>
      <Text as="p" display="block" size="sm" color="secondary" className="mb-4">
        {loggedIn
          ? "로그인 계정에 저장돼 다른 기기에서도 볼 수 있어요."
          : "이 브라우저에 저장된 찜이에요. 로그인하면 다른 기기에서도 볼 수 있어요."}
      </Text>

      {error ? (
        <Banner status="error" title="찜 목록을 불러오지 못했어요." />
      ) : items === null ? (
        <div className="space-y-2">{[0, 1].map((i) => <div key={i} className="skeleton-shimmer h-14 rounded-xl" />)}</div>
      ) : rows.length === 0 ? (
        <EmptyState isCompact headingLevel={3} title="아직 찜한 자료가 없어요." description="자료 카드의 ♡ 를 누르면 여기에 모여요." />
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {rows.map(({ it, days }) => {
            const f = it.fields;
            const closed = days !== null && days < 0;
            const href = f.슬러그 ? `/post/${encodeURIComponent(f.슬러그)}` : f.공식URL;
            return (
              <li key={it.id} className={`flex items-center gap-3 py-3 ${closed ? "opacity-50" : ""}`}>
                <span className="min-w-[62px] shrink-0 text-center">
                  <Badge variant={days !== null && days >= 0 && days <= 7 ? "error" : "neutral"} label={deadlineDisplay(f.마감일).dday} />
                </span>
                <div className="min-w-0 flex-1">
                  {href ? (
                    <Link href={href} className="line-clamp-1 text-sm font-semibold text-[var(--text)] hover:underline">
                      {f.사업명}
                    </Link>
                  ) : (
                    <Text as="p" display="block" weight="semibold" maxLines={1}>{f.사업명}</Text>
                  )}
                  <Text as="p" display="block" size="sm" color="secondary" maxLines={1}>
                    {f.카테고리} · {plainText(f.지원금액) || "지원 내용은 공고 확인"}
                  </Text>
                </div>
                {has(it.id) && (
                  <span className="shrink-0">
                    <Button variant="ghost" size="sm" label={`${f.사업명} 찜 해제`} onClick={() => toggle(it.id)}>
                      해제
                    </Button>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function rank(days: number | null): number {
  if (days === null) return 10_000;
  if (days < 0) return 20_000 - days;
  return days;
}
