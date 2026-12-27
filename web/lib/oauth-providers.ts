/**
 * 소셜 로그인 provider 정의
 *
 * 서버(auth.ts)와 클라이언트(로그인·가입 화면)가 같은 목록을 봐야 하므로
 * "무엇이 켜져 있는지"를 여기 한곳에서 정한다.
 *
 * 키가 설정되지 않은 provider 는 버튼도 뜨지 않는다 —
 * 눌러봐야 에러만 나는 버튼을 보여주지 않기 위함.
 */
export type ProviderId = "kakao" | "naver" | "google";

export interface ProviderMeta {
  id: ProviderId;
  label: string;
  /** 산문에 쓰는 짧은 이름 — 약관·개인정보처리방침이 쓴다 */
  short: string;
  /** 브랜드 가이드상 지정된 배경·글자색 */
  bg: string;
  fg: string;
  border?: string;
}

export const PROVIDER_META: Record<ProviderId, ProviderMeta> = {
  // 국내 사용자 기준 전환율이 가장 높아 맨 위에 둔다
  kakao: { id: "kakao", label: "카카오로 3초 만에 시작", short: "카카오", bg: "#FEE500", fg: "#191600" },
  naver: { id: "naver", label: "네이버로 시작하기", short: "네이버", bg: "#03C75A", fg: "#FFFFFF" },
  google: {
    id: "google",
    label: "Google로 시작하기",
    short: "구글",
    bg: "#FFFFFF",
    fg: "#1F1F1F",
    border: "var(--border-strong)",
  },
};

/** 화면에 노출할 순서 */
export const PROVIDER_ORDER: ProviderId[] = ["kakao", "naver", "google"];

/**
 * provider 의 클라이언트 키 쌍. 둘 다 있어야 켠 것으로 본다(하나만 있으면 null).
 *
 * 구글은 네 모아 사이트 공통 이름인 `GOOGLE_OAUTH_CLIENT_ID/SECRET` 을 먼저 보고,
 * 기존 이름 `GOOGLE_CLIENT_ID/SECRET` 도 그대로 받는다(하위 호환).
 * 서버 전용 — 클라이언트 컴포넌트에서 부르면 안 된다(비공개 키를 읽는다).
 */
export function providerCredentials(
  id: ProviderId
): { clientId: string; clientSecret: string } | null {
  // 구글 공통 이름 쌍이 완성돼 있으면 그걸 쓰고, 아니면 기존 이름 쌍으로 떨어진다.
  // 이름이 다른 아이디·시크릿을 섞으면 짝이 안 맞는 키가 조용히 켜지므로 쌍 단위로만 고른다.
  if (
    id === "google" &&
    process.env.GOOGLE_OAUTH_CLIENT_ID &&
    process.env.GOOGLE_OAUTH_CLIENT_SECRET
  ) {
    return {
      clientId: process.env.GOOGLE_OAUTH_CLIENT_ID,
      clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
    };
  }
  const key = id.toUpperCase();
  const clientId = process.env[`${key}_CLIENT_ID`];
  const clientSecret = process.env[`${key}_CLIENT_SECRET`];
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

/** 키가 둘 다 있어야 그 provider 를 켠다 */
function configured(id: ProviderId): boolean {
  return providerCredentials(id) !== null;
}

/**
 * NextAuth 세션 서명 키. v5 기본 이름 `AUTH_SECRET` 을 먼저 보고,
 * 구 이름 `NEXTAUTH_SECRET` 도 받는다. 둘 다 없으면 undefined —
 * NextAuth 가 운영 환경에서 에러를 내며 닫힌 쪽으로 실패한다.
 */
export function authSecret(): string | undefined {
  return process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || undefined;
}

/**
 * 지금 실제로 쓸 수 있는 소셜 로그인.
 *
 * 로그인·가입 화면의 버튼만이 아니라 **약관·개인정보처리방침의 문구도 이 결과를 따른다** —
 * 키 없이 "카카오·네이버·구글로 가입" 이라고 적어 두면 공개된 법적 문서가 사실과 달라진다.
 * 서버 전용(process.env 의 비공개 키를 본다): 서버 컴포넌트·라우트에서만 부른다.
 */
export function enabledProviders(): ProviderId[] {
  return PROVIDER_ORDER.filter(configured);
}

/** "카카오·네이버·구글" — 켜진 것만. 없으면 빈 문자열 */
export function enabledProviderNames(): string {
  return enabledProviders().map((id) => PROVIDER_META[id].short).join("·");
}
