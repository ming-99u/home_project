"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import { safeRedirect } from "@/lib/safe-url";
import AuthShell from "@/components/AuthShell";
import { VStack } from "@astryxdesign/core/VStack";
import { Text } from "@astryxdesign/core/Text";
import { Link as AxLink } from "@astryxdesign/core/Link";
import { TextInput } from "@astryxdesign/core/TextInput";
import { InputGroup } from "@astryxdesign/core/InputGroup";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { HStack } from "@astryxdesign/core/HStack";
import { Card } from "@astryxdesign/core/Card";
import { Divider } from "@astryxdesign/core/Divider";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import SocialButtons from "@/components/SocialButtons";
import type { ProviderId } from "@/lib/oauth-providers";

export default function SignupForm({ enabled }: { enabled: ProviderId[] }) {
  const router = useRouter();
  // 가입 전에 있던 화면 (예: AI 상담에서 가입하러 옴) — 환영 창 "나중에 하기"가 여기로 돌려보낸다
  const next = safeRedirect(useSearchParams().get("callbackUrl"));
  const [form, setForm] = useState({ email: "", name: "", password: "", passwordConfirm: "" });
  /**
   * 개인정보를 받는 시점의 동의. 화면에서 항목을 나눠 받고 서버(api/auth/signup)도 같은 조건으로 검사한다.
   *  - age14   : 만 14세 이상 확인 (「개인정보 보호법」 제22조의2 — 만 14세 미만은 법정대리인 동의 필요, 이 서비스는 가입 불가)
   *  - terms   : 이용약관
   *  - privacy : 개인정보 수집·이용
   *  - overseas: 개인정보 국외 이전 (제28조의8 — 수집과 따로 받아야 한다)
   *  - marketing: (화면에서 받지 않음 — 알림 기능을 두지 않아 false 로 보낸다)
   */
  const [agree, setAgree] = useState({ age14: false, terms: false, privacy: false, overseas: false, marketing: false });
  const allRequired = agree.age14 && agree.terms && agree.privacy && agree.overseas;
  const toggleAll = (on: boolean) =>
    setAgree({ age14: on, terms: on, privacy: on, overseas: on, marketing: false });
  const [error, setError]     = useState("");
  const [loading, setLoading] = useState(false);
  /**
   * 이메일 중복확인 결과. 이메일 칸의 상태 테두리(초록/빨강)와 그 아래 안내 문구로 보여 준다.
   * 입력값이 바뀌면 지운다 — 예전 값에 대한 '사용 가능'이 새 주소에 붙어 있으면 안 된다.
   */
  const [emailCheck, setEmailCheck] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [checkingEmail, setCheckingEmail] = useState(false);

  const set = (name: keyof typeof form) => (v: string) => {
    if (name === "email") setEmailCheck(null);
    setForm((prev) => ({ ...prev, [name]: v.slice(0, name === "email" || name === "name" ? 50 : undefined) }));
  };

  /** 가입 전에 서버에 물어 중복 여부만 받는다 — 응답은 { available, error? } 뿐이다 */
  const checkEmail = async () => {
    const email = form.email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setEmailCheck({ type: "error", message: "이메일 형식을 확인해 주세요" });
      return;
    }
    setCheckingEmail(true);
    setEmailCheck(null);
    try {
      const res = await fetch(`/api/auth/check-email?email=${encodeURIComponent(email)}`, { cache: "no-store" });
      const data: { available?: boolean; error?: string } = await res.json();
      if (data.available === true) {
        setEmailCheck({ type: "success", message: "사용할 수 있는 이메일이에요" });
      } else {
        setEmailCheck({ type: "error", message: data.error || "이미 가입된 이메일이에요" });
      }
    } catch {
      setEmailCheck({ type: "error", message: "중복확인에 실패했어요. 잠시 뒤 다시 시도해 주세요" });
    } finally {
      setCheckingEmail(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (form.password !== form.passwordConfirm) { setError("비밀번호가 일치하지 않습니다"); return; }
    if (form.password.length < 8) { setError("비밀번호는 8자 이상이어야 합니다"); return; }
    if (!allRequired) { setError("필수 동의 항목을 모두 확인해 주세요"); return; }

    setLoading(true);
    const res = await fetch("/api/auth/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: form.email, name: form.name || undefined, password: form.password,
        agreeTerms: agree.terms, agreePrivacy: agree.privacy,
        agreeOverseas: agree.overseas, agreeAge14: agree.age14,
        agreeMarketing: false,
      }),
    });

    if (!res.ok) {
      const data = await res.json();
      setError(data.error || "회원가입에 실패했습니다");
      setLoading(false);
      return;
    }

    await signIn("credentials", { email: form.email, password: form.password, redirect: false });
    router.push(`/mypage?welcome=true${next !== "/" ? `&next=${encodeURIComponent(next)}` : ""}`);
  };

  return (
    <AuthShell title="무료로 가입하고 찜한 자료를 모아 두세요">
      <SocialButtons enabled={enabled} callbackUrl={next === "/" ? "/mypage" : next} />
      {enabled.length > 0 && (
        <Text size="sm" color="secondary">
          소셜 계정으로 시작하면 <AxLink href="/terms" hasUnderline color="inherit">이용약관</AxLink>·{" "}
          <AxLink href="/privacy" hasUnderline color="inherit">개인정보 수집·이용</AxLink>·{" "}
          <AxLink href="/privacy#overseas" hasUnderline color="inherit">개인정보 국외 이전</AxLink>에 동의하고,
          만 14세 이상임을 확인한 것으로 봐요.
        </Text>
      )}
      {enabled.length > 0 && <Divider label="또는 이메일로 가입" />}

      <form onSubmit={handleSubmit}>
        <VStack gap={3}>
          {/* 이메일 칸과 '중복확인' 버튼을 한 줄로 묶고, 결과는 칸 아래 상태 문구로 (성공=초록, 중복=빨강) */}
          <InputGroup label="이메일" status={emailCheck ?? undefined}>
            <TextInput label="이메일" isLabelHidden type="email" autoComplete="email" value={form.email} onChange={set("email")} placeholder="your@email.com" />
            <Button
              type="button"
              variant="secondary"
              label={checkingEmail ? "확인 중" : "중복확인"}
              isLoading={checkingEmail}
              isDisabled={!form.email.trim()}
              onClick={checkEmail}
            />
          </InputGroup>
          <TextInput label="이름" autoComplete="name" value={form.name} onChange={set("name")} placeholder="게시판에서 부를 이름 (선택)" />
          <TextInput label="비밀번호 (8자 이상)" type="password" autoComplete="new-password" value={form.password} onChange={set("password")} placeholder="••••••••" />
          <TextInput label="비밀번호 확인" type="password" autoComplete="new-password" value={form.passwordConfirm} onChange={set("passwordConfirm")} placeholder="••••••••" />

          <Card variant="muted" padding={3}>
            <VStack gap={2} as="fieldset">
              <legend className="sr-only">약관·개인정보 동의</legend>
              <CheckboxInput label="모두 동의해요" value={agree.age14 && agree.terms && agree.privacy && agree.overseas} onChange={toggleAll} />
              <Divider />
              <HStack gap={2} align="start" justify="between">
                <CheckboxInput label="[필수] 만 14세 이상이에요" value={agree.age14} onChange={(v) => setAgree((a) => ({ ...a, age14: v }))} />
              </HStack>
              <HStack gap={2} align="start" justify="between">
                <CheckboxInput label="[필수] 이용약관에 동의해요" value={agree.terms} onChange={(v) => setAgree((a) => ({ ...a, terms: v }))} />
                <span className="shrink-0 whitespace-nowrap"><AxLink href="/terms" target="_blank" size="sm" hasUnderline color="secondary">보기</AxLink></span>
              </HStack>
              <HStack gap={2} align="start" justify="between">
                <CheckboxInput label="[필수] 개인정보 수집·이용에 동의해요" value={agree.privacy} onChange={(v) => setAgree((a) => ({ ...a, privacy: v }))} />
                <span className="shrink-0 whitespace-nowrap"><AxLink href="/privacy" target="_blank" size="sm" hasUnderline color="secondary">보기</AxLink></span>
              </HStack>
              <HStack gap={2} align="start" justify="between">
                <CheckboxInput label="[필수] 개인정보 국외 이전에 동의해요" description="데이터 보관은 Supabase 호주(ap-southeast-2) 리전, 메일 발송은 미국 Resend로 처리돼요." value={agree.overseas} onChange={(v) => setAgree((a) => ({ ...a, overseas: v }))} />
                <span className="shrink-0 whitespace-nowrap"><AxLink href="/privacy#overseas" target="_blank" size="sm" hasUnderline color="secondary">보기</AxLink></span>
              </HStack>
            </VStack>
          </Card>

          {error && <Banner status="error" title={error} />}
          <Button type="submit" variant="primary" size="lg" width="100%" label={loading ? "가입 중..." : "무료 회원가입"} isDisabled={loading || !allRequired} />
        </VStack>
      </form>

      <Text size="sm" color="secondary" justify="center" display="block">
        이미 계정이 있으신가요?{" "}
        <AxLink href={`/auth/login${next === "/" ? "" : `?callbackUrl=${encodeURIComponent(next)}`}`} weight="medium">로그인</AxLink>
      </Text>
    </AuthShell>
  );
}
