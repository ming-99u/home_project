/**
 * 비밀번호 재설정 메일 보내기.
 *
 * 가입 여부를 **절대 알려주지 않는다** — 없는 이메일이든 있는 이메일이든 똑같이 ok 를 돌려준다.
 * 여기서 "가입 안 된 이메일" 이라고 답하면 회원 명단을 캐내는 창구가 된다.
 */
import { NextRequest, NextResponse } from "next/server";
import { findMemberByEmail } from "@/lib/db-member";
import { createResetToken } from "@/lib/password-reset";
import { sendEmail, isEmailConfigured } from "@/lib/notify";
import { SITE_URL } from "@/lib/site";

/**
 * 같은 주소로 메일을 퍼붓지 못하게 하는 최소한의 빗장.
 * ponytail: 프로세스 메모리라 인스턴스가 여러 개면 그만큼 뚫린다. 한 인스턴스가 연속 요청을 받는
 * 흔한 경우(폭탄 돌리기)는 막힌다. 더 조여야 하면 chat 처럼 DB 카운터(RPC)로 옮긴다.
 */
const WINDOW_MS = 60 * 60 * 1000;
const MAX_PER_WINDOW = 3;
const recent = new Map<string, number[]>();

function tooMany(email: string, now: number): boolean {
  const hits = (recent.get(email) ?? []).filter((t) => now - t < WINDOW_MS);
  if (hits.length >= MAX_PER_WINDOW) {
    recent.set(email, hits);
    return true;
  }
  hits.push(now);
  recent.set(email, hits);
  if (recent.size > 5000) recent.clear(); // 메모리가 무한정 늘지 않게
  return false;
}

function resetEmailHtml(link: string): string {
  return `
<div style="font-family:-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo',sans-serif;max-width:560px;margin:0 auto;padding:32px 24px;background:#FBFAF8">
  <p style="font-size:11px;font-weight:700;letter-spacing:.08em;color:#9C958B;margin:0 0 10px">공공임대모아</p>
  <h1 style="font-size:22px;font-weight:800;letter-spacing:-.03em;color:#191714;margin:0 0 8px">비밀번호를 새로 정해 주세요</h1>
  <p style="font-size:14px;line-height:1.6;color:#635D54;margin:0 0 20px">
    아래 버튼을 누르면 새 비밀번호를 정하는 화면으로 갑니다. 이 링크는 <strong>30분</strong> 동안만 열려요.
  </p>
  <p style="margin:0 0 24px">
    <a href="${link}" style="display:inline-block;background:#3569E8;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600;font-size:14px">새 비밀번호 정하기</a>
  </p>
  <p style="font-size:12px;line-height:1.6;color:#9C958B;margin:0 0 20px">
    버튼이 눌리지 않으면 이 주소를 주소창에 붙여 넣어 주세요.<br>
    <span style="color:#635D54;word-break:break-all">${link}</span>
  </p>
  <p style="font-size:11px;color:#9C958B;margin-top:28px;line-height:1.6">
    비밀번호를 바꾸려 한 적이 없다면 이 메일은 그냥 두셔도 됩니다. 링크를 쓰지 않으면 비밀번호는 그대로예요.
  </p>
</div>`;
}

export async function POST(req: NextRequest) {
  let email: unknown;
  try {
    ({ email } = await req.json());
  } catch {
    return NextResponse.json({ error: "요청을 읽지 못했어요" }, { status: 400 });
  }

  if (typeof email !== "string" || !email.trim()) {
    return NextResponse.json({ error: "이메일을 입력해 주세요" }, { status: 400 });
  }
  const normalized = email.trim().toLowerCase();

  // 메일 기능 자체가 꺼져 있으면 **솔직히 말한다.**
  // 이 응답은 그 이메일이 가입돼 있는지와 무관하므로 회원 명단이 새지 않는다 —
  // 반대로 ok 를 돌려주면 "메일 보냈어요" 화면만 뜨고 아무 일도 일어나지 않는다.
  if (!isEmailConfigured()) {
    console.error("[api/auth/forgot] RESEND_API_KEY/RESEND_FROM 미설정 — 재설정 메일을 보낼 수 없습니다");
    return NextResponse.json(
      { error: "지금은 메일을 보낼 수 없어요. 잠시 후 다시 시도하거나 문의해 주세요." },
      { status: 503 }
    );
  }

  // 여기서부터는 가입 여부를 알려주지 않는다 — 사용자에게 보이는 답은 하나뿐이다
  const ok = NextResponse.json({ ok: true });

  if (tooMany(normalized, Date.now())) return ok;

  try {
    const member = await findMemberByEmail(normalized);
    // 없는 계정·정지된 계정·이메일 없는 소셜 계정 → 조용히 아무것도 하지 않는다
    if (!member || member.active === false || !member.email) return ok;

    const token = createResetToken(member.id, member.password_hash);
    const link = `${SITE_URL}/auth/reset?token=${encodeURIComponent(token)}`;
    // 여기서 실패하면 사용자에게는 못 알린다(계정이 있다는 뜻이 되므로). 로그에는 반드시 남긴다
    if (!(await sendEmail(member.email, "[공공임대모아] 비밀번호 재설정", resetEmailHtml(link)))) {
      console.error("[api/auth/forgot] 재설정 메일 발송 실패 — 사용자는 '보냈어요' 화면을 봤다");
    }
  } catch (err) {
    // 토큰·메일이 실패해도 답은 같다. 원인은 로그로만 남긴다 (토큰은 절대 찍지 않는다)
    console.error("[api/auth/forgot]", err);
  }

  return ok;
}
