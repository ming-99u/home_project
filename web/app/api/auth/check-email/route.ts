import { NextRequest, NextResponse } from "next/server";
import { findMemberByEmail } from "@/lib/db-member";

/**
 * 회원가입 이메일 중복확인 — 가입 폼의 '중복확인' 버튼이 부른다.
 *
 * - GET ?email=… 와 POST { email } 둘 다 받는다.
 * - 응답은 쓸 수 있는지 하나만: `{ available: boolean, error?: string }`.
 *   이름·가입일 같은 회원 정보는 돌려주지 않는다(가입 여부만 확인하는 용도).
 * - 가입 여부는 그때그때 달라지므로 캐시하지 않는다. 캐시되면 가입 직후에도 '가능'으로 보인다.
 * - 실제 가입(api/auth/signup)은 이 확인을 거치지 않아도 409 로 중복을 다시 막는다.
 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function answer(body: { available: boolean; error?: string }, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function checkEmail(raw: unknown) {
  const email = typeof raw === "string" ? raw.trim() : "";
  if (!email) return answer({ available: false, error: "이메일을 입력해 주세요" }, 400);
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    return answer({ available: false, error: "올바른 이메일 형식이 아닙니다" }, 400);
  }

  try {
    const existing = await findMemberByEmail(email);
    return answer({ available: !existing });
  } catch (err) {
    console.error("[api/auth/check-email]", err);
    return answer({ available: false, error: "중복확인에 실패했어요. 잠시 뒤 다시 시도해 주세요" }, 500);
  }
}

export async function GET(req: NextRequest) {
  return checkEmail(req.nextUrl.searchParams.get("email"));
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  return checkEmail(body?.email);
}
