"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import AuthShell from "@/components/AuthShell";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";

// lib/password-reset.ts 의 MIN_PASSWORD_LENGTH 와 같은 값. 거기서 가져오면 node:crypto 가
// 클라이언트 번들로 딸려 온다 — 서버가 어차피 다시 검사하므로 여기선 숫자만 둔다.
const MIN_PASSWORD_LENGTH = 8;

export default function ResetForm() {
  const router = useRouter();
  const token = useSearchParams().get("token") ?? "";

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // 두 번 입력이 다른 건 서버에 갈 것도 없이 여기서 잡는다
    if (password !== confirm) {
      setError("두 비밀번호가 서로 달라요");
      return;
    }
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "비밀번호를 바꾸지 못했어요.");
      } else {
        setDone(true);
        // 새 비밀번호로 직접 로그인하게 한다 (자동 로그인하지 않는다)
        setTimeout(() => router.push("/auth/login"), 2000);
      }
    } catch {
      setError("연결이 어려워요. 잠시 후 다시 시도해 주세요.");
    }
    setLoading(false);
  };

  return (
    <AuthShell title="새 비밀번호를 정해 주세요">
      {!token ? (
        <VStack gap={4}>
          <Text as="p">링크가 올바르지 않아요.</Text>
          <Text as="p" size="sm" color="secondary">
            메일의 버튼을 다시 눌러 주세요. 주소가 잘려서 붙여진 걸 수도 있어요.
          </Text>
          <Button label="링크 다시 받기" variant="primary" size="lg" width="100%" href="/auth/forgot" />
        </VStack>
      ) : done ? (
        <VStack gap={4} role="status">
          <Text as="p">비밀번호를 바꿨어요. 새 비밀번호로 로그인해 주세요.</Text>
          <Button label="로그인하러 가기" variant="primary" size="lg" width="100%" href="/auth/login" />
        </VStack>
      ) : (
        <form onSubmit={handleSubmit}>
          <VStack gap={3}>
            <TextInput label="새 비밀번호" type="password" autoComplete="new-password" value={password} onChange={setPassword} placeholder={`${MIN_PASSWORD_LENGTH}자 이상`} />
            <TextInput label="새 비밀번호 확인" type="password" autoComplete="new-password" value={confirm} onChange={setConfirm} placeholder="한 번 더" />
            {error && <Banner status="error" title={error} endContent={<Button label="링크 다시 받기" size="sm" href="/auth/forgot" />} />}
            <Button type="submit" variant="primary" size="lg" width="100%" label={loading ? "바꾸는 중..." : "비밀번호 바꾸기"} isDisabled={loading} />
          </VStack>
        </form>
      )}
    </AuthShell>
  );
}
