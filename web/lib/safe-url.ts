/**
 * 로그인·가입 뒤 돌아갈 주소 검증 — 이 사이트 안의 상대경로만 허용 (외부로 튕기는 오픈 리다이렉트 방지).
 * "/x" 는 통과, "//evil.com"·"/\evil.com"·"https://…" 는 fallback.
 */
export function safeRedirect(raw: string | null | undefined, fallback = "/"): string {
  if (!raw) return fallback;
  return /^\/(?![/\\])/.test(raw) ? raw : fallback;
}
