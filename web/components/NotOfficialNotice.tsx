"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { showsNotOfficialNotice } from "@/lib/ad-policy";

/**
 * 광고가 나오는 화면 맨 위의 한 줄 고지.
 * 이름 때문에 공사 사이트로 오인하지 않도록, 광고보다 먼저 보이게 둔다.
 */
export default function NotOfficialNotice() {
  const pathname = usePathname() || "/";
  if (!showsNotOfficialNotice(pathname)) return null;
  return (
    <div className="not-official-notice" role="note">
      <p>
        <span aria-hidden="true">ⓘ</span> 공공임대모아는 <strong>공사 공식 사이트가 아닌</strong> 민간 정보 서비스예요.{" "}
        {/* `접수·자격` 은 한 덩어리로 둔다 — 좁은 폭에서 구분점(·) 뒤가 줄바꿈돼 구분점만 남았다(2026-12-13) */}
        <span className="whitespace-nowrap">접수·자격 확인은</span> 해당 공사에서 하세요.{" "}
        <Link href="/about">자세히</Link>
      </p>
    </div>
  );
}
