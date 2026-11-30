"use client";

import { useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { track } from "@/lib/track";

/**
 * 공유 — 지원금 정보는 가족·지인에게 전달되는 일이 많다 (무료 유입 경로).
 *  - 휴대폰: navigator.share 로 카카오톡·문자 등 기기 공유판 (SDK 없이 카카오톡 공유가 된다)
 *  - 데스크탑·미지원: 링크 복사
 *  - 카카오 SDK 는 NEXT_PUBLIC_KAKAO_JS_KEY 가 있을 때만 버튼을 만든다 (없으면 눌러도 안 되는 버튼을 두지 않는다)
 */
export default function ShareButtons({ title, text, url, slug }: { title: string; text?: string; url: string; slug: string }) {
  const [copied, setCopied] = useState(false);
  const kakaoKey = process.env.NEXT_PUBLIC_KAKAO_JS_KEY;

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = url; document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); } catch { /* 복사 불가 환경 */ }
      ta.remove();
    }
    setCopied(true);
    track("share_click", { slug, method: "copy" });
    setTimeout(() => setCopied(false), 1800);
  }

  async function share() {
    if (typeof navigator !== "undefined" && "share" in navigator) {
      try {
        await navigator.share({ title, text, url });
        track("share_click", { slug, method: "native" });
        return;
      } catch { /* 사용자가 닫음 */ return; }
    }
    void copy();
  }

  function kakao() {
    const w = window as unknown as { Kakao?: { isInitialized(): boolean; init(k: string): void; Share: { sendDefault(o: unknown): void } } };
    if (!w.Kakao) { void share(); return; }
    if (!w.Kakao.isInitialized()) w.Kakao.init(kakaoKey!);
    w.Kakao.Share.sendDefault({
      objectType: "text",
      text: `${title}\n${text ?? ""}`.trim().slice(0, 200),
      link: { mobileWebUrl: url, webUrl: url },
    });
    track("share_click", { slug, method: "kakao" });
  }

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="공유">
      {kakaoKey && (
        <>
          <script async src="https://t1.kakaocdn.net/kakao_js_sdk/2.7.4/kakao.min.js" crossOrigin="anonymous" />
          {/* 카카오 브랜드 색 규정 — 노랑 바탕·검정 글자는 그대로 둔다 */}
          <Button label="카카오톡 공유" size="lg" onClick={kakao} style={{ background: "#FEE500", borderColor: "#FEE500", color: "#191600" }} />
        </>
      )}
      <Button
        label="공유하기"
        size="lg"
        onClick={share}
        icon={<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>}
      />
      <Button label={copied ? "복사했어요 ✓" : "링크 복사"} size="lg" onClick={copy} aria-live="polite" />
    </div>
  );
}
