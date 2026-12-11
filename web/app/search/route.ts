import { NextRequest, NextResponse } from "next/server";

/**
 * 옛 검색 주소 `/search` → 홈 검색.
 *
 * 2026-12-11 4개 사이트 통합 점검: `/search` 가 404 였다(edu·home·biz). 복지모아는 이미
 * `301 → /?q=` 로 넘기고 있어, 같은 주소 규칙으로 맞춘다. `?q=` 가 있으면 검색어를 들고 가고,
 * 없으면 홈으로 보낸다. 301 은 "이 주소는 홈 검색으로 옮겼다"는 신호를 남겨 색인 신호도 넘긴다.
 */
export function GET(req: NextRequest) {
  const q = (new URL(req.url).searchParams.get("q") || "").trim();
  const target = new URL(q ? `/?q=${encodeURIComponent(q)}` : "/", req.url);
  return NextResponse.redirect(target, 301);
}
