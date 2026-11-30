"use client";

import { signOut } from "next-auth/react";
import { Button } from "@astryxdesign/core/Button";

interface NavUserProps {
  name?: string | null;
  isAdmin?: boolean;
}

export default function NavUser({ name, isAdmin }: NavUserProps) {
  return (
    <>
      {isAdmin && <Button label="운영자" size="sm" href="/admin" />}
      {/* 좁은 데스크톱에서는 메뉴가 두 줄로 밀려서 이름은 숨긴다 — 같은 곳은 메뉴의 찜·알림으로 간다 */}
      <span className="hidden lg:contents"><Button label={name || "내 정보"} variant="ghost" size="sm" href="/mypage" /></span>
      <Button label="로그아웃" variant="ghost" size="sm" onClick={() => signOut({ callbackUrl: "/" })} />
    </>
  );
}
