import { Suspense } from "react";
import { enabledProviders } from "@/lib/auth";
import LoginForm from "./LoginForm";

export const metadata = { title: "로그인" };

// 켜진 소셜은 Worker 환경변수가 정한다 — 빌드 때 굳으면 키를 넣어도 버튼이 안 뜬다
export const dynamic = "force-dynamic";

export default function LoginPage() {
  // 서버에서만 읽을 수 있는 환경변수로 어떤 소셜을 켤지 정한다
  const enabled = enabledProviders();
  return (
    <Suspense>
      <LoginForm enabled={enabled} />
    </Suspense>
  );
}
