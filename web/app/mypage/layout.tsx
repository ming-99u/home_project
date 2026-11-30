import type { Metadata } from "next";

export const metadata: Metadata = { title: "찜한 자료", robots: { index: false, follow: false } };

export default function MyPageLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
