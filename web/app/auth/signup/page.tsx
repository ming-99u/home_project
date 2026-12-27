import { Suspense } from "react";
import { enabledProviders } from "@/lib/auth";
import SignupForm from "./SignupForm";

export const metadata = { title: "회원가입" };

// 켜진 소셜은 Worker 환경변수가 정한다 — 빌드 때 굳으면 키를 넣어도 버튼이 안 뜬다
export const dynamic = "force-dynamic";

export default function SignupPage() {
  const enabled = enabledProviders();
  return (
    <Suspense>
      <SignupForm enabled={enabled} />
    </Suspense>
  );
}
