/**
 * 새 비밀번호 저장.
 *
 * 토큰 서명에 회원의 **현재** password_hash 가 들어 있으므로, 비밀번호를 한 번 바꾸면
 * 같은 링크를 다시 눌러도 서명이 맞지 않는다 (1회용). lib/password-reset.ts 참고.
 */
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { findMemberById, setMemberPassword } from "@/lib/db-member";
import { parseResetToken, verifyResetToken, passwordProblem } from "@/lib/password-reset";

/** 토큰이 틀렸을 때의 답 — 왜 틀렸는지(만료인지 위조인지)는 알려주지 않는다 */
const INVALID = "링크가 만료되었거나 이미 사용되었어요. 다시 요청해 주세요.";

export async function POST(req: NextRequest) {
  let token: unknown;
  let password: unknown;
  try {
    ({ token, password } = await req.json());
  } catch {
    return NextResponse.json({ error: "요청을 읽지 못했어요" }, { status: 400 });
  }

  // 비밀번호 형식을 먼저 본다 — 토큰이 멀쩡한데 비밀번호만 짧은 사람에게 링크를 다시 받게 하지 않는다
  const problem = passwordProblem(password);
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  const parsed = parseResetToken(token);
  if (!parsed) return NextResponse.json({ error: INVALID }, { status: 400 });

  try {
    const member = await findMemberById(parsed.memberId);
    if (!member || member.active === false) {
      return NextResponse.json({ error: INVALID }, { status: 400 });
    }
    // 서명 확인 — 반드시 조회한 회원의 지금 해시로 한다
    if (!verifyResetToken(token, member.password_hash)) {
      return NextResponse.json({ error: INVALID }, { status: 400 });
    }

    const hash = await bcrypt.hash(password as string, 12);
    await setMemberPassword(member.id, hash);

    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[api/auth/reset]", err);
    return NextResponse.json({ error: "비밀번호를 바꾸지 못했어요. 잠시 후 다시 시도해 주세요." }, { status: 500 });
  }
}
