"use client";
import NextLink from "next/link";
import { Theme } from "@astryxdesign/core/theme";
import { LinkProvider } from "@astryxdesign/core/Link";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import koKR from "@astryxdesign/core/locales/ko-KR.generated.js";
import { themes, defaultThemeSlug } from "@/astryx-themes";

/** Astryx 테마 + 한국어 문구·날짜 + 링크를 next/link 로 — 사이트는 라이트 전용이라 시스템 다크를 따라가지 않게 고정 */
export default function AstryxProviders({ children }: { children: React.ReactNode }) {
  return (
    <Theme theme={themes[defaultThemeSlug]} mode="light">
      <InternationalizationProvider locale="ko-KR" messages={{ "ko-KR": koKR }}>
        <LinkProvider component={NextLink}>{children}</LinkProvider>
      </InternationalizationProvider>
    </Theme>
  );
}
