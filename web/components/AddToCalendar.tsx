"use client";

import { useState } from "react";
import { calendarDate, googleCalendarUrl, icsFileName, icsText, type CalendarEvent } from "@/lib/calendar";

/**
 * 신청 마감일을 내 캘린더에 저장 — 구글 캘린더 링크와 .ics 파일.
 *
 * 서버에 파일을 만들지 않고 브라우저에서만 만든다. 그래서 상세 페이지의 정적 캐시
 * (revalidate = false)가 그대로 유지되고, 마감일이 지난 자료에는 버튼을 두지 않는다.
 */
export default function AddToCalendar({
  title,
  date,
  url,
  deadlineText,
  siteName,
}: {
  title: string;
  /** 마감일 YYYY-MM-DD — 부르는 쪽에서 deadlineEnd() 로 만든 값을 넘긴다 */
  date?: string | null;
  url: string;
  deadlineText?: string | null;
  siteName: string;
}) {
  const [saved, setSaved] = useState(false);
  const day = calendarDate(date);
  if (!day) return null;

  const event: CalendarEvent = {
    title: `${title} 마감`,
    date: day,
    url,
    description: `${siteName}에서 저장한 신청 마감일입니다.\n신청 기간: ${deadlineText?.trim() || day}\n자료: ${url}`,
  };

  function download() {
    const blob = new Blob([icsText(event)], { type: "text/calendar;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = icsFileName(event);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    setSaved(true);
  }

  return (
    <section aria-label="마감일을 캘린더에 저장" className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
      <p className="text-[13px] font-bold text-[var(--text)]">내 캘린더에 마감일 저장</p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-subtle)]">
        마감일 당일 종일 일정으로 저장하고 하루 전에 알림이 울립니다. 자료 링크도 함께 저장됩니다.
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <a
          href={googleCalendarUrl(event)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--accent-dark)] hover:bg-[var(--surface-subtle)]"
        >
          Google 캘린더에 추가
        </a>
        <button
          type="button"
          onClick={download}
          className="inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--accent-dark)] hover:bg-[var(--surface-subtle)]"
        >
          {saved ? "캘린더 파일 저장됨" : "캘린더 파일(.ics)로 저장"}
        </button>
      </div>
    </section>
  );
}
