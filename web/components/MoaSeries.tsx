/**
 * 모아 시리즈 — 같은 사람이 만든 네 사이트를 서로 잇는다.
 *
 * 왜: 비즈모아를 찾은 사장님이 청년·창업 지원금(복지모아)이나 공공임대(공공임대모아)를
 * 따로 검색하지 않아도 되게 하고, 검색엔진에도 네 사이트가 같은 주제 묶음임을 알린다.
 * 지금 보고 있는 사이트는 링크 대신 "현재" 로 표시한다.
 */
const SITES = [
  {
    key: "gov",
    name: "복지모아",
    href: "https://gov.mmiinngg.com",
    desc: "청년·창업·주거·복지 지원금",
  },
  {
    key: "biz",
    name: "비즈모아",
    href: "https://biz.mmooaa.com",
    desc: "소상공인 정책자금·지원사업",
  },
  {
    key: "edu",
    name: "교원모아",
    href: "https://edu.mmooaa.com",
    desc: "교직원 복무·복지·교육청 공지",
  },
  {
    key: "home",
    name: "공공임대모아",
    href: "https://home.mmooaa.com",
    desc: "LH·SH·GH 공공임대 공고",
  },
] as const;

export type MoaSiteKey = (typeof SITES)[number]["key"];

export default function MoaSeries({ current }: { current: MoaSiteKey }) {
  return (
    <nav aria-label="모아 시리즈" className="mt-8 border-t border-[var(--border)] pt-6">
      <p className="text-[12px] font-bold uppercase tracking-[0.08em] text-[var(--text-subtle)]">모아 시리즈</p>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[var(--text-muted)]">
        정부·공공기관 공고를 분야별로 모아, 조건과 금액을 숫자로 확인할 수 있게 정리합니다.
      </p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {SITES.map((site) => (
          <li key={site.key}>
            {site.key === current ? (
              <span
                aria-current="page"
                className="block rounded-[12px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-2"
              >
                <span className="block text-[13px] font-extrabold text-[var(--accent-dark)]">{site.name}</span>
                <span className="block text-[11.5px] text-[var(--text-muted)]">{site.desc}</span>
              </span>
            ) : (
              <a
                href={site.href}
                rel="noopener"
                className="block rounded-[12px] border border-[var(--border)] px-3 py-2 hover:border-[var(--accent-border)]"
              >
                <span className="block text-[13px] font-bold text-[var(--text)]">{site.name} ↗</span>
                <span className="block text-[11.5px] text-[var(--text-subtle)]">{site.desc}</span>
              </a>
            )}
          </li>
        ))}
      </ul>
    </nav>
  );
}
