/**
 * 운영자 홈 (/admin) — 한눈에 보는 운영 상태. 운영자(lib/admin.ts)만.
 * 숫자는 캐시 없이 매 요청 조회한다. 광고 없음·noindex.
 */
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentAdmin } from "@/lib/admin";
import { getAdminOverview } from "@/lib/db";
import { getCfMetrics, FREE_CPU_MS, FREE_DAILY_REQUESTS, PROBLEM_LABEL, type CfResult } from "@/lib/cf-analytics";
import { CATEGORY_PAGES } from "@/lib/site";
import BackButton from "@/components/BackButton";

export const metadata: Metadata = { title: "운영자", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

const STAGE_LABEL: Record<string, string> = {
  pending_detail: "상세 대기",
  normalized: "가공 대기",
  filtered: "걸러짐",
  skipped: "영구 스킵",
  refined: "가공 완료",
  published: "공개됨",
  error: "오류",
};
const fmtTs = (s: string | null) => (s ? s.slice(0, 16).replace("T", " ") : "—");

function Stat({ label, value, sub, href }: { label: string; value: string | number; sub?: string; href?: string }) {
  const body = (
    <Card elevation="low" padding={5}>
      <Text as="p" display="block" size="sm" color="secondary">{label}</Text>
      <Text as="p" display="block" size="2xl" weight="bold" hasTabularNumbers className="mt-1">{value}</Text>
      {sub && <Text as="p" display="block" size="sm" color="secondary" className="mt-0.5">{sub}</Text>}
    </Card>
  );
  return href ? <Link href={href} className="block hover:opacity-90">{body}</Link> : body;
}

export default async function AdminHome() {
  const admin = await currentAdmin();
  if (!admin) redirect("/auth/login?callbackUrl=/admin");
  const [o, cf] = await Promise.all([getAdminOverview().catch(() => null), getCfMetrics()]);

  return (
    <div className="mx-auto max-w-6xl px-4 py-8">
      <BackButton fallback="/" className="mb-4" />
      <header className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <Heading level={1}>운영자</Heading>
          <Text as="p" display="block" color="secondary" className="mt-1">로그인: {admin} · 숫자는 지금 기준</Text>
        </div>
        <nav className="flex flex-wrap gap-2 text-[14px]">
          <Button label="방문 통계 →" variant="primary" href="/admin/analytics" />
          <Button label="2차 가공 규칙 편집 →" variant="primary" href="/admin/rules" />
          <Button label="새 소식 페이지" variant="secondary" href="/latest" />
          <Button label="사이트 홈" variant="secondary" href="/" />
        </nav>
      </header>

      {!o ? (
        <Banner status="error" title="집계를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요." />
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="공개 사업">
            <Stat label="공개 중인 사업" value={o.programs.visible} href="/" />
            <Stat label="2차 가공 완료" value={o.programs.refined} sub={`${o.programs.visible ? Math.round((o.programs.refined / o.programs.visible) * 100) : 0}%`} />
            <Stat label="해설 있음" value={o.programs.withGuide} sub="체크리스트·FAQ 등" />
            <Stat label="7일 내 마감" value={o.programs.closingSoon} href="/latest" />
          </section>

          <section className="mt-6 grid gap-4 lg:grid-cols-2">
            <Card elevation="low" padding={5}>
              <Heading level={3} accessibilityLevel={2} className="mb-3">분야별 공개 사업</Heading>
              <ul className="space-y-1.5 text-sm">
                {CATEGORY_PAGES.map((c) => {
                  const n = o.programs.byCategory[c.category] ?? 0;
                  return (
                    <li key={c.slug} className="flex items-center justify-between">
                      <Link href={`/category/${c.slug}`} className="text-[var(--text-muted)] hover:text-[var(--text)]">{c.label}</Link>
                      <span className={`font-semibold ${n < 5 ? "text-[var(--danger)]" : "text-[var(--text)]"}`}>{n}{n < 5 && <span className="ml-1 text-[13px] font-normal">(5건 미만 → 색인·광고 제외)</span>}</span>
                    </li>
                  );
                })}
              </ul>
            </Card>

            <Card elevation="low" padding={5}>
              <Heading level={3} accessibilityLevel={2} className="mb-3">수집 창고(staging) — 출처별 단계 <Text size="sm" weight="normal" color="secondary">총 {o.staging.total.toLocaleString()}건</Text></Heading>
              <div className="overflow-x-auto">
                <Table className="w-full text-[14px]">
                  <TableHeader>
                    <TableRow className="text-left text-[var(--text-subtle)]">
                      <TableHeaderCell className="py-1 pr-2 font-semibold">출처</TableHeaderCell>
                      {["normalized", "pending_detail", "filtered", "skipped", "refined", "published"].map((s) => (
                        <TableHeaderCell key={s} className="py-1 pr-2 text-right font-semibold">{STAGE_LABEL[s]}</TableHeaderCell>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {Object.entries(o.staging.bySourceStage).map(([src, stages]) => (
                      <TableRow key={src} className="border-t border-[var(--border)]">
                        <TableCell className="py-1 pr-2 font-mono text-[var(--text)]">{src}</TableCell>
                        {["normalized", "pending_detail", "filtered", "skipped", "refined", "published"].map((s) => (
                          <TableCell key={s} className="py-1 pr-2 text-right text-[var(--text-muted)]">{stages[s] ?? 0}</TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <p className="mt-2 text-[13px] text-[var(--text-subtle)]">가공 대기·걸러짐은 리필 후보예요. 영구 스킵은 2차 가공에서 뺀 건(수요 미달·원문 부실)이라 다시 올라오지 않아요. 리필은 PC의 gov-daily 또는 클라우드 Claude Code(&quot;출처별 5건씩 리필해줘&quot;).</p>
            </Card>

            <Card elevation="low" padding={5}>
              <Heading level={3} accessibilityLevel={2} className="mb-3">마지막 수집</Heading>
              {o.sync.length ? (
                <ul className="space-y-1.5 text-[14px]">
                  {o.sync.map((s) => (
                    <li key={s.source} className="flex items-start justify-between gap-3">
                      <span className="font-mono text-[var(--text)]">{s.source}</span>
                      <span className="text-right text-[var(--text-muted)]">
                        {fmtTs(s.last_success)}
                        {s.last_error && <span className="block text-[13px] text-[var(--danger)]">오류: {s.last_error.slice(0, 80)}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <Text as="p" display="block" color="secondary">증분 수집 기록이 없어요 (기간 지정 수집만 했음).</Text>
              )}
            </Card>

            <Card elevation="low" padding={5}>
              <Heading level={3} accessibilityLevel={2} className="mb-3">회원 · 규칙</Heading>
              <ul className="space-y-1.5 text-[14px] text-[var(--text-muted)]">
                <li className="flex justify-between"><span>회원</span><span className="font-semibold text-[var(--text)]">{o.members.total}</span></li>
                <li className="flex justify-between"><span>찜한 회원</span><span className="font-semibold text-[var(--text)]">{o.members.withProfile}</span></li>
                <li className="flex justify-between"><span>이메일 수신 동의</span><span className="font-semibold text-[var(--text)]">{o.members.emailNotify}</span></li>
                <li className="flex justify-between border-t border-[var(--border)] pt-1.5">
                  <span>2차 가공 규칙</span>
                  <Link href="/admin/rules" className="font-mono font-semibold text-[var(--accent-dark)] underline underline-offset-2">
                    {o.rules ? `${o.rules.version} · ${fmtTs(o.rules.created_at)}` : "없음"}
                  </Link>
                </li>
              </ul>
            </Card>
          </section>

          <CloudflarePanel cf={cf} />

          <Card elevation="low" padding={5} className="mt-6">
            <Heading level={3} accessibilityLevel={2} className="mb-3">최근 원문 변경 (publish 때 기록)</Heading>
            {o.recentChanges.length ? (
              <ul className="divide-y divide-[var(--border)] text-[14px]">
                {o.recentChanges.map((c, i) => (
                  <li key={i} className="flex items-center justify-between py-1.5">
                    <span className="text-[var(--text)]">{c.name ?? c.program_id}</span>
                    <span className="text-[var(--text-subtle)]">{c.field} · {fmtTs(c.changed_at)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <Text as="p" display="block" color="secondary">아직 기록된 변경이 없어요.</Text>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

const nf = (n: number) => n.toLocaleString("ko-KR");

/** Cloudflare 지표 — 무료 플랜 한도와 견준다 (lib/cf-analytics.ts) */
function CloudflarePanel({ cf }: { cf: CfResult }) {
  return (
    <Card elevation="low" padding={5} className="mt-6" role="region" aria-label="Cloudflare">
      <Heading level={3} accessibilityLevel={2} className="mb-3">
        Cloudflare Workers <Text size="sm" weight="normal" color="secondary">무료 플랜 · 날짜는 UTC(한국 오전 9시에 바뀜) · 5분 캐시</Text>
      </Heading>
      {!cf.ok ? (
        <Banner
          status={cf.reason === "not_configured" ? "warning" : "error"}
          title={cf.reason === "not_configured"
            ? "CLOUDFLARE_ANALYTICS_TOKEN 이 없어 지표를 못 불러와요 (make env-cf PROD=1)."
            : `지표를 불러오지 못했어요: ${cf.message ?? ""}`}
        />
      ) : (
        <>
          <p className="mb-3 text-[14px] text-[var(--text-muted)]">
            오늘 요청 <b className="text-[var(--text)]">{nf(cf.metrics.todayRequests)}</b> / 무료 한도 {nf(FREE_DAILY_REQUESTS)} (
            <b className={cf.metrics.todayRequests > FREE_DAILY_REQUESTS * 0.5 ? "text-[var(--danger)]" : "text-[var(--text)]"}>
              {((cf.metrics.todayRequests / FREE_DAILY_REQUESTS) * 100).toFixed(1)}%
            </b>
            ) · CPU 무료 한도 요청당 {FREE_CPU_MS}ms
          </p>
          <div className="overflow-x-auto">
            <Table className="w-full text-[14px]">
              <TableHeader>
                <TableRow className="text-left text-[var(--text-subtle)]">
                  <TableHeaderCell className="py-1 pr-2 font-semibold">Worker</TableHeaderCell>
                  <TableHeaderCell className="py-1 pr-2 text-right font-semibold">오늘 요청</TableHeaderCell>
                  <TableHeaderCell className="py-1 pr-2 text-right font-semibold">7일 요청</TableHeaderCell>
                  <TableHeaderCell className="py-1 pr-2 text-right font-semibold">오늘 오류</TableHeaderCell>
                  <TableHeaderCell className="py-1 pr-2 text-right font-semibold">CPU 중간값</TableHeaderCell>
                  <TableHeaderCell className="py-1 pr-2 text-right font-semibold">CPU 상위 1%</TableHeaderCell>
                  <TableHeaderCell className="py-1 pr-2 font-semibold">정상 아닌 응답(오늘)</TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cf.metrics.workers.map((w) => (
                  <TableRow key={w.name} className="border-t border-[var(--border)]">
                    <TableCell className="py-1 pr-2 text-[var(--text)]">{w.label} <span className="font-mono text-[12px] text-[var(--text-subtle)]">{w.name}</span></TableCell>
                    <TableCell className="py-1 pr-2 text-right">{nf(w.today.requests)}</TableCell>
                    <TableCell className="py-1 pr-2 text-right text-[var(--text-muted)]">{nf(w.week.requests)}</TableCell>
                    <TableCell className={`py-1 pr-2 text-right ${w.today.errors ? "font-semibold text-[var(--danger)]" : "text-[var(--text-muted)]"}`}>{nf(w.today.errors)}</TableCell>
                    <TableCell className={`py-1 pr-2 text-right ${(w.today.cpuP50Ms ?? 0) > FREE_CPU_MS ? "font-semibold text-[var(--danger)]" : ""}`}>{w.today.cpuP50Ms == null ? "—" : `${w.today.cpuP50Ms}ms`}</TableCell>
                    <TableCell className="py-1 pr-2 text-right text-[var(--text-muted)]">{w.today.cpuP99Ms == null ? "—" : `${w.today.cpuP99Ms}ms`}</TableCell>
                    <TableCell className="py-1 pr-2 text-[13px] text-[var(--text-muted)]">
                      {Object.entries(w.today.problems).map(([k, n]) => `${PROBLEM_LABEL[k] ?? k} ${nf(n)}`).join(" · ") || "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          {cf.metrics.zone.daily.length > 0 && (
            <>
              <Heading level={4} accessibilityLevel={3} className="mt-4 mb-1">mmiinngg.com 도메인 전체 (최근 7일)</Heading>
              <div className="overflow-x-auto">
                <Table className="w-full text-[14px]">
                  <TableHeader>
                    <TableRow className="text-left text-[var(--text-subtle)]">
                      <TableHeaderCell className="py-1 pr-2 font-semibold">날짜</TableHeaderCell>
                      <TableHeaderCell className="py-1 pr-2 text-right font-semibold">요청</TableHeaderCell>
                      <TableHeaderCell className="py-1 pr-2 text-right font-semibold">캐시</TableHeaderCell>
                      <TableHeaderCell className="py-1 pr-2 text-right font-semibold">페이지뷰</TableHeaderCell>
                      <TableHeaderCell className="py-1 pr-2 text-right font-semibold">방문자</TableHeaderCell>
                      <TableHeaderCell className="py-1 pr-2 text-right font-semibold">위협 차단</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {cf.metrics.zone.daily.map((d) => (
                      <TableRow key={d.date} className="border-t border-[var(--border)]">
                        <TableCell className="py-1 pr-2 font-mono">{d.date}</TableCell>
                        <TableCell className="py-1 pr-2 text-right">{nf(d.requests)}</TableCell>
                        <TableCell className="py-1 pr-2 text-right text-[var(--text-muted)]">{nf(d.cached)}</TableCell>
                        <TableCell className="py-1 pr-2 text-right text-[var(--text-muted)]">{nf(d.pageViews)}</TableCell>
                        <TableCell className="py-1 pr-2 text-right text-[var(--text-muted)]">{nf(d.uniques)}</TableCell>
                        <TableCell className="py-1 pr-2 text-right text-[var(--text-muted)]">{nf(d.threats)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
          <p className="mt-2 text-[13px] text-[var(--text-subtle)]">
            CPU 중간값이 {FREE_CPU_MS}ms 를 계속 넘거나 &lsquo;CPU 시간 초과&rsquo;가 보이면 유료 플랜($5/월)으로 올린다 — docs/todo 참고.
          </p>
        </>
      )}
    </Card>
  );
}
