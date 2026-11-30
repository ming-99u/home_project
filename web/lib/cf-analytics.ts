/**
 * Cloudflare 지표 — /admin 의 "Cloudflare" 칸. GraphQL Analytics API 를 읽기 전용 토큰으로 부른다.
 *
 *   CLOUDFLARE_ANALYTICS_TOKEN  Account Analytics Read + mmooaa.com Zone Analytics Read (토큰 home-project-analytics-read)
 *
 * Worker 별 요청·오류·CPU 시간(오늘)과 도메인 전체 요청(최근 7일)을 보여 준다.
 * 무료 플랜 한도(요청 10만 건/일, CPU 10ms/요청)와 견줘서 유료로 올릴 때를 판단하려는 것.
 * 날짜는 Cloudflare 가 주는 UTC 날짜 그대로다(한국 시간 오전 9시에 하루가 바뀐다).
 */

export const CF_ACCOUNT_ID = "85f3233a755ca20261742bdf3a5302b6";
// mmiinngg.com 존 ID — mmooaa.com 으로 옮길 때 Cloudflare 대시보드의 mmooaa.com Zone ID 로 바꾼다
export const CF_ZONE_ID = "7394cd56dafb37ad8f61bf515f20989a";
/** Workers 무료 플랜 한도 */
export const FREE_DAILY_REQUESTS = 100_000;
export const FREE_CPU_MS = 10;

const GRAPHQL = "https://api.cloudflare.com/client/v4/graphql";
const CACHE_MS = 5 * 60_000;

export interface WorkerRow {
  dimensions: { date: string; scriptName: string; status: string };
  sum: { requests: number; errors: number };
  quantiles: { cpuTimeP50: number; cpuTimeP99: number };
}
export interface ZoneRow {
  dimensions: { date: string };
  sum: { requests: number; cachedRequests: number; pageViews: number; threats: number };
  uniq: { uniques: number };
}

export interface WorkerSummary {
  name: string;
  /** 사람이 읽는 이름 */
  label: string;
  today: { requests: number; errors: number; cpuP50Ms: number | null; cpuP99Ms: number | null; problems: Record<string, number> };
  week: { requests: number; errors: number };
}
export interface CfMetrics {
  fetchedAt: string;
  today: string;
  workers: WorkerSummary[];
  /** 오늘 모든 Worker 요청 합 — 무료 한도(하루 10만 건)는 계정 전체 기준 */
  todayRequests: number;
  zone: { daily: { date: string; requests: number; cached: number; pageViews: number; uniques: number; threats: number }[] };
}

const LABELS: Record<string, string> = {
  "home-project": "운영",
  "home-project-preview": "미리보기",
  __unknown__: "정적 파일·기타",
};

/** 순수 함수 — 응답 행을 화면용으로 묶는다 (tests/cf-analytics.test.cjs) */
export function summarize(rows: WorkerRow[], zoneRows: ZoneRow[], today: string, fetchedAt = new Date().toISOString()): CfMetrics {
  const by = new Map<string, WorkerSummary>();
  for (const r of rows) {
    const name = r.dimensions.scriptName;
    let w = by.get(name);
    if (!w) {
      w = { name, label: LABELS[name] ?? name, today: { requests: 0, errors: 0, cpuP50Ms: null, cpuP99Ms: null, problems: {} }, week: { requests: 0, errors: 0 } };
      by.set(name, w);
    }
    w.week.requests += r.sum.requests;
    w.week.errors += r.sum.errors;
    if (r.dimensions.date !== today) continue;
    w.today.requests += r.sum.requests;
    w.today.errors += r.sum.errors;
    const status = r.dimensions.status;
    if (status === "success") {
      // CPU 시간은 마이크로초로 온다. 정상 응답 묶음의 분위수를 쓴다
      w.today.cpuP50Ms = Math.round(r.quantiles.cpuTimeP50 / 100) / 10;
      w.today.cpuP99Ms = Math.round(r.quantiles.cpuTimeP99 / 100) / 10;
    } else {
      w.today.problems[status] = (w.today.problems[status] ?? 0) + r.sum.requests;
    }
  }
  const order = (n: string) => (n === "home-project" ? 0 : n === "home-project-preview" ? 1 : n === "__unknown__" ? 3 : 2);
  const workers = [...by.values()].sort((a, b) => order(a.name) - order(b.name) || b.week.requests - a.week.requests);
  return {
    fetchedAt,
    today,
    workers,
    todayRequests: workers.reduce((n, w) => n + w.today.requests, 0),
    zone: {
      daily: [...zoneRows]
        .sort((a, b) => a.dimensions.date.localeCompare(b.dimensions.date))
        .map((z) => ({ date: z.dimensions.date, requests: z.sum.requests, cached: z.sum.cachedRequests, pageViews: z.sum.pageViews, uniques: z.uniq.uniques, threats: z.sum.threats })),
    },
  };
}

