"use client";

/**
 * 찜 상태를 페이지 전체에서 한 번만 불러와 나눠 쓴다 (카드마다 요청하지 않도록).
 *  - 로그인: DB(/api/bookmarks). 처음 로그인하면 브라우저에 저장해 둔 찜을 DB 로 옮긴다.
 *  - 비로그인: 브라우저(localStorage)에만 저장하고, 처음 찜할 때 로그인 안내를 띄운다.
 */
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";

const LOCAL_KEY = "gyowon.bookmarks";

interface BookmarkContextValue {
  has: (id: string) => boolean;
  toggle: (id: string) => void;
  count: number;
  /** 찜한 id (최근 찜이 뒤) — 비회원 찜 목록이 카드 정보를 조회할 때 쓴다 */
  ids: string[];
  loggedIn: boolean;
}

const BookmarkContext = createContext<BookmarkContextValue | null>(null);

function readLocal(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(LOCAL_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function writeLocal(ids: string[]) {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(ids));
  } catch {
    /* 저장 못 해도 화면은 동작 */
  }
}

export default function BookmarkProvider({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const [ids, setIds] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loggedIn = status === "authenticated";

  useEffect(() => {
    if (status === "loading") return;
    if (!loggedIn) {
      setIds(new Set(readLocal()));
      return;
    }
    // 로그인 상태 — 브라우저에 남은 찜이 있으면 먼저 DB 로 옮긴다
    const local = readLocal();
    const req = local.length
      ? fetch("/api/bookmarks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids: local }) })
      : fetch("/api/bookmarks");
    req
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.ids) return;
        setIds(new Set(d.ids));
        if (local.length) writeLocal([]);
      })
      .catch(() => {});
  }, [status, loggedIn]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  }, []);

  const toggle = useCallback(
    (id: string) => {
      const on = !ids.has(id);
      const next = new Set(ids);
      if (on) next.add(id);
      else next.delete(id);
      setIds(next); // 먼저 화면에 반영

      if (!loggedIn) {
        writeLocal(Array.from(next));
        if (on) showToast("이 브라우저에 찜해 뒀어요. 로그인하면 마감 전에 알려드려요.");
        return;
      }
      fetch("/api/bookmarks", {
        method: on ? "POST" : "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(on ? { ids: [id] } : { id }),
      })
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((d) => {
          if (d?.ids) setIds(new Set(d.ids));
          if (on) showToast("찜했어요. 마감 7일 전과 하루 전에 알려드려요.");
        })
        .catch(() => {
          setIds(ids); // 실패하면 되돌린다
          showToast("잠시 후 다시 시도해 주세요.");
        });
    },
    [ids, loggedIn, showToast]
  );

  const value = useMemo(
    () => ({ has: (id: string) => ids.has(id), toggle, count: ids.size, ids: Array.from(ids), loggedIn }),
    [ids, toggle, loggedIn]
  );

  return (
    <BookmarkContext.Provider value={value}>
      {children}
      {toast && (
        <div role="status" className="bookmark-toast">
          <span>{toast}</span>
          {!loggedIn && toast.includes("로그인") && (
            <Link href="/auth/login" onClick={() => setToast(null)}>로그인</Link>
          )}
        </div>
      )}
    </BookmarkContext.Provider>
  );
}

export function useBookmarks(): BookmarkContextValue {
  const ctx = useContext(BookmarkContext);
  return ctx ?? { has: () => false, toggle: () => {}, count: 0, ids: [], loggedIn: false };
}
