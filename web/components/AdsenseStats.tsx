/**
 * 애드센스 수익·성과 칸 — /admin/analytics 아래쪽. 값은 lib/adsense-report.ts 가 AdSense Management API v2 로 읽는다.
 * 환경변수가 아직 없으면 이 칸만 "미연결" 안내로 두고, 위 방문 통계(GA4)는 그대로 보여 준다.
 */
import { Banner } from "@astryxdesign/core/Banner";
import { Card as AxCard } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import type { AdMetrics, AdRow, AdSenseResult } from "@/lib/adsense-report";

const fmt = (n: number) => Math.round(n).toLocaleString("ko-KR");
const fmtKst = (iso: string) =>
  new Date(iso).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
const fmtMoney = (n: number, currency: string) => {
  try {
    return new Intl.NumberFormat("ko-KR", { style: "currency", currency, maximumFractionDigits: currency === "KRW" ? 0 : 2 }).format(n);
  } catch {
    return `${n.toLocaleString("ko-KR", { maximumFractionDigits: 2 })} ${currency}`;
  }
};
const fmtPct = (v: number) => `${(v * 100).toFixed(2)}%`;

const KEY_NOTE: Record<string, string> = {
  ADSENSE_CLIENT_ID: "Google Cloud OAuth 2.0 클라이언트 ID",
  ADSENSE_CLIENT_SECRET: "같은 클라이언트의 보안 비밀",
  ADSENSE_REFRESH_TOKEN: "애드센스 계정 소유자 동의로 받은 refresh token",
};

export default function AdsenseStats({ ads }: { ads: AdSenseResult }) {
  return (
    <section className="mt-10 border-t border-[var(--border)] pt-8" aria-label="애드센스 수익·성과">
      <header className="mb-4">
        <Heading level={2} accessibilityLevel={2}>애드센스 수익·성과</Heading>
        <Text as="p" display="block" color="secondary" className="mt-1">
          AdSense Management API · gov.mmiinngg.com 사이트 기준 · 예상 수익이라 마감 전 숫자는 바뀔 수 있어요
        </Text>
      </header>

      {!ads.ok && ads.reason === "not_configured" && <NotConfigured missing={ads.missing} />}

      {!ads.ok && ads.reason === "error" && (
        <Banner status="error" title="애드센스 지표를 불러오지 못했어요" description={<span className="block break-all">{ads.message}</span>} />
      )}

      {ads.ok && <Report report={ads.report} />}
    </section>
  );
}

function NotConfigured({ missing }: { missing: string[] }) {
  return (
    <AxCard elevation="low" padding={5} role="region" aria-label="애드센스 API 미연결">
      <Text as="p" display="block" weight="bold">AdSense API 환경변수가 아직 연결되지 않았어요</Text>
      <Text as="p" display="block" color="secondary" className="mt-1">
        이 칸만 비어 있고 위 방문 통계(GA4)는 그대로 나와요. 아래 값을 운영 Worker 시크릿에 넣으면 다음 새로 불러오기부터 숫자가 보입니다.
      </Text>
      <ul className="mt-3 space-y-1.5 text-[14px]">
        {missing.map((k) => (
          <li key={k} className="flex flex-wrap items-baseline gap-2">
            <code className="rounded bg-[var(--bg-subtle,#f1f3f5)] px-1.5 py-0.5 text-[13px]">{k}</code>
            <span className="text-[var(--text-subtle)]">{KEY_NOTE[k] ?? "값"}</span>
          </li>
        ))}
      </ul>
      <Text as="p" display="block" color="secondary" className="mt-3">
        선택: <code className="text-[13px]">ADSENSE_ACCOUNT_ID</code>(accounts/pub-…), <code className="text-[13px]">ADSENSE_SITE_DOMAIN</code>(기본 gov.mmiinngg.com)
      </Text>
    </AxCard>
  );
}

function Card({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <AxCard elevation="low" padding={5}>
      <Heading level={3} accessibilityLevel={2} className="mb-3">{title}</Heading>
      {children}
      {note && <Text as="p" display="block" color="secondary" className="mt-2">{note}</Text>}
    </AxCard>
  );
}

