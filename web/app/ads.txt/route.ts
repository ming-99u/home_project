/**
 * /ads.txt — 애드센스 인증 판매자 선언. 게시자 ID 는 NEXT_PUBLIC_ADSENSE_ID(ca-pub-…) 에서 가져와
 * 파일을 따로 관리하지 않는다.
 *
 * 2026-12-07: 승인 전이라 환경변수가 비어 **0바이트 파일**이 나갔다. 승인 뒤 광고를 켜면 애드센스가
 * "ads.txt 없음/비어 있음" 경고를 띄우므로, mmooaa.com 루트와 같은 게시자 ID 를 기본값으로 둔다.
 * (하위도메인도 같은 애드센스 계정의 pub 줄을 쓴다 — 루트 mmooaa.com 의 ads.txt 와 같은 값)
 */
export const dynamic = "force-static";

/** mmooaa.com 게시자 ID — 하위도메인(edu·home·biz) 공통. 환경변수가 있으면 그 값이 우선한다 */
const DEFAULT_ADSENSE_ID = "ca-pub-2593608823640786";

export function GET() {
  const id = (process.env.NEXT_PUBLIC_ADSENSE_ID || DEFAULT_ADSENSE_ID).replace(/^ca-/, "");
  const body = /^pub-\d{10,}$/.test(id) ? `google.com, ${id}, DIRECT, f08c47fec0942fa0\n` : "";
  return new Response(body, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=86400" } });
}
