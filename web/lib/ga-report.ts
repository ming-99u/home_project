/**
 * GA4 데이터 API — 운영자 화면(/admin/analytics)용 통계 조회. 서버 전용.
 *
 * 필요한 환경변수 (Vercel 운영·미리보기)
 *   GA_PROPERTY_ID           GA4 속성 ID (숫자, 관리 > 속성 설정)
 *   GA_SERVICE_ACCOUNT_JSON  서비스 계정 키 JSON (그대로 또는 base64) — Vercel 에서만 관리 (tools/env_sync.py VERCEL_ONLY)
 * GA 관리 > 속성 액세스 관리 에서 서비스 계정 이메일(client_email)에 '뷰어' 권한을 줘야 읽힌다.
 *
 * 외부 패키지 없이 node:crypto 로 서비스 계정 JWT 를 서명해 토큰을 받는다.
 * 같은 서버 인스턴스에서는 10분 동안 결과를 재사용한다 (GA API 할당량 보호).
 */
import { createSign } from "node:crypto";

const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const API = "https://analyticsdata.googleapis.com/v1beta";
const CACHE_MS = 10 * 60 * 1000;

type ServiceAccount = { client_email: string; private_key: string };

export type GaSummary = { activeUsers: number; sessions: number; pageViews: number; avgSessionSec: number };
export type GaReport = {
  fetchedAt: string;
  realtimeUsers: number | null;
  current: GaSummary; // 최근 7일
  previous: GaSummary; // 그 전 7일
  daily: { date: string; users: number; pageViews: number }[]; // 최근 28일
  topPages: { path: string; title: string; pageViews: number; users: number }[];
  channels: { channel: string; sessions: number }[];
  pageTypes: { type: string; pageViews: number }[] | null; // page_type 맞춤 측정기준이 등록 안 됐으면 null
};
export type GaResult =
  | { ok: true; report: GaReport }
  | { ok: false; reason: "not_configured"; missing: string[] }
  | { ok: false; reason: "error"; message: string; serviceEmail?: string };

function readServiceAccount(): ServiceAccount | null {
  const raw = process.env.GA_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  const text = raw.startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  let j: Partial<ServiceAccount>;
  try {
    j = JSON.parse(text);
  } catch {
    throw new Error("GA_SERVICE_ACCOUNT_JSON 값이 JSON 형식이 아니에요 — 서비스 계정 키 파일 내용을 통째로(또는 base64로) 넣어 주세요");
  }
  if (!j.client_email || !j.private_key) throw new Error("GA_SERVICE_ACCOUNT_JSON 에 client_email·private_key 가 없어요");
  return { client_email: j.client_email, private_key: j.private_key.replace(/\\n/g, "\n") };
}

const b64url = (s: string | Buffer) => Buffer.from(s).toString("base64url");

let tokenCache: { token: string; exp: number } | null = null;

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.exp - 60 > now) return tokenCache.token;
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const signer = createSign("RSA-SHA256");
  signer.update(`${head}.${claim}`);
  const jwt = `${head}.${claim}.${b64url(signer.sign(sa.private_key))}`;
  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: jwt }),
    cache: "no-store",
  });
  const j = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string; error?: string };
  if (!res.ok || !j.access_token) throw new Error(`토큰 발급 실패: ${j.error_description || j.error || res.status}`);
  tokenCache = { token: j.access_token, exp: now + (j.expires_in ?? 3600) };
  return j.access_token;
}

type Row = { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] };
type ReportResponse = { rows?: Row[] };

async function call<T>(token: string, path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API}/${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const j = await res.json();
  if (!res.ok) throw new Error(j?.error?.message || `GA API ${res.status}`);
  return j as T;
}

const num = (r: Row | undefined, i: number) => Number(r?.metricValues?.[i]?.value ?? 0);
const dim = (r: Row, i: number) => r.dimensionValues?.[i]?.value ?? "";

