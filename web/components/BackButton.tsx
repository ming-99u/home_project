"use client";

import { Button } from "@astryxdesign/core/Button";
import { useRouter } from "next/navigation";
import { prevInAppPath } from "@/components/RouteTracker";

/**
 * 뒤로가기.
 * fallback 을 주면: 직전 화면이 사이트 안이면 뒤로, 아니면(주소로 바로 들어옴 등) fallback 으로 이동 — 사이트 밖으로 나가지 않게.
 * fallback 이 없으면 브라우저 뒤로가기 그대로.
 *
 * 돌아갈 때 화면 위치는 브라우저·Next 가 기억해 둔 그 자리로 되돌린다(목록을 보다가 상세로 온 경우
 * 보던 목록 위치) — 여기서 스크롤을 직접 만지지 않는다. 예전에는 전역 `html{scroll-behavior:smooth}`
 * 때문에 이 복원까지 부드럽게 미끄러져 위치가 어긋나 보였는데, 그 설정을 걷어낸 뒤로는(2026-11-30)
 * 즉시 제자리에 놓인다. 실패해서 fallback 으로 새로 이동할 때는 Next 가 페이지 맨 위에서 시작한다.
 */
export default function BackButton({ fallback, className = "mb-6" }: { fallback?: string; className?: string }) {
  const router = useRouter();
  const onClick = () => {
    if (fallback && !prevInAppPath()) router.push(fallback);
    else router.back();
  };
  return (
    <Button label="← 뒤로가기" variant="ghost" size="sm" onClick={onClick} className={className} />
  );
}
