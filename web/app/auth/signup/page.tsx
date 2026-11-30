import { Suspense } from "react";
import { enabledProviders } from "@/lib/auth";
import SignupForm from "./SignupForm";

export const metadata = { title: "회원가입" };

export default function SignupPage() {
  const enabled = enabledProviders();
  return (
    <Suspense>
      <SignupForm enabled={enabled} />
    </Suspense>
  );
}
