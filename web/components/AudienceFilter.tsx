"use client";

/**
 * 대상 계층 칩 — 청년·신혼·고령자… 로 지금 화면의 카드를 거른다.
 *
 * 정적 HTML 을 그대로 두고(검색엔진은 모든 카드를 읽는다) 브라우저에서 숨기기만 한다.
 * 카드는 `data-audience="youth,newlywed"` 로 자기 계층을 들고 있고, 여기서 칩을 누르면
 * 그 낱말이 없는 카드에 `hidden` 을 붙인다. 새로 고치거나 서버를 다시 부르지 않는다.
 *
 * 배포 때 만든 HTML 이 그대로 나가므로 Workers CPU 를 쓰지 않는다(docs/isr-cache.md).
 */
import { useState } from "react";
import { AUDIENCES } from "@/lib/audience";

export default function AudienceFilter({
  counts,
  active: controlled,
  onChange,
}: {
  counts: Record<string, number>;
  /** 상태를 부모가 들고 있을 때(2026-12-20 /open 의 '더 보기' 목록) */
  active?: string | null;
  onChange?: (id: string | null) => void;
}) {
  const [internal, setInternal] = useState<string | null>(null);
  const active = controlled !== undefined ? controlled : internal;

  function apply(next: string | null) {
    if (onChange) {
      // 부모가 목록을 직접 거르는 화면 — DOM 숨김 대신 선택만 넘긴다
      onChange(next);
      return;
    }
    setInternal(next);
    if (typeof document === "undefined") return;
    const cards = document.querySelectorAll<HTMLElement>("[data-audience]");
    cards.forEach((card) => {
      const values = (card.dataset.audience ?? "").split(",");
      card.hidden = next ? !values.includes(next) : false;
    });
    // 섹션 제목 뒤 "n건" 표시도 함께 바꾼다
    document.querySelectorAll<HTMLElement>("[data-audience-count]").forEach((node) => {
      node.textContent = next ? `· ${counts[next] ?? 0}건` : "";
    });
  }

  return (
    // 휴대폰에서는 한 줄 가로 스크롤 — 칩이 7~8개라 그냥 두면 두세 줄을 차지해 첫 카드가 화면 아래로 밀린다(2026-12-10)
    <nav
      aria-label="대상 계층으로 거르기"
      className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-1 whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0"
    >
      <span className="mr-0.5 text-[12px] font-bold text-[var(--text-subtle)]">대상</span>
      <button type="button" className="chip" aria-pressed={active === null} onClick={() => apply(null)}>
        전체
      </button>
      {AUDIENCES.filter((audience) => (counts[audience.id] ?? 0) > 0).map((audience) => (
        <button
          key={audience.id}
          type="button"
          className="chip"
          aria-pressed={active === audience.id}
          onClick={() => apply(active === audience.id ? null : audience.id)}
        >
          {audience.label} {counts[audience.id]}
        </button>
      ))}
    </nav>
  );
}