function Report({ report: r }: { report: Extract<AdSenseResult, { ok: true }>["report"] }) {
  const trendSum = r.trend.reduce((n, d) => n + d.earnings, 0);
  const maxDay = Math.max(0, ...r.trend.map((d) => d.earnings));
  return (
    <>
      {!r.siteFiltered && (
        <Banner
          status="warning"
          title={<>사이트 필터(<code>OWNED_SITE_DOMAIN_NAME</code>)를 걸지 못해 <b>애드센스 계정 전체</b> 숫자예요</>}
        />
      )}

      <section className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="애드센스 기간별 요약">
        <PeriodCard label="오늘" m={r.periods.today} currency={r.currency} />
        <PeriodCard label="어제" m={r.periods.yesterday} currency={r.currency} />
        <PeriodCard label="최근 7일" m={r.periods.last7} currency={r.currency} />
        <PeriodCard label="최근 30일" m={r.periods.last30} currency={r.currency} />
      </section>

      <section className="mt-4">
        <Card title="최근 14일 일별 수익" note={`합계 ${fmtMoney(trendSum, r.currency)} · 막대에 마우스를 올리면 노출·클릭이 보여요.`}>
          {maxDay > 0 ? (
            <div className="flex h-32 items-end gap-[3px]">
              {r.trend.map((d) => (
                <div
                  key={d.date}
                  className="group relative flex-1 rounded-t bg-[var(--accent)] opacity-80 hover:opacity-100"
                  style={{ height: `${Math.max(2, (d.earnings / maxDay) * 100)}%` }}
                  title={`${d.date.slice(5, 7)}/${d.date.slice(8)} · 수익 ${fmtMoney(d.earnings, r.currency)} · 노출 ${fmt(d.impressions)} · 클릭 ${fmt(d.clicks)}`}
                />
              ))}
            </div>
          ) : (
            <Text as="p" display="block" color="secondary">최근 14일 동안 잡힌 수익이 없어요. 광고가 뜨기 시작하면 여기에 쌓여요.</Text>
          )}
          {r.trend.length > 0 && (
            <div className="mt-1 flex justify-between text-[13px] text-[var(--text-subtle)]">
              <span>{r.trend[0].date.slice(5, 7)}/{r.trend[0].date.slice(8)}</span>
              <span>오늘</span>
            </div>
          )}
        </Card>
      </section>

      <section className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="광고 단위별 (30일)" note="RPM 은 노출 1,000회당 수익이에요.">
          <Table rows={r.adUnits} currency={r.currency} dimension="광고 단위" />
        </Card>
        <div className="grid gap-4">
          <Card title="국가별 (30일)" note="RPM 은 노출 1,000회당 수익이에요.">
            <Table rows={r.countries} currency={r.currency} dimension="국가" />
          </Card>
          <Card title="기기별 (30일)" note="RPM 은 노출 1,000회당 수익이에요.">
            <Table rows={r.platforms} currency={r.currency} dimension="기기" />
          </Card>
        </div>
      </section>

      <Text as="p" display="block" color="secondary" className="mt-3">
        {r.account} · 통화 {r.currency} · {fmtKst(r.fetchedAt)} 기준 (10분 캐시)
      </Text>
    </>
  );
}

function PeriodCard({ label, m, currency }: { label: string; m: AdMetrics; currency: string }) {
  return (
    <AxCard elevation="low" padding={5}>
      <Text as="p" display="block" size="sm" color="secondary">{label}</Text>
      <Text as="p" display="block" size="2xl" weight="bold" hasTabularNumbers className="mt-1">{fmtMoney(m.earnings, currency)}</Text>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px]">
        <span><span className="text-[var(--text-subtle)]">노출</span> <b className="font-semibold tabular-nums">{fmt(m.impressions)}</b></span>
        <span><span className="text-[var(--text-subtle)]">클릭</span> <b className="font-semibold tabular-nums">{fmt(m.clicks)}</b></span>
        <span><span className="text-[var(--text-subtle)]">CTR</span> <b className="font-semibold tabular-nums">{fmtPct(m.ctr)}</b></span>
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[13px]">
        <span><span className="text-[var(--text-subtle)]">페이지 RPM</span> <b className="font-semibold tabular-nums">{fmtMoney(m.rpm, currency)}</b></span>
        <span><span className="text-[var(--text-subtle)]">CPC</span> <b className="font-semibold tabular-nums">{fmtMoney(m.cpc, currency)}</b></span>
      </div>
      {m.pageViews > 0 && (
        <Text as="p" display="block" size="sm" color="secondary" className="mt-1">페이지뷰 {fmt(m.pageViews)}</Text>
      )}
    </AxCard>
  );
}

function Table({ rows, currency, dimension }: { rows: AdRow[]; currency: string; dimension: string }) {
  if (!rows.length) return <Text as="p" display="block" color="secondary">아직 쌓인 데이터가 없어요.</Text>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[26rem] text-[14px]">
        <thead>
          <tr className="border-b border-[var(--border)] text-[13px] text-[var(--text-subtle)]">
            <th scope="col" className="py-1.5 pr-2 text-left font-normal">{dimension}</th>
            <th scope="col" className="px-2 py-1.5 text-right font-normal">노출</th>
            <th scope="col" className="px-2 py-1.5 text-right font-normal">클릭</th>
            <th scope="col" className="px-2 py-1.5 text-right font-normal">CTR</th>
            <th scope="col" className="px-2 py-1.5 text-right font-normal">RPM</th>
            <th scope="col" className="py-1.5 pl-2 text-right font-normal">수익</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {rows.map((row) => (
            <tr key={row.label}>
              <td className="max-w-[11rem] truncate py-1.5 pr-2" title={row.label}>{row.label}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{fmt(row.impressions)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{fmt(row.clicks)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{fmtPct(row.ctr)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoney(row.rpm, currency)}</td>
              <td className="py-1.5 pl-2 text-right font-semibold tabular-nums">{fmtMoney(row.earnings, currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
