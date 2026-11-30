/**
 * 애드센스 수익·성과 — 운영자 화면(/admin/analytics)의 "애드센스 수익·성과" 칸. AdSense Management API v2 를
 * 읽기 전용(adsense.readonly)으로 부른다. 서버 전용. (방문 통계 GA4 는 lib/ga-report.ts — 이 파일과 따로 돈다)
 *
 * 필요한 값 — 실행 중 쓰는 비밀값이라 운영·미리보기 **Worker 시크릿**에 둔다 (make env-cf PROD=1 이 루트 .env 에서 올린다)
 *   ADSENSE_CLIENT_ID       Google Cloud > API 및 서비스 > 사용자 인증 정보 의 OAuth 2.0 클라이언트 ID
 *   ADSENSE_CLIENT_SECRET   같은 클라이언트의 보안 비밀
 *   ADSENSE_REFRESH_TOKEN   애드센스 계정 소유자(운영자 본인) 동의로 한 번 받은 refresh token
 * 선택
 *   ADSENSE_ACCOUNT_ID      accounts/pub-1234567890123456 — 없으면 NEXT_PUBLIC_ADSENSE_ID(ca-pub-…)로 찾고,
 *                           그것도 없으면 accounts.list 의 첫 계정을 쓴다
 *   ADSENSE_SITE_DOMAIN     사이트 필터에 쓸 도메인 (기본 edu.mmiinngg.com)
 *
 * 지표는 전부 "edu.mmiinngg.com" 사이트 기준이다 (filters=OWNED_SITE_DOMAIN_NAME==edu.mmiinngg.com).
 * CTR·페이지 RPM·CPC 는 기간끼리 더할 수 없는 비율·평균이라 합계에서 다시 계산한다
 * (CTR = 클릭/노출, RPM = 수익/페이지뷰×1000, CPC = 수익/클릭).
 * 값이 하나도 없으면(환경변수 미설정) 화면이 깨지지 않도록 { ok:false, reason:"not_configured", configured:false } 를 준다.
 * 같은 서버 인스턴스에서는 10분 동안 결과를 재사용한다 (AdSense API 할당량 보호).
 */

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API_BASE = "https://adsense.googleapis.com/v2";
const CACHE_MS = 10 * 60 * 1000;
const TREND_DAYS = 14;
const REQUEST_TIMEOUT_MS = 8000;

export const DEFAULT_SITE_DOMAIN = "edu.mmiinngg.com";
/** 기간끼리 더할 수 있는 지표 — 비율(RPM·CTR·CPC)은 이것들에서 계산한다 */
const BASE_METRICS = ["ESTIMATED_EARNINGS", "PAGE_VIEWS", "IMPRESSIONS", "CLICKS"];
/** 광고 단위·국가·기기 표 — 페이지뷰는 페이지 수준 차원에서만 의미가 있어 뺀다 */
const BREAKDOWN_METRICS = ["ESTIMATED_EARNINGS", "IMPRESSIONS", "CLICKS"];

export type AdMetrics = {
  /** 예상 수익 — 계정 통화(currencyOf) */
  earnings: number;
  pageViews: number;
  impressions: number;
  clicks: number;
  /** 클릭 / 노출 (0~1) */
  ctr: number;
  /** 1,000회당 수익 — 페이지뷰 기준. 페이지뷰가 없는 표(광고 단위·국가·기기)는 노출 기준 */
  rpm: number;
  /** 클릭 1회당 수익 */
  cpc: number;
};

export type AdDay = AdMetrics & { date: string };
export type AdRow = AdMetrics & { label: string };

export type AdSenseReport = {
  fetchedAt: string;
  /** 계정 통화 (ESTIMATED_EARNINGS 헤더의 currencyCode) */
  currency: string;
  domain: string;
  /** accounts/pub-… */
  account: string;
  /** 사이트 필터를 걸었는지 — API 가 거부하면 계정 전체 숫자로 대신한다 */
  siteFiltered: boolean;
  periods: { today: AdMetrics; yesterday: AdMetrics; last7: AdMetrics; last30: AdMetrics };
  /** 최근 14일 (자료 없는 날은 0) */
  trend: AdDay[];
  adUnits: AdRow[];
  countries: AdRow[];
  platforms: AdRow[];
};

export type AdSenseResult =
  | { ok: true; report: AdSenseReport }
  | { ok: false; reason: "not_configured"; configured: false; missing: string[] }
  | { ok: false; reason: "error"; message: string };

