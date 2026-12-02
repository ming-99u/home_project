/**
 * 운영자 판별 — 관리 화면(/admin/*)과 관리 API 가 함께 쓴다.
 *
 * 판별 근거는 두 곳뿐이다 (lib/admin-email.ts 주석 참고).
 *   1) DB `home_members.is_admin = true`  — 권장. 024 마이그레이션 뒤 Supabase 에서 켠다
 *   2) 서버 환경변수 `ADMIN_EMAILS`  — 부트스트랩. 이미 본인 계정으로 가입한 주소만 넣는다
 *
 * 지키는 것
 *  - **세션만으로는 통과하지 않는다.** 세션이 있어도 home_members 행을 찾지 못하면(탈퇴·정지) 운영자가 아니다.
 *  - 코드에 박아 둔 기본 운영자 계정은 없다. `ADMIN_EMAILS`·`is_admin` 이 모두 비어 있으면 아무도
 *    운영자가 아니다 — 열리지 않는 쪽으로 실패한다(fail closed).
 *  - DB `is_admin` 이 있으면 이메일 인증 여부와 무관하게 그 계정만 통과한다. 그래서 예전처럼
 *    "그럴듯한 이메일을 먼저 선점" 하는 식으로는 운영자가 될 수 없다.
 */
import { auth } from "./auth";
import { pickSessionIdentity, sessionMember, type SessionLike } from "./current-member";
import { isAdminEmail } from "./admin-email";

export { adminEmails, isAdminEmail } from "./admin-email";

/** 화면에 보여 줄 이름 — 이메일이 없으면 회원 id 앞자리 */
function adminLabel(email: string | null, memberId: string): string {
  return email || `member:${memberId.slice(0, 8)}`;
}

/**
 * 세션 → 운영자면 표시용 이름, 아니면 null.
 * 페이지(리다이렉트)와 API(403)가 같은 판정을 쓰도록 여기 하나만 둔다.
 */
export async function adminFromSession(session: SessionLike | null | undefined): Promise<string | null> {
  const { email: sessionEmail } = pickSessionIdentity(session);

  let member;
  try {
    member = await sessionMember(session);
  } catch (err) {
    // DB 가 죽었을 때 운영자를 통과시키지는 않는다. 다만 환경변수 허용 목록은 계속 유효하다
    console.error("[admin] 회원 조회 실패 — 환경변수 허용 목록만 본다:", err);
    return isAdminEmail(sessionEmail) ? (sessionEmail as string) : null;
  }
  if (!member) return null;

  // 1) DB 플래그 — 이메일이 없는 소셜 계정도 운영자가 될 수 있는 유일한 길
  if (member.is_admin === true) return adminLabel(member.email || null, member.id);

  // 2) 환경변수 허용 목록 — 세션 이메일이 아니라 **DB 에 저장된 이메일**로 본다
  if (isAdminEmail(member.email) || isAdminEmail(sessionEmail)) {
    return adminLabel(member.email || sessionEmail, member.id);
  }
  return null;
}

/** 현재 세션이 운영자면 표시용 이름, 아니면 null */
export async function currentAdmin(): Promise<string | null> {
  return adminFromSession(await auth());
}
