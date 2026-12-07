"use client";
import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { TopNav, TopNavHeading, TopNavItem } from "@astryxdesign/core/TopNav";
import { Button } from "@astryxdesign/core/Button";
import NavUser from "./NavUser";
import { scrollToTop } from "@/lib/scroll";

/**
 * 주 메뉴 — 데스크톱 탭과 모바일 하단 메뉴가 같은 목록을 쓴다.
 * 공공임대모아는 "청약 찾기(홈) · 새 공고 · 계산기 · 비교 · 청약 팁 · 찜 · 소개" 일곱 칸이다.
 */
const links = [
  { href: "/", label: "공공임대 찾기", short: "찾기", icon: "M21 21l-5-5m1-5a6 6 0 11-12 0 6 6 0 0112 0" },
  { href: "/latest", label: "새 공고", short: "새 공고", icon: "M4 5h16v14H4zM8 9h8M8 13h5" },
  { href: "/calculator", label: "계산기", short: "계산기", icon: "M6 3h12v18H6zM9 7h6M9 11h6M9 15h2M14 15h1" },
  // 유형 비교는 검색 유입이 가장 많은 자산인데 상단 메뉴에 없어 /compare 로 가려면 주소를 알아야 했다(2026-12-07)
  { href: "/compare", label: "유형 비교", short: "비교", icon: "M4 7h7v10H4zM13 7h7v10h-7zM8 4v3M16 17v3" },
  { href: "/community", label: "청약 팁·경험", short: "청약 팁", icon: "M21 12a8 8 0 01-8 8H8l-5 3 1.4-4.2A8 8 0 1121 12z" },
  { href: "/mypage", label: "찜한 공고", short: "찜", icon: "M12 21s-7-4.4-9-8.3C1.5 9.6 3.3 6 6.6 6c2 0 3.4 1.2 4.2 2.3l1.2 1.6 1.2-1.6C14 7.2 15.4 6 17.4 6c3.3 0 5.1 3.6 3.6 6.7C19 16.6 12 21 12 21z" },
  { href: "/about", label: "서비스 소개", short: "소개", icon: "M12 8a1 1 0 100-2 1 1 0 000 2zM12 11v6M4 4h16v16H4z" },
];
/**
 * 넓은 화면에만 한 칸 더 — "지금 신청 가능한 공고"(/open).
 * 휴대폰 하단 메뉴는 여섯 칸이 이미 꽉 차서, 좁은 화면에서는 홈·꼬리글 링크로 이어 준다.
 */
const desktopLinks = [
  ...links,
  { href: "/open", label: "신청 가능", short: "신청", icon: "M20 6L9 17l-5-5" },
];

export default function NavBar() {
  const { data: session, status } = useSession();
  const path = usePathname();
  const active = (href: string) => href === "/" ? path === "/" || path.startsWith("/region") || path.startsWith("/category") : path === href || path.startsWith(`${href}/`);
  // 지금 보고 있는 탭을 다시 눌렀을 때 — 주소가 그대로라 이동이 없으니, 맨 위로 올라가는 동작을 준다
  const isCurrent = (href: string) => (href === "/" ? path === "/" : path === href);
  const onTabClick = (href: string) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!isCurrent(href)) return;
    e.preventDefault();
    scrollToTop();
  };
  // 로그인·가입 뒤 보던 화면으로 돌아오게 — 홈이면 붙이지 않는다
  const back = path === "/" ? "" : `?callbackUrl=${encodeURIComponent(path)}`;
  return <>
    <a href="#main-content" className="skip-link">본문으로 이동</a>
    <TopNav
      label="주 메뉴"
      heading={<TopNavHeading logo={<span className="brand-mark" aria-hidden="true">집<span/></span>} heading="공공임대모아" headingHref="/" />}
      startContent={<div className="hidden md:contents">{desktopLinks.map(l => <TopNavItem key={l.href} label={l.label} href={l.href} isSelected={active(l.href)} onClick={onTabClick(l.href)} />)}</div>}
      endContent={status === "loading" ? <span className="skeleton-shimmer h-8 w-20"/> : session ? <NavUser name={session.user?.name} isAdmin={(session.user as { isAdmin?: boolean } | undefined)?.isAdmin}/> : path.startsWith("/auth") ? null : <><Button label="로그인" variant="ghost" href={`/auth/login${back}`} /><Button label="시작하기" variant="primary" href={`/auth/signup${back}`} /></>}
    />
    {/* 모바일 하단 메뉴 — Astryx 에 대응하는 부품이 없어 그대로 둔다 */}
    <nav className="mobile-nav" aria-label="모바일 메뉴">{links.map(l => <Link key={l.href} href={l.href} onClick={onTabClick(l.href)} aria-label={l.label} aria-current={active(l.href) ? "page" : undefined}><svg width="23" height="25" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={l.icon}/></svg>{l.short}</Link>)}</nav>
  </>;
}