// ── AdSense Management API v2 응답 모양 ─────────────────────────────────────────
export type ApiCell = { value?: string };
export type ApiRow = { cells?: ApiCell[] };
export type ApiHeader = { name?: string; type?: string; currencyCode?: string };
export type ApiReport = {
  headers?: ApiHeader[];
  rows?: ApiRow[];
  totals?: ApiRow;
  endDate?: { year?: number; month?: number; day?: number };
  totalMatchedRows?: string;
};

// ── 순수 함수 (tests/adsense-report.test.cjs 가 검사한다) ───────────────────────
const num = (v: string | undefined) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** 0 이나 음수로 나누지 않게 — 비율·평균 계산의 공통 마무리 */
function rates(m: Omit<AdMetrics, "ctr" | "rpm" | "cpc">): AdMetrics {
  const perView = m.pageViews > 0 ? m.pageViews : m.impressions;
  return {
    ...m,
    ctr: m.impressions > 0 ? m.clicks / m.impressions : 0,
    rpm: perView > 0 ? (m.earnings / perView) * 1000 : 0,
    cpc: m.clicks > 0 ? m.earnings / m.clicks : 0,
  };
}

export function zeroMetrics(): AdMetrics {
  return rates({ earnings: 0, pageViews: 0, impressions: 0, clicks: 0 });
}

/** 헤더 이름을 키로 쓰는 행 객체 — API 는 차원·지표를 headers 순서의 cells 로 준다 */
export function cellObjects(report: ApiReport | undefined): Record<string, string>[] {
  const names = (report?.headers ?? []).map((h) => h.name ?? "");
  return (report?.rows ?? []).map((row) => {
    const o: Record<string, string> = {};
    names.forEach((name, i) => {
      o[name] = row.cells?.[i]?.value ?? "";
    });
    return o;
  });
}

/** 한 행(합계 행 포함)의 수치 → 지표. 없는 지표는 0 */
export function metricsOf(cell: Record<string, string>): AdMetrics {
  return rates({
    earnings: num(cell.ESTIMATED_EARNINGS),
    pageViews: num(cell.PAGE_VIEWS),
    impressions: num(cell.IMPRESSIONS),
    clicks: num(cell.CLICKS),
  });
}

/** 기간 합계 — 수치는 더하고 비율·평균은 합계에서 다시 계산한다 (비율을 더하면 틀린다) */
export function sumMetrics(list: AdMetrics[]): AdMetrics {
  return rates(
    list.reduce(
      (a, m) => ({ earnings: a.earnings + m.earnings, pageViews: a.pageViews + m.pageViews, impressions: a.impressions + m.impressions, clicks: a.clicks + m.clicks }),
      { earnings: 0, pageViews: 0, impressions: 0, clicks: 0 },
    ),
  );
}

