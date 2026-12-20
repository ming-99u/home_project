"use client";

/**
 * `/latest` 카드 그리드 — 첫 장만 서버 HTML 에 그리고 나머지는 **'더 보기'** 로 그린다 (2026-12-20 점검).
 *
 * `/latest` 한 페이지가 465KB(카드 44장)까지 커 모바일 전송량이 컸다. 같은 데이터를 props 로 받아 두고
 * 처음 12장만 그리고, 버튼을 누를 때 12장씩 더 그린다(추가 요청 없음).
 */
import { useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import ProgramCard from "./ProgramCard";
import type { FreshKind, ProgramRecord } from "@/lib/db";

export default function MoreGrid({
  items,
  freshBadge = false,
  initial = 12,
  step = 12,
}: {
  items: (ProgramRecord & { kind?: FreshKind })[];
  /** 새 소식 목록 — 카드 위에 '새 공고'·'새로 정리' 배지를 단다 */
  freshBadge?: boolean;
  initial?: number;
  step?: number;
}) {
  const [shown, setShown] = useState(initial);
  const visible = items.slice(0, shown);
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((p) => (
          <div key={p.id} className="relative">
            {freshBadge && (
              <span className="absolute -top-2 right-3 z-10">
                <Badge variant={p.kind === "new" ? "info" : "neutral"} label={p.kind === "new" ? "새 공고" : "새로 정리"} />
              </span>
            )}
            <ProgramCard data={p} />
          </div>
        ))}
      </div>
      {shown < items.length && (
        <div className="mt-4 flex justify-center">
          <Button
            variant="secondary"
            label={`더 보기 (${items.length - shown}건)`}
            onClick={() => setShown((prev) => Math.min(items.length, prev + step))}
          />
        </div>
      )}
    </>
  );
}
