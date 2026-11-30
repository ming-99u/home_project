/**
 * 소개·문의·약관·개인정보처리방침이 함께 쓰는 틀.
 * 제목, 마지막 수정일, 다른 신뢰 페이지로 가는 링크를 같은 모양으로 보여준다.
 */
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import Link from "next/link";
import { TRUST_PAGES } from "@/lib/site";

export default function LegalPage({
  path,
  title,
  lead,
  updated,
  children,
}: {
  /** 현재 페이지 경로 — 하단 링크에서 자기 자신을 표시 */
  path: string;
  title: string;
  lead?: string;
  /** 마지막 수정일 (YYYY-MM-DD) */
  updated?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <div className="mb-4">
        <Breadcrumbs label="경로" separator="›" variant="supporting">
        <BreadcrumbItem href="/">홈</BreadcrumbItem>
<BreadcrumbItem isCurrent>{title}</BreadcrumbItem>
      </Breadcrumbs>
      </div>

      <header className="mb-8">
        <Heading level={1}>{title}</Heading>
        {lead && <p className="mt-3 text-[15px] leading-[1.75] text-[var(--text-muted)]">{lead}</p>}
        {updated && <p className="mt-2 text-[13.5px] text-[var(--text-subtle)]">마지막 수정일 {updated}</p>}
      </header>

      <article className="prose max-w-none break-keep prose-th:px-2 prose-td:px-2 prose-td:align-top [&_td:first-child]:min-w-[5.5rem] prose-h2:mt-10 prose-h2:mb-3 prose-h2:text-lg prose-h3:text-base prose-p:leading-[1.8] prose-li:my-1 prose-table:text-sm prose-a:text-[var(--accent-dark)]">
        {children}
      </article>

      <nav aria-label="사이트 정보" className="mt-14 flex flex-wrap gap-2 border-t border-[var(--border)] pt-6">
        {TRUST_PAGES.map((p) => (
          <Button
            key={p.href}
            href={p.href}
            label={p.label}
            size="sm"
            aria-current={p.href === path ? "page" : undefined}
            variant={p.href === path ? "primary" : "secondary"}
          />
        ))}
      </nav>
    </div>
  );
}

/** 문의·오류 제보·개인정보 문의를 받는 게시판 — 분류를 '건의·제보'로 미리 골라 둔 주소 */
export const CONTACT_BOARD_HREF = "/community?category=suggestion";

/**
 * 문의 창구 — 2026-11-30 부터 **기본은 게시판**이다.
 *
 * 예전에는 `NEXT_PUBLIC_CONTACT_EMAIL` 이 비어 있으면 "이메일 주소는 준비 중" 이라고만 적어 두었다.
 * 주소가 없는데 그 자리를 비워 두니 무엇을 하라는 것인지 알 수 없었고, 개인정보 보호책임자 연락처 자리에는
 * 연락할 곳이 아예 없는 셈이었다. 이제 문의·오류 제보는 `회원 후기·건의` 게시판의 **건의·제보**로 받는다
 * (글쓰기는 로그인한 회원만). 운영자 이메일을 나중에 환경변수로 넣으면 그 주소도 함께 보여 준다.
 */
export function ContactChannel({ email, label = "건의·제보 게시판" }: { email: string; label?: string }) {
  return (
    <>
      <Link href={CONTACT_BOARD_HREF}>{label}</Link>
      {email ? (
        <>
          {" · "}
          <a href={`mailto:${email}`}>{email}</a>
        </>
      ) : null}
    </>
  );
}