/** Date(연·월·일) → "YYYY-MM-DD". 값이 모자라면 빈 문자열 */
export function isoDate(d: { year?: number; month?: number; day?: number } | undefined): string {
  if (!d?.year || !d.month || !d.day) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.year}-${pad(d.month)}-${pad(d.day)}`;
}

/** "YYYY-MM-DD" 에서 며칠 앞뒤로 (UTC 기준 날짜 산수 — 시간대에 흔들리지 않게) */
export function shiftDate(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + days));
  return t.toISOString().slice(0, 10);
}

/** 사이트 필터 식 — URLSearchParams 가 == 를 %3D%3D 로 인코딩한다 (API 는 인코딩된 연산자를 받는다) */
export function siteFilter(domain: string): string {
  return `OWNED_SITE_DOMAIN_NAME==${domain}`;
}

/** 끝나는 날 기준 n일을 하루도 빠짐없이 — 자료 없는 날은 0 (막대가 어긋나지 않게) */
export function fillDays(days: AdDay[], end: string, n: number): AdDay[] {
  const byDate = new Map(days.map((d) => [d.date, d]));
  const out: AdDay[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const date = shiftDate(end, -i);
    out.push(byDate.get(date) ?? { date, ...zeroMetrics() });
  }
  return out;
}

function currencyOf(report: ApiReport | undefined): string {
  return (report?.headers ?? []).find((h) => h.name === "ESTIMATED_EARNINGS")?.currencyCode?.trim() || "USD";
}

function breakdown(report: ApiReport | undefined, dim: string, limit: number): AdRow[] {
  return cellObjects(report)
    .map((c) => ({ label: c[dim]?.trim() || "(기타)", ...metricsOf(c) }))
    .sort((a, b) => b.earnings - a.earnings || b.impressions - a.impressions)
    .slice(0, limit);
}

export function buildReport(input: {
  daily: ApiReport;
  adUnits: ApiReport;
  countries: ApiReport;
  platforms: ApiReport;
  account: string;
  domain: string;
  siteFiltered: boolean;
  fetchedAt?: string;
}): AdSenseReport {
  const days = cellObjects(input.daily)
    .map((c) => ({ date: c.DATE ?? "", ...metricsOf(c) }))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.date))
    .sort((a, b) => a.date.localeCompare(b.date));
  // 계정 시간대의 "오늘" 은 API 가 돌려준 기간 끝날이다 (서버 시간대와 다를 수 있다)
  const end = isoDate(input.daily.endDate) || days[days.length - 1]?.date || "";
  const byDate = new Map(days.map((d) => [d.date, d]));
  const weekAgo = end ? shiftDate(end, -6) : "";
  const monthAgo = end ? shiftDate(end, -29) : "";
  const in30 = end ? days.filter((d) => d.date >= monthAgo && d.date <= end) : days;

  return {
    fetchedAt: input.fetchedAt ?? new Date().toISOString(),
    currency: currencyOf(input.daily),
    domain: input.domain,
    account: input.account,
    siteFiltered: input.siteFiltered,
    periods: {
      today: (end && byDate.get(end)) || zeroMetrics(),
      yesterday: (end && byDate.get(shiftDate(end, -1))) || zeroMetrics(),
      last7: sumMetrics(end ? days.filter((d) => d.date >= weekAgo && d.date <= end) : days),
      last30: sumMetrics(in30),
    },
    trend: end ? fillDays(days, end, TREND_DAYS) : [],
    adUnits: breakdown(input.adUnits, "AD_UNIT_NAME", 10),
    countries: breakdown(input.countries, "COUNTRY_NAME", 8),
    platforms: breakdown(input.platforms, "PLATFORM_TYPE_NAME", 6),
  };
}

// ── 실행 (OAuth refresh token → API) ───────────────────────────────────────────
type Config = { clientId: string; clientSecret: string; refreshToken: string };

function readConfig(): { cfg: Config | null; missing: string[] } {
  const clientId = process.env.ADSENSE_CLIENT_ID?.trim() ?? "";
  const clientSecret = process.env.ADSENSE_CLIENT_SECRET?.trim() ?? "";
  const refreshToken = process.env.ADSENSE_REFRESH_TOKEN?.trim() ?? "";
  const missing = [
    !clientId && "ADSENSE_CLIENT_ID",
    !clientSecret && "ADSENSE_CLIENT_SECRET",
    !refreshToken && "ADSENSE_REFRESH_TOKEN",
  ].filter(Boolean) as string[];
  return { cfg: missing.length ? null : { clientId, clientSecret, refreshToken }, missing };
}

/** ADSENSE_ACCOUNT_ID → NEXT_PUBLIC_ADSENSE_ID(ca-pub-…) 순서로 계정 이름(accounts/pub-…)을 만든다 */
export function accountFromEnv(env: { accountId?: string; pubId?: string }): string | null {
  const id = env.accountId?.trim();
  if (id) return id.startsWith("accounts/") ? id : `accounts/${id}`;
  const pub = env.pubId?.trim().match(/pub-\d+/)?.[0];
  return pub ? `accounts/${pub}` : null;
}

let tokenCache: { token: string; exp: number } | null = null;

async function accessToken(cfg: Config): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.exp - 60 > now) return tokenCache.token;
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: cfg.clientId,
      client_secret: cfg.clientSecret,
      refresh_token: cfg.refreshToken,
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const j = (await res.json()) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !j.access_token) {
    if (j.error === "invalid_grant") {
      throw new Error("애드센스 리프레시 토큰이 만료됐거나 폐기됐어요(invalid_grant). ADSENSE_REFRESH_TOKEN 을 다시 발급해 주세요.");
    }
    if (j.error === "invalid_client") {
      throw new Error("애드센스 클라이언트 ID·보안 비밀을 Google 이 거부했어요(invalid_client). ADSENSE_CLIENT_ID·ADSENSE_CLIENT_SECRET 을 확인해 주세요.");
    }
    throw new Error(`애드센스 토큰 발급 실패: ${j.error_description || j.error || res.status}`);
  }
  tokenCache = { token: j.access_token, exp: now + (j.expires_in ?? 3600) };
  return j.access_token;
}

async function apiGet<T>(token: string, path: string, query: Record<string, string | string[]> = {}): Promise<T> {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) for (const one of Array.isArray(v) ? v : [v]) q.append(k, one);
  const qs = q.toString();
  const res = await fetch(`${API_BASE}${path}${qs ? `?${qs}` : ""}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const text = await res.text();
  let j: unknown = {};
  try {
    j = text ? JSON.parse(text) : {};
  } catch {
    throw new Error(`애드센스 응답을 읽지 못했어요 (${res.status})`);
  }
  if (!res.ok) {
    const message = (j as { error?: { message?: string } })?.error?.message;
    throw new Error(message || `애드센스 API ${res.status}`);
  }
  return j as T;
}

