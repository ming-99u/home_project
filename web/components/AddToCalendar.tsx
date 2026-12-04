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
  startDate,
  url,
  deadlineText,
  siteName,
}: {
  title: string;
  /** 마감일 YYYY-MM-DD — 부르는 쪽에서 deadlineEnd() 로 만든 값을 넘긴다 */
  date?: string | null;
  /** 접수 시작일 YYYY-MM-DD — 있으면 "접수 시작" 일정도 함께 저장할 수 있다 (2026-12-04) */
  startDate?: string | null;
  url: string;
  deadlineText?: string | null;
  siteName: string;
}) {
  const [saved, setSaved] = useState<"end" | "start" | null>(null);
  const day = calendarDate(date);
  const startDay = calendarDate(startDate);
  if (!day && !startDay) return null;

  const event: CalendarEvent | null = day
    ? {
        title: `${title} 마감`,
        date: day,
        url,
        description: `${siteName}에서 저장한 신청 마감일입니다.\n신청 기간: ${deadlineText?.trim() || day}\n자료: ${url}`,
      }
    : null;
  const startEvent: CalendarEvent | null = startDay
    ? {
        title: `${title} 접수 시작`,
        date: startDay,
        url,
        description: `${siteName}에서 저장한 접수 시작일입니다.\n신청 기간: ${deadlineText?.trim() || startDay}\n자료: ${url}`,
      }
    : null;

  function download(target: CalendarEvent, which: "end" | "start") {
    const blob = new Blob([icsText(target)], { type: "text/calendar;charset=utf-8" });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = icsFileName(target);
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    setSaved(which);
  }

  return (
    <section aria-label="마감일을 캘린더에 저장" className="rounded-[12px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3">
      <p className="text-[13px] font-bold text-[var(--text)]">내 캘린더에 마감일 저장</p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-[var(--text-subtle)]">
        종일 일정으로 저장하고 하루 전에 알림이 울립니다. 자료 링크도 함께 저장됩니다.
        {startEvent ? " 접수 시작일도 함께 저장할 수 있어요." : ""}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        {event ? (
          <>
            <a
              href={googleCalendarUrl(event)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--accent-dark)] hover:bg-[var(--surface-subtle)]"
            >
              마감일 · 구글 캘린더
            </a>
            <button
              type="button"
              onClick={() => download(event, "end")}
              className="inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--accent-dark)] hover:bg-[var(--surface-subtle)]"
            >
              {saved === "end" ? "애플 캘린더(.ics) 저장됨" : "마감일 · 애플 캘린더"}
            </button>
          </>
        ) : null}
        {startEvent ? (
          <>
            <a
              href={googleCalendarUrl(startEvent)}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--accent-dark)] hover:bg-[var(--surface-subtle)]"
            >
              접수 시작일 · 구글 캘린더
            </a>
            <button
              type="button"
              onClick={() => download(startEvent, "start")}
              className="inline-flex h-9 items-center rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--accent-dark)] hover:bg-[var(--surface-subtle)]"
            >
              {saved === "start" ? "애플 캘린더(.ics) 저장됨" : "접수 시작일 · 애플 캘린더"}
            </button>
          </>
        ) : null}
      </div>
    </section>
  );
}
