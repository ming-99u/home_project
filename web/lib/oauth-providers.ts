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

/** 키가 둘 다 있어야 그 provider 를 켠다 */
function configured(id: ProviderId): boolean {
  const key = id.toUpperCase();
  return !!process.env[`${key}_CLIENT_ID`] && !!process.env[`${key}_CLIENT_SECRET`];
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
