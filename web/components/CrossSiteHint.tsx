/**
 * 다른 모아 사이트로 가는 문맥 링크 — 지금 읽는 공고와 같은 사람에게 필요한 이웃 사이트.
 *
 * 예) 비즈모아에서 '청년 창업' 공고를 읽는 사장님 → 복지모아의 청년·창업 지원금
 *     공공임대모아에서 주거 공고를 읽는 사람 → 복지모아의 주거 지원금
 * 같은 사이트 안의 링크와 달리 도메인이 다르므로 `<a>` 로 보낸다.
 */
export default function CrossSiteHint({
  site,
  href,
  title,
  desc,
  cta,
}: {
  site: string;
  href: string;
  title: string;
  desc: string;
  cta: string;
}) {
  return (
    <aside className="rounded-[14px] border border-[var(--border)] bg-[var(--surface-subtle)] p-3.5">
      <p className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-[var(--text-subtle)]">{site}</p>
      <p className="mt-1 text-[13.5px] font-extrabold text-[var(--text)]">{title}</p>
      <p className="mt-0.5 text-[12.5px] leading-relaxed text-[var(--text-muted)]">{desc}</p>
      <a
        href={href}
        rel="noopener"
        className="mt-2 inline-block text-[12.5px] font-bold text-[var(--accent-dark)] underline underline-offset-2"
      >
        {cta} ↗
      </a>
    </aside>
  );
}
