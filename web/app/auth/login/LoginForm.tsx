"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeRedirect } from "@/lib/safe-url";
import AuthShell from "@/components/AuthShell";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import { Link as AxLink } from "@astryxdesign/core/Link";
import { Divider } from "@astryxdesign/core/Divider";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import SocialButtons from "@/components/SocialButtons";
import type { ProviderId } from "@/lib/oauth-providers";

/** 동일 오리진 상대경로만 허용 — 외부 URL 리디렉션(Open Redirect) 방지 */

export default function LoginForm({ enabled }: { enabled: ProviderId[] }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = safeRedirect(searchParams.get("callbackUrl"));

  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [error, setError]       = useState("");
  const [loading, setLoading]   = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    const res = await signIn("credentials", { email, password, redirect: false, callbackUrl });
    if (res?.error) {
      setError("이메일 또는 비밀번호가 올바르지 않습니다");
    } else {
      router.push(callbackUrl);
    }
    setLoading(false);
  };

  return (
    <AuthShell title="로그인하고 찜한 자료를 모아 두세요">
      <SocialButtons enabled={enabled} callbackUrl={callbackUrl} />
      {enabled.length > 0 && (
        <Text size="sm" color="secondary">
          처음 소셜 계정으로 시작하면 <AxLink href="/terms" hasUnderline color="inherit">이용약관</AxLink>과{" "}
          <AxLink href="/privacy" hasUnderline color="inherit">개인정보처리방침</AxLink>에 동의한 것으로 봐요.
        </Text>
      )}
      {enabled.length > 0 && <Divider label="또는 이메일로" />}

      <form onSubmit={handleSubmit}>
        <VStack gap={3}>
          <TextInput label="이메일" type="email" autoComplete="email" value={email} onChange={setEmail} placeholder="your@email.com" />
          <TextInput label="비밀번호" type="password" autoComplete="current-password" value={password} onChange={setPassword} placeholder="••••••••" />
          <AxLink href="/auth/forgot" size="sm" color="secondary">비밀번호를 잊으셨나요?</AxLink>
          {error && <Banner status="error" title={error} />}
          <Button type="submit" variant="primary" size="lg" width="100%" label={loading ? "로그인 중..." : "로그인"} isDisabled={loading} />
        </VStack>
      </form>

      <Text size="sm" color="secondary" justify="center" display="block">
        계정이 없으신가요?{" "}
        <AxLink href={`/auth/signup${callbackUrl === "/" ? "" : `?callbackUrl=${encodeURIComponent(callbackUrl)}`}`} weight="medium">회원가입</AxLink>
      </Text>
    </AuthShell>
  );
}
