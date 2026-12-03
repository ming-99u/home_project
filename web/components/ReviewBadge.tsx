"use client";

import { useEffect, useState } from "react";
import { Badge } from "@astryxdesign/core/Badge";
import { getLiveCount, requestLiveCount, subscribeLiveCount } from "@/lib/live-review-counts";

/**
 * 카드의 `후기·팁 N` 배지 — 서버가 그린 숫자를 그리고, 마운트되면 그 자료의 최신 후기 수만 받아 덮어쓴다.
 * (화면은 배포 때 만들어져 숫자가 낡는다 — lib/review-counts.ts 설명 참고)
 *
 * 첫 렌더는 서버 HTML 과 같아야 하므로(하이드레이션) 서버 값을 그대로 쓰고, 조회 결과가 온 뒤에만 바꾼다.
 * 조회가 실패하면 조용히 서버 값 그대로 둔다. 0 이면 배지를 그리지 않는다(서버·브라우저 같은 기준).
 */
export default function ReviewBadge({
  programId,
  count,
  label = "후기·팁",
}: {
  programId: string;
  /** 서버(SSR)가 센 후기 수 — 없으면 0 */
  count?: number;
  /** 배지 앞말 */
  label?: string;
}) {
  const [live, setLive] = useState<number | undefined>(undefined);

  useEffect(() => {
    if (!programId) return;
    setLive(getLiveCount(programId));
    const off = subscribeLiveCount(programId, () => setLive(getLiveCount(programId)));
    requestLiveCount(programId);
    return off;
  }, [programId]);

  const value = live ?? count ?? 0;
  if (value <= 0) return null;
  return <Badge variant="info" label={`${label} ${value}`} />;
}
