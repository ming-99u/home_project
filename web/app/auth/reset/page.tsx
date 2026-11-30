import { Suspense } from "react";
import ResetForm from "./ResetForm";

export const metadata = { title: "새 비밀번호 정하기", robots: { index: false, follow: false } };

export default function ResetPage() {
  // useSearchParams(토큰 읽기) 때문에 Suspense 가 필요하다 — 로그인 화면과 같은 구조
  return (
    <Suspense>
      <ResetForm />
    </Suspense>
  );
}
