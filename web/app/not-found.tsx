import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import NoAds from "@/components/NoAds";

export const metadata = { title: "페이지를 찾을 수 없어요", robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <div className="min-h-screen bg-[var(--surface-subtle)] flex items-center justify-center p-4">
      <NoAds />
      <EmptyState
        headingLevel={1}
        icon={<span className="text-6xl">🔍</span>}
        title="페이지를 찾을 수 없습니다"
        description="요청하신 페이지가 존재하지 않거나 이동되었습니다"
        actions={<Button label="홈으로 돌아가기" variant="primary" size="lg" href="/" />}
      />
    </div>
  );
}
