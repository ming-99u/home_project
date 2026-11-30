/**
 * /ads.txt — 애드센스 인증 판매자 선언. 게시자 ID 는 NEXT_PUBLIC_ADSENSE_ID(ca-pub-…) 에서 가져와
 * 파일을 따로 관리하지 않는다. ID 가 없으면(로컬·미리보기) 빈 응답.
 */
export const dynamic = "force-static";

export function GET() {
  const id = (process.env.NEXT_PUBLIC_ADSENSE_ID || "").replace(/^ca-/, "");
  const body = /^pub-\d{10,}$/.test(id) ? `google.com, ${id}, DIRECT, f08c47fec0942fa0\n` : "";
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" } });
}