async function resolveAccount(token: string): Promise<string> {
  const fromEnv = accountFromEnv({
    accountId: process.env.ADSENSE_ACCOUNT_ID,
    pubId: process.env.NEXT_PUBLIC_ADSENSE_ID,
  });
  if (fromEnv) return fromEnv;
  const j = await apiGet<{ accounts?: { name?: string }[] }>(token, "/accounts");
  const first = j.accounts?.[0]?.name?.trim();
  if (!first) throw new Error("애드센스 계정을 찾지 못했어요 — ADSENSE_ACCOUNT_ID(accounts/pub-…)를 넣어 주세요.");
  return first;
}

/** 최근 30일 기준 보고서 한 장 */
function generate(token: string, account: string, opts: { dimensions?: string[]; metrics: string[]; filters?: string[]; orderBy?: string[]; limit?: number }) {
  return apiGet<ApiReport>(token, `/${account}/reports:generate`, {
    dateRange: "LAST_30_DAYS",
    dimensions: opts.dimensions ?? [],
    metrics: opts.metrics,
    filters: opts.filters ?? [],
    orderBy: opts.orderBy ?? [],
    limit: String(opts.limit ?? 100),
    languageCode: "ko",
  });
}

let reportCache: { at: number; report: AdSenseReport } | null = null;

export async function getAdsenseReport(opts: { fresh?: boolean } = {}): Promise<AdSenseResult> {
  const { cfg, missing } = readConfig();
  if (!cfg) return { ok: false, reason: "not_configured", configured: false, missing };
  if (!opts.fresh && reportCache && Date.now() - reportCache.at < CACHE_MS) return { ok: true, report: reportCache.report };

  const domain = process.env.ADSENSE_SITE_DOMAIN?.trim() || DEFAULT_SITE_DOMAIN;
  try {
    const token = await accessToken(cfg);
    const account = await resolveAccount(token);
    const load = (filters: string[]) =>
      Promise.all([
        generate(token, account, { dimensions: ["DATE"], metrics: BASE_METRICS, filters, orderBy: ["+DATE"], limit: 31 }),
        generate(token, account, { dimensions: ["AD_UNIT_NAME"], metrics: BREAKDOWN_METRICS, filters, orderBy: ["-ESTIMATED_EARNINGS"], limit: 10 }),
        generate(token, account, { dimensions: ["COUNTRY_NAME"], metrics: BREAKDOWN_METRICS, filters, orderBy: ["-ESTIMATED_EARNINGS"], limit: 8 }),
        generate(token, account, { dimensions: ["PLATFORM_TYPE_NAME"], metrics: BREAKDOWN_METRICS, filters, orderBy: ["-ESTIMATED_EARNINGS"], limit: 6 }),
      ]);

    let siteFiltered = true;
    const reports = await load([siteFilter(domain)]).catch(async (e: unknown) => {
      // 그 사이트가 애드센스에 등록돼 있지 않거나 필터를 못 쓰는 계정이면 계정 전체로 한 번 더 (화면에 알린다)
      if (!/filter/i.test(e instanceof Error ? e.message : String(e))) throw e;
      siteFiltered = false;
      return load([]);
    });
    const [daily, adUnits, countries, platforms] = reports;
    const report = buildReport({ daily, adUnits, countries, platforms, account, domain, siteFiltered });
    reportCache = { at: Date.now(), report };
    return { ok: true, report };
  } catch (e) {
    return { ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) };
  }
}

