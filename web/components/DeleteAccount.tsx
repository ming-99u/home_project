"use client";

/**
 * 회원 탈퇴 — 찜 화면 맨 아래.
 * 펼치면 지워지는 항목을 보여 주고, '탈퇴'를 직접 입력해야 버튼이 켜진다.
 */
import { useState } from "react";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Link as AxLink } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { signOut } from "next-auth/react";

const CONFIRM_WORD = "탈퇴"; // app/api/account/route.ts 와 같은 값

export default function DeleteAccount() {
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: typed.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "탈퇴하지 못했어요");
      // 브라우저에 남은 찜도 함께 지운다
      try {
        Object.keys(localStorage).filter((k) => k.startsWith("gyowon.")).forEach((k) => localStorage.removeItem(k));
      } catch { /* 저장소를 못 쓰면 건너뜀 */ }
      await signOut({ callbackUrl: "/" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "탈퇴하지 못했어요");
      setBusy(false);
    }
  }

  if (!open) {
    return (
      <div className="pt-6 text-center">
        <Button variant="ghost" size="sm" label="회원 탈퇴" onClick={() => setOpen(true)} />
      </div>
    );
  }

  return (
    <Card elevation="low" padding={5} role="region" aria-labelledby="delete-account-title" className="border-[var(--danger-border)]">
      <Heading level={3} accessibilityLevel={2} id="delete-account-title">회원 탈퇴</Heading>
      <Text as="p" display="block" size="sm" color="secondary" className="mt-1.5">
        탈퇴하면 아래 정보가 <strong className="text-[var(--danger)]">바로 지워지고 되돌릴 수 없어요.</strong>
      </Text>
      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-[var(--text-muted)]">
        <li>계정 정보 (이메일·이름·로그인 연결)</li>
        <li>찜한 자료</li>
        <li>작성한 후기·댓글 (가운데 글자를 가린 표시 이름으로 남아 있음)</li>
      </ul>
      <Text as="p" display="block" size="sm" color="secondary" className="mt-3">
        소셜 계정으로 가입했다면 그 서비스의 &lsquo;연결된 앱&rsquo;에서도 연결을 끊을 수 있어요. 자세한 내용은{" "}
        <AxLink href="/privacy" hasUnderline color="inherit">개인정보처리방침</AxLink>을 확인해 주세요.
      </Text>

      <div className="mt-4">
        <TextInput
          id="delete-confirm"
          label={`계속하려면 ‘${CONFIRM_WORD}’를 입력해 주세요`}
          value={typed}
          onChange={setTyped}
          autoComplete="off"
          placeholder={CONFIRM_WORD}
        />
      </div>
      {error && <Banner status="error" title={error} role="alert" className="mt-2" />}

      <div className="mt-4 grid grid-cols-2 gap-2">
        <Button
          label="취소"
          variant="secondary"
          size="lg"
          width="100%"
          onClick={() => { setOpen(false); setTyped(""); setError(null); }}
        />
        <Button
          label={busy ? "처리 중…" : "탈퇴하기"}
          variant="destructive"
          size="lg"
          width="100%"
          onClick={submit}
          isDisabled={busy || typed.trim() !== CONFIRM_WORD}
        />
      </div>
    </Card>
  );
}
