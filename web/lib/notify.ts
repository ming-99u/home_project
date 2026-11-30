/**
 * 메일 한 통 — 비밀번호 재설정에만 쓴다.
 *
 * RESEND_API_KEY 가 있으면 Resend 로 보내고, 없으면 보내지 않은 것으로 보고 false 를 돌려준다
 * (화면은 "가입 여부와 상관없이 같은 안내"를 보여 주므로 실패해도 흐름이 끊기지 않는다).
 */
const RESEND_ENDPOINT = "https://api.resend.com/emails";

export function isEmailConfigured(): boolean {
  return !!process.env.RESEND_API_KEY;
}

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY;
  if (!key) return false;
  const from = process.env.MAIL_FROM || "공공임대모아 <no-reply@mmiinngg.com>";
  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from, to: [to], subject, html }),
    });
    return response.ok;
  } catch {
    return false;
  }
}