/** 상태 이름 → 한국어 (정상 말고 눈여겨볼 것만) */
export const PROBLEM_LABEL: Record<string, string> = {
  exceededCpu: "CPU 시간 초과",
  exceededMemory: "메모리 초과",
  scriptThrewException: "코드 오류",
  internalError: "Cloudflare 내부 오류",
  clientDisconnected: "방문자가 먼저 끊음",
};

export type CfResult = { ok: true; metrics: CfMetrics } | { ok: false; reason: "not_configured" | "error"; message?: string };

let cache: { at: number; metrics: CfMetrics } | null = null;

async function gql<T>(token: string, query: string, variables: Record<string, string>): Promise<T> {
  const res = await fetch(GRAPHQL, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(8000),
  });
  const j = (await res.json()) as { data?: T; errors?: { message: string }[] | null };
  if (!res.ok || j.errors?.length || !j.data) throw new Error(j.errors?.[0]?.message ?? `Cloudflare 응답 ${res.status}`);
  return j.data;
}

export async function getCfMetrics(): Promise<CfResult> {
  const token = process.env.CLOUDFLARE_ANALYTICS_TOKEN?.trim();
  if (!token) return { ok: false, reason: "not_configured" };
  if (cache && Date.now() - cache.at < CACHE_MS) return { ok: true, metrics: cache.metrics };

  const now = new Date();
  const since = new Date(now.getTime() - 6 * 864e5);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  try {
    const [w, z] = await Promise.all([
      gql<{ viewer: { accounts: { workersInvocationsAdaptive: WorkerRow[] }[] } }>(
        token,
        `query($a:String!,$s:Time!,$u:Time!){viewer{accounts(filter:{accountTag:$a}){workersInvocationsAdaptive(limit:2000,filter:{datetime_geq:$s,datetime_leq:$u}){sum{requests errors} quantiles{cpuTimeP50 cpuTimeP99} dimensions{date scriptName status}}}}}`,
        { a: CF_ACCOUNT_ID, s: `${day(since)}T00:00:00Z`, u: now.toISOString() },
      ),
      gql<{ viewer: { zones: { httpRequests1dGroups: ZoneRow[] }[] } }>(
        token,
        `query($z:String!,$s:Date!,$u:Date!){viewer{zones(filter:{zoneTag:$z}){httpRequests1dGroups(limit:10,orderBy:[date_ASC],filter:{date_geq:$s,date_leq:$u}){sum{requests cachedRequests pageViews threats} uniq{uniques} dimensions{date}}}}}`,
        { z: CF_ZONE_ID, s: day(since), u: day(now) },
      ),
    ]);
    const metrics = summarize(w.viewer.accounts[0]?.workersInvocationsAdaptive ?? [], z.viewer.zones[0]?.httpRequests1dGroups ?? [], day(now));
    cache = { at: Date.now(), metrics };
    return { ok: true, metrics };
  } catch (e) {
    return { ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) };
  }
}
