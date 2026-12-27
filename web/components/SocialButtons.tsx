"use client";

import { signIn } from "next-auth/react";
import { PROVIDER_META, PROVIDER_ORDER, type ProviderId } from "@/lib/oauth-providers";

/** 브랜드 심볼 — 각 사의 가이드에 맞춘 최소 형태 */
function ProviderMark({ id }: { id: ProviderId }) {
  if (id === "kakao") {
    return (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M12 3C6.9 3 2.8 6.3 2.8 10.3c0 2.6 1.7 4.9 4.3 6.2l-1 3.7c-.1.3.2.6.5.4l4.4-2.9c.3 0 .7.1 1 .1 5.1 0 9.2-3.3 9.2-7.4S17.1 3 12 3z" />
      </svg>
    );
  }
  if (id === "naver") {
    return (
      <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
        <path d="M13.2 10.7 6.5 1H1v18h5.8V9.3L13.5 19H19V1h-5.8v9.7z" />
      </svg>
    );
  }
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
      <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
      <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" />
      <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" />
    </svg>
  );
}

export default function SocialButtons({
  enabled,
  callbackUrl,
}: {
  enabled: ProviderId[];
  callbackUrl: string;
}) {
  const list = PROVIDER_ORDER.filter((id) => enabled.includes(id));
  // 구글은 네 모아 사이트 공통으로 여는 중이라, 키가 아직 없으면 '준비 중'으로 알린다.
  // 카카오·네이버는 예전처럼 켜진 것만 보여준다.
  const googlePending = !enabled.includes("google");

  return (
    <div className="space-y-2">
      {list.map((id) => {
        const m = PROVIDER_META[id];
        return (
          <button
            key={id}
            type="button"
            onClick={() => signIn(id, { callbackUrl })}
            className="flex h-11 w-full items-center justify-center gap-2.5 rounded-[var(--r-md)] text-[14.5px] font-semibold transition-opacity hover:opacity-90"
            style={{
              background: m.bg,
              color: m.fg,
              border: m.border ? `1px solid ${m.border}` : "none",
            }}
          >
            <ProviderMark id={id} />
            {m.label}
          </button>
        );
      })}
      {googlePending && (
        <button
          type="button"
          disabled
          aria-disabled="true"
          className="flex h-11 w-full cursor-not-allowed items-center justify-center gap-2.5 rounded-[var(--r-md)] text-[14.5px] font-semibold opacity-50"
          style={{
            background: PROVIDER_META.google.bg,
            color: PROVIDER_META.google.fg,
            border: `1px solid ${PROVIDER_META.google.border}`,
          }}
        >
          <ProviderMark id="google" />
          Google 로그인 준비 중
        </button>
      )}
    </div>
  );
}
