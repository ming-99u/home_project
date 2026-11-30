/**
 * 회원 탈퇴 API (로그인 필요)
 *   DELETE { confirm: "탈퇴" } → 회원·찜·게시글 삭제
 * 지운 뒤 화면에서 signOut() 으로 로그인 쿠키를 지운다.
 */
import { NextRequest, NextResponse } from "next/server";
import { currentMember } from "@/lib/current-member";
import { deleteMember } from "@/lib/db-member";

export const dynamic = "force-dynamic";

// 실수로 누르지 않게 확인 단어를 받는다 (화면 components/DeleteAccount.tsx 와 같은 값)
const CONFIRM_WORD = "탈퇴";

export async function DELETE(req: NextRequest) {
  const body = await req.json().catch(() => null);
  if (body?.confirm !== CONFIRM_WORD) {
    return NextResponse.json({ error: `확인 칸에 '${CONFIRM_WORD}'를 입력해 주세요` }, { status: 400 });
  }

  try {
    // 세션의 memberId → 이메일 순으로 회원을 찾는다 (이메일 없는 소셜 계정 포함)
    const member = await currentMember();
    if (!member) return NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });

    await deleteMember(member.id);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[api/account DELETE]", err);
    return NextResponse.json({ error: "탈퇴 처리 중 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요." }, { status: 500 });
  }
}
