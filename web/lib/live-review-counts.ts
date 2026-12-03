"use client";

/**
 * 카드의 후기 수를 브라우저에서 갱신하는 작은 저장소.
 *
 * 화면은 배포 때 만들어지므로(revalidate = false) 카드에 박힌 숫자가 낡는다. 카드(components/ReviewBadge.tsx)
 * 하나하나가 마운트되면서 자기 공고 id 를 여기에 등록하고, 이 저장소가 **한 번에 모아 한 요청**으로
 * `/api/community/counts` 를 부른다 — 카드 12장이면 요청 12번이 아니라 1번이다.
 *
 *  - 조회에 실패하면 아무것도 바꾸지 않는다(서버가 그린 숫자 유지, 다음 화면에서 다시 시도).
 *  - 60초 안에 받은 숫자는 다시 묻지 않는다(목록 안을 오가며 요청이 쌓이지 않게).
 *  - 응답이 `no-store` 라 CDN·브라우저 캐시에 남지 않는다.
 */
import { MAX_COUNT_IDS } from "./review-counts";

const ENDPOINT = "/api/community/counts";
/** 같은 공고의 숫자를 다시 묻기까지의 시간 — 화면 안을 오갈 때 요청이 쌓이지 않게 */
export const FRESH_MS = 60_000;
/** 카드 여러 장이 거의 동시에 마운트되므로 잠깐 모았다가 한 요청으로 보낸다 */
const BATCH_DELAY_MS = 40;

type Entry = { count: number; at: number };

const values = new Map<string, Entry>();
const listeners = new Map<string, Set<() => void>>();
const queued = new Set<string>();
let timer: ReturnType<typeof setTimeout> | null = null;

/** 마지막으로 받은 후기 수 — 아직 없으면 undefined(배지는 서버 값 사용) */
export function getLiveCount(programId: string): number | undefined {
  return values.get(programId)?.count;
}

/** 그 공고의 숫자가 갱신되면 부를 함수를 등록한다 (해제 함수를 돌려준다) */
export function subscribeLiveCount(programId: string, listener: () => void): () => void {
  const set = listeners.get(programId) ?? new Set<() => void>();
  set.add(listener);
  listeners.set(programId, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(programId);
  };
}

/** 카드가 마운트될 때 부른다 — 값을 받아 둔 지 오래됐으면 조회 대기열에 넣는다 */
export function requestLiveCount(programId: string): void {
  if (!programId) return;
  const entry = values.get(programId);
  if (entry && Date.now() - entry.at < FRESH_MS) return;
  queued.add(programId);
  if (timer === null) {
    timer = setTimeout(() => {
      timer = null;
      void flush();
    }, BATCH_DELAY_MS);
  }
}

async function flush(): Promise<void> {
  while (queued.size > 0) {
    const ids = Array.from(queued).slice(0, MAX_COUNT_IDS);
    for (const id of ids) queued.delete(id);
    try {
      const res = await fetch(`${ENDPOINT}?ids=${encodeURIComponent(ids.join(","))}`, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) continue; // 400·429·500 — 서버가 그린 숫자를 그대로 둔다
      const data = (await res.json()) as { counts?: Record<string, unknown> };
      const counts = data?.counts ?? {};
      const at = Date.now();
      for (const id of ids) {
        const raw = counts[id];
        const count = typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
        values.set(id, { count, at });
        listeners.get(id)?.forEach((fn) => fn());
      }
    } catch {
      // 네트워크·JSON 실패 — 배지는 SSR 값 유지
    }
  }
}

/** 테스트용 — 저장소·대기열을 비운다 */
export function resetLiveReviewCountsForTests(): void {
  values.clear();
  listeners.clear();
  queued.clear();
  if (timer !== null) {
    clearTimeout(timer);
    timer = null;
  }
}