function summary(rows: Row[] | undefined, range: string): GaSummary {
  const r = rows?.find((x) => x.dimensionValues?.some((d) => d.value === range));
  return { activeUsers: num(r, 0), sessions: num(r, 1), pageViews: num(r, 2), avgSessionSec: num(r, 3) };
}

async function load(propertyId: string, sa: ServiceAccount): Promise<GaReport> {
  const token = await accessToken(sa);
  const prop = `properties/${propertyId}`;
  const last7 = { startDate: "7daysAgo", endDate: "today" };

  const batch = await call<{ reports: ReportResponse[] }>(token, `${prop}:batchRunReports`, {
    requests: [
      {
        dateRanges: [
          { ...last7, name: "current" },
          { startDate: "14daysAgo", endDate: "8daysAgo", name: "previous" },
        ],
        metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }, { name: "averageSessionDuration" }],
      },
      {
        dateRanges: [{ startDate: "27daysAgo", endDate: "today" }],
        dimensions: [{ name: "date" }],
        metrics: [{ name: "activeUsers" }, { name: "screenPageViews" }],
        orderBys: [{ dimension: { dimensionName: "date" } }],
      },
      {
        dateRanges: [last7],
        dimensions: [{ name: "pagePath" }, { name: "pageTitle" }],
        metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
        orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
        limit: 15,
      },
      {
        dateRanges: [last7],
        dimensions: [{ name: "sessionDefaultChannelGroup" }],
        metrics: [{ name: "sessions" }],
        orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
      },
    ],
  });
  const [sum, daily, pages, channels] = batch.reports;

  // 아래 둘은 실패해도 나머지는 보여 준다
  const realtime = await call<ReportResponse>(token, `${prop}:runRealtimeReport`, { metrics: [{ name: "activeUsers" }] })
    .then((r) => num(r.rows?.[0], 0))
    .catch(() => null);
  const pageTypes = await call<ReportResponse>(token, `${prop}:runReport`, {
    dateRanges: [last7],
    dimensions: [{ name: "customEvent:page_type" }],
    metrics: [{ name: "eventCount" }],
    dimensionFilter: { filter: { fieldName: "eventName", stringFilter: { value: "page_view" } } },
    orderBys: [{ metric: { metricName: "eventCount" }, desc: true }],
  })
    .then((r) => (r.rows ?? []).map((x) => ({ type: dim(x, 0) || "(없음)", pageViews: num(x, 0) })))
    .catch(() => null);

  return {
    fetchedAt: new Date().toISOString(),
    realtimeUsers: realtime,
    current: summary(sum.rows, "current"),
    previous: summary(sum.rows, "previous"),
    daily: (daily.rows ?? []).map((r) => ({ date: dim(r, 0), users: num(r, 0), pageViews: num(r, 1) })),
    topPages: (pages.rows ?? []).map((r) => ({ path: dim(r, 0), title: dim(r, 1), pageViews: num(r, 0), users: num(r, 1) })),
    channels: (channels.rows ?? []).map((r) => ({ channel: dim(r, 0), sessions: num(r, 0) })),
    pageTypes,
  };
}

let reportCache: { at: number; report: GaReport } | null = null;

export async function getGaReport(opts: { fresh?: boolean } = {}): Promise<GaResult> {
  const propertyId = process.env.GA_PROPERTY_ID?.trim();
  const missing = [!propertyId && "GA_PROPERTY_ID", !process.env.GA_SERVICE_ACCOUNT_JSON?.trim() && "GA_SERVICE_ACCOUNT_JSON"].filter(Boolean) as string[];
  if (missing.length) return { ok: false, reason: "not_configured", missing };

  if (!opts.fresh && reportCache && Date.now() - reportCache.at < CACHE_MS) return { ok: true, report: reportCache.report };

  let sa: ServiceAccount | null = null;
  try {
    sa = readServiceAccount();
    const report = await load(propertyId!, sa!);
    reportCache = { at: Date.now(), report };
    return { ok: true, report };
  } catch (e) {
    return { ok: false, reason: "error", message: e instanceof Error ? e.message : String(e), serviceEmail: sa?.client_email };
  }
}
