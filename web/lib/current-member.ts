/**
 * 세션 → 회원 — 회원 API 가 **한 곳에서만** 신원을 푸는 창구.
 *
 * 왜 필요한가: 예전에는 라우트마다 `session.user.email` 로 회원을 찾았다. 그런데 카카오 로그인은
 * 이메일 제공이 선택 동의라 **이메일 없는 계정**이 정상으로 생긴다(카카오가 이메일을 안 주면
 * home_members.email 이 NULL). 그 계정으로는 로그인이 되어도 프로필·알림·찜 API 가 전부
 * 401("Unauthorized")이 났다. 세션에는 로그인 때 심어 둔 `user.memberId`(home_members.id)가 있으므로
 * 그것을 먼저 쓰고, 옛 세션처럼 memberId 가 없을 때만 이메일로 찾는다.
 *
 * 규칙
 *  - memberId 우선, 이메일은 폴백. (규칙 자체는 lib/session-identity.ts 의 순수 함수)
 *  - home_members.active === false(정지·탈퇴)면 로그인 상태여도 회원 없음으로 본다.
 *  - DB 오류는 숨기지 않고 던진다 — 호출부가 401(비로그인)과 500(장애)을 구분해야 한다.
 */
import { auth } from "./auth";
import { findMemberByEmail, findMemberById, type MemberRow } from "./db-member";
import { pickSessionIdentity, type SessionLike } from "./session-identity";

export { pickSessionIdentity } from "./session-identity";
export type { SessionIdentity, SessionLike } from "./session-identity";

/** 세션에 해당하는 회원 행(평문 복호화済) — 없거나 비활성이면 null */
export async function sessionMember(session: SessionLike | null | undefined): Promise<MemberRow | null> {
  const { memberId, email } = pickSessionIdentity(session);
  if (!memberId && !email) return null;

  let member: MemberRow | null = null;
  if (memberId) {
    // id 로 직접 찾는다 — 이메일이 없는 소셜 계정도 여기서 걸린다
    member = await findMemberById(memberId);
  }
  if (!member && email) {
    // memberId 가 없는 옛 세션(배포 전 발급) 폴백
    member = await findMemberByEmail(email);
  }
  if (!member || member.active === false) return null;
  return member;
}

/** 지금 요청의 회원 */
export async function currentMember(): Promise<MemberRow | null> {
  return sessionMember(await auth());
}

/** 지금 요청의 home_members.id — 회원 API 가 실제로 쓰는 값 */
export async function currentMemberId(): Promise<string | null> {
  const member = await currentMember();
  return member?.id ?? null;
}
