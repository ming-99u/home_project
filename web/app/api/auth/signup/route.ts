import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcryptjs";
import { findMemberByEmail, createMember } from "@/lib/db-member";

export async function POST(req: NextRequest) {
  const { email, name, password, agreeTerms, agreePrivacy, agreeOverseas, agreeAge14, agreeMarketing } =
    await req.json();

  if (!email || !password) {
    return NextResponse.json({ error: "이메일과 비밀번호는 필수입니다" }, { status: 400 });
  }
  // 개인정보를 받는 시점의 동의 — 화면 체크박스를 우회해 바로 호출해도 서버가 막는다.
  // 국외 이전 동의(제28조의8)와 만 14세 이상 확인은 수집 동의와 **따로** 받는다.
  if (agreeTerms !== true || agreePrivacy !== true) {
    return NextResponse.json({ error: "이용약관과 개인정보 수집·이용에 동의해야 가입할 수 있어요" }, { status: 400 });
  }
  if (agreeOverseas !== true) {
    return NextResponse.json({ error: "개인정보 국외 이전에 동의해야 가입할 수 있어요" }, { status: 400 });
  }
  if (agreeAge14 !== true) {
    return NextResponse.json({ error: "만 14세 이상만 가입할 수 있어요" }, { status: 400 });
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    return NextResponse.json({ error: "올바른 이메일 형식이 아닙니다" }, { status: 400 });
  }

  if (password.length < 8) {
    return NextResponse.json(
      { error: "비밀번호는 8자 이상이어야 합니다" },
      { status: 400 }
    );
  }

  try {
    const existing = await findMemberByEmail(email);
    if (existing) {
      return NextResponse.json({ error: "이미 가입된 이메일입니다" }, { status: 409 });
    }

    const hash = await bcrypt.hash(password, 12);

    const now = new Date().toISOString();
    // 전화번호는 받지 않는다 — 문자 알림이 없어 수집 목적이 없고, 방침·DB 와 어긋나 있었다
    await createMember({
      email,
      name: typeof name === "string" ? name.trim().slice(0, 50) : "",
      passwordHash: hash,
      socialProvider: "email",
      agreedAt: now,
      marketingAgreedAt: agreeMarketing === true ? now : null,
      overseasAgreedAt: now,
      ageConfirmedAt: now,
    });

    return NextResponse.json({ ok: true }, { status: 201 });
  } catch (err) {
    console.error("[api/auth/signup]", err);
    return NextResponse.json({ error: "회원가입에 실패했습니다" }, { status: 500 });
  }
}
