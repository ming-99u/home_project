/**
 * 비밀번호 재설정 토큰 — 테이블 없이 서명으로만 만든다.
 *
 * 토큰 = `<memberId>.<만료시각(ms)>.<서명>` 이고, 서명 재료에 **그 회원의 현재 password_hash**
 * 가 들어간다. 비밀번호를 바꾸면 bcrypt 해시가 (같은 비밀번호여도 솔트 때문에) 달라지므로
 * 이전에 보낸 링크는 전부 그 자리에서 죽는다 — 1회용 처리를 공짜로 얻는다.
 * Django 의 기본 비밀번호 재설정과 같은 방식이다.
 *
 * ponytail: 토큰 테이블 대신 서명. 만료 전 '즉시 취소'(관리자가 특정 링크만 끄기)가 필요해지면
 * 그때 password_reset_tokens 테이블을 만든다. 지금은 30분 만료 + 비밀번호 변경 시 자동 무효로 충분하다.
 */
import { createHmac, timingSafeEqual } from "node:crypto";

/** 링크 유효 시간 — 메일함을 열어 보기엔 넉넉하고, 흘러도 오래 살아 있지 않을 만큼 */
export const RESET_TTL_MS = 30 * 60 * 1000;

/** 비밀번호 최소 길이 — 가입(api/auth/signup)과 같은 기준을 쓴다 */
export const MIN_PASSWORD_LENGTH = 8;

function secret(): string {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error("AUTH_SECRET 환경변수가 없습니다 — 재설정 토큰에 서명할 수 없습니다");
  return s;
}

/**
 * 서명 — password_hash 가 재료에 들어가는 게 핵심이다.
 * 소셜 전용 계정(password_hash 가 NULL)은 빈 문자열로 서명한다. 비밀번호를 처음 만드는 셈이고,
 * 한 번 만들고 나면 해시가 생기므로 그 링크도 똑같이 죽는다.
 */
function sign(memberId: string, expiresAt: number, passwordHash: string | null): string {
  return createHmac("sha256", secret())
    .update(`${memberId}\n${expiresAt}\n${passwordHash ?? ""}`)
    .digest("base64url");
}

/** 메일로 보낼 토큰을 만든다 */
export function createResetToken(
  memberId: string,
  passwordHash: string | null,
  now: number = Date.now()
): string {
  const expiresAt = now + RESET_TTL_MS;
  return `${memberId}.${expiresAt}.${sign(memberId, expiresAt, passwordHash)}`;
}

/**
 * 토큰에서 회원 id 를 꺼낸다 — 서명을 보기 전 단계라 **신뢰할 수 없는 값**이다.
 * 이걸로 회원을 조회한 다음 반드시 verifyResetToken 으로 서명을 확인해야 한다.
 */
export function parseResetToken(token: unknown): { memberId: string; expiresAt: number } | null {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [memberId, rawExpiry] = parts;
  if (!memberId) return null;
  const expiresAt = Number(rawExpiry);
  if (!Number.isSafeInteger(expiresAt)) return null;
  return { memberId, expiresAt };
}

/** 서명과 만료를 확인한다. 조회한 회원의 지금 password_hash 를 넘겨야 한다. */
export function verifyResetToken(
  token: unknown,
  passwordHash: string | null,
  now: number = Date.now()
): boolean {
  const parsed = parseResetToken(token);
  if (!parsed) return false;
  if (parsed.expiresAt <= now) return false;

  const expected = sign(parsed.memberId, parsed.expiresAt, passwordHash);
  const given = (token as string).split(".")[2];
  // 길이가 다르면 timingSafeEqual 이 던진다 — 먼저 거른다
  if (given.length !== expected.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/** 가입과 같은 비밀번호 규칙. 맞으면 null, 아니면 사용자에게 보여 줄 문구 */
export function passwordProblem(password: unknown): string | null {
  if (typeof password !== "string" || password.length === 0) return "새 비밀번호를 입력해 주세요";
  if (password.length < MIN_PASSWORD_LENGTH) return `비밀번호는 ${MIN_PASSWORD_LENGTH}자 이상이어야 합니다`;
  return null;
}
