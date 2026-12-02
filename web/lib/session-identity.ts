/**
 * 세션 신원 해석 — 순수 함수만 따로 둔다.
 *
 * lib/current-member.ts 는 DB·NextAuth 를 끌어오지만, "세션에서 무엇을 신원으로 볼지" 는
 * 그와 무관한 규칙이라 이 파일로 분리했다. 테스트(tests/admin-access.test.cjs)가 이 파일만 본다.
 */

export interface SessionLike {
  user?: {
    memberId?: string | null;
    email?: string | null;
  } | null;
}

export interface SessionIdentity {
  memberId: string | null;
  email: string | null;
}

/**
 * 세션에서 쓸 만한 신원만 골라 낸다.
 *  - memberId(home_members.id)가 있으면 그것을 쓴다 — 이메일이 없는 소셜 계정도 회원을 찾을 수 있다
 *  - 없으면 이메일 (memberId 를 심기 전에 발급된 옛 세션)
 *  - 빈 문자열·공백은 없는 것으로 본다
 */
export function pickSessionIdentity(session: SessionLike | null | undefined): SessionIdentity {
  const user = session?.user;
  const memberId = typeof user?.memberId === "string" && user.memberId.trim() ? user.memberId : null;
  const email = typeof user?.email === "string" && user.email.trim() ? user.email : null;
  return { memberId, email };
}
