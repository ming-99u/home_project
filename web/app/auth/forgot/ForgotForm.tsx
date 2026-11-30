"use client";

import { useState } from "react";
import AuthShell from "@/components/AuthShell";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import { Link as AxLink } from "@astryxdesign/core/Link";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";

export default function ForgotForm() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/forgot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "메일을 보내지 못했어요. 잠시 후 다시 시도해 주세요.");
      } else {
        setSent(true);
      }
    } catch {
      setError("연결이 어려워요. 잠시 후 다시 시도해 주세요.");
    }
    setLoading(false);
  };

  return (
    <AuthShell title="비밀번호를 새로 정할 링크를 보내 드려요">
      {sent ? (
        // 가입 여부를 알려주지 않기 위해, 가입된 메일이든 아니든 같은 문구를 보여 준다
        <VStack gap={4} role="status">
          <Text as="p">
            <strong>{email}</strong> 으로 메일을 보냈어요.<br />
            메일함에서 <strong>새 비밀번호 정하기</strong> 를 눌러 주세요.
          </Text>
          <Text as="p" size="sm" color="secondary">
            링크는 30분 동안만 열려요. 메일이 안 보이면 스팸함도 확인해 주세요.
            가입된 이메일일 때만 메일이 갑니다.
          </Text>
          <Button label="로그인으로 돌아가기" variant="primary" size="lg" width="100%" href="/auth/login" />
        </VStack>
      ) : (
        <form onSubmit={handleSubmit}>
          <VStack gap={3}>
            <TextInput label="가입한 이메일" type="email" autoComplete="email" value={email} onChange={setEmail} placeholder="your@email.com" />
            {error && <Banner status="error" title={error} />}
            <Button type="submit" variant="primary" size="lg" width="100%" label={loading ? "보내는 중..." : "재설정 링크 받기"} isDisabled={loading} />
          </VStack>
        </form>
      )}

      {!sent && (
        <Text size="sm" color="secondary" justify="center" display="block">
          비밀번호가 기억났나요? <AxLink href="/auth/login" weight="medium">로그인</AxLink>
        </Text>
      )}
    </AuthShell>
  );
}
