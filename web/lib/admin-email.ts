/**
 * 운영자 이메일 판별 — 순수 함수만 (auth.ts 와 admin.ts 가 함께 쓰므로 순환 참조를 피해 따로 둔다).
 *
 * 운영자 판별에 쓰는 곳은 **두 곳뿐**이다.
 *   1) 서버 환경변수 `ADMIN_EMAILS` (쉼표 구분) — 부트스트랩용
 *   2) DB `home_members.is_admin` (024 마이그레이션) — 권장 경로. lib/admin.ts 가 본다
 *
 * 예전에는 `DEFAULT_ADMIN_EMAIL = "admin@gmail.com"` 을 코드에 박아 두었다. 그 계정이 DB 에 없으면
 * 누구든 그 주소로 먼저 가입해 운영자가 될 수 있었다(권한 탈취). 기본값은 두지 않는다 —
 * `ADMIN_EMAILS` 가 비어 있으면 이 경로로는 아무도 운영자가 아니다(닫힌 쪽으로 실패).
 *
 * `NEXT_PUBLIC_CONTACT_EMAIL` 폴백도 없앴다. `NEXT_PUBLIC_*` 은 브라우저 번들에 그대로 들어가는
 * 공개 값이라, 그걸 운영자 계정으로 삼으면 운영자 이메일을 사이트 전체에 알려 주는 셈이 된다.
 */

/**
 * 운영자 이메일 집합 — `ADMIN_EMAILS` 만 읽는다. 소문자·공백 제거.
 * ⚠️ `ADMIN_EMAILS` 에는 **이미 본인 계정으로 가입해 둔 주소**만 넣어야 한다.
 *    아직 가입되지 않은 주소를 넣어 두면, 그 주소로 먼저 가입한 사람이 운영자가 된다.
 */
export function adminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS || "";
  return new Set(
    raw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function isAdminEmail(email: string | null | undefined): boolean {
  return !!email && adminEmails().has(email.toLowerCase());
}
