"use client";

import { Heading } from "@astryxdesign/core/Heading";
import { Selector } from "@astryxdesign/core/Selector";
import { TextInput } from "@astryxdesign/core/TextInput";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { Button } from "@astryxdesign/core/Button";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import Link from "next/link";
import { useEffect, useRef, useState, Fragment } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useUrlParams } from "./useUrlParams";
import ProgramCard from "@/components/ProgramCard";
import RegionMap from "@/components/RegionMap";
import CategoryIcon from "@/components/CategoryIcon";
import { ALL_CATEGORIES, categoryLabel } from "@/lib/constants";
import { AGENCIES, normalizeSido, regionLabel, NATIONWIDE, SIDO_LIST } from "@/lib/regions";
import AdGate from "@/components/AdGate";
import { LIST_AD_AFTER } from "@/lib/ad-policy";
import { CATEGORY_PAGES } from "@/lib/site";
import { homeFilterKey, HOME_PAGE_SIZE } from "@/lib/home-filter";
import { scrollToElementTop } from "@/lib/scroll";
import AudienceFilter from "@/components/AudienceFilter";
import { AUDIENCES, audiencesOf } from "@/lib/audience";
import type { ProgramStats } from "@/lib/stats";

type Program = React.ComponentProps<typeof ProgramCard>["data"];

/** 서버에서 미리 그린 첫 목록 — key 가 지금 조건과 같으면 다시 불러오지 않는다 */
export interface HomeInitial {
  key: string;
  records: Program[];
  next?: string;
  stats: ProgramStats | null;
  /** 최근 7일 새 공고·7일 안 마감 건수 — 첫 화면 오른쪽 "이번 주" 칸 */
  week?: { fresh: number; closing: number } | null;
}

/** 지역 저장 키 — 공공임대모아는 시·도 단위로 고른다 */
const REGION_KEY = "imdae.browse.region";

export default function HomeClient({ initial }: { initial?: HomeInitial }) {
  const { status } = useSession();
  const router = useRouter();
  // 주소 조건은 브라우저에서만 읽는다 — useSearchParams 는 정적 페이지의 HTML 에서 목록을 떼어 낸다 (app/useUrlParams.ts)
  const [params, setParams] = useUrlParams();
  const qs = params.toString();
  const [defaultRegion, setDefaultRegion] = useState("");
  const [ready, setReady] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [records, setRecords] = useState<Program[]>(initial?.records ?? []);
  const [loading, setLoading] = useState(!initial);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [next, setNext] = useState<string | undefined>(initial?.next);
  const initialUsed = useRef(!initial);
  const [search, setSearch] = useState(params.get("q") || "");
  const [stats, setStats] = useState<ProgramStats | null>(initial?.stats ?? null);
  // 검색을 실행하면 결과 영역으로 내려간다 (주소만 바뀌고 첫 화면 그대로라 "검색이 안 된 것처럼" 보이던 문제)
  const scrollToResults = useRef(false);
  const resultsRef = useRef<HTMLDivElement>(null);
  const explicitRegion = params.has("region") || params.get("all") === "1";
  const region = explicitRegion ? normalizeSido(params.get("region") || "") || "" : defaultRegion;
  const category = params.get("cat") || "전체";
  const agency = (params.get("agency") || "").toUpperCase();
  const query = params.get("q") || "";
  // 정렬 3종 — 마감임박순(기본) · 최신순 · 인기순(조회순). 2026-12-03 두 사이트 통일
  const sort = params.get("sort") || "deadline";
  const offset = String(Math.max(0, parseInt(params.get("offset") || "0", 10) || 0));

  useEffect(() => { setSearch(query); }, [query]);
  // 지도·지역 선택에 보여줄 지역별 공고 수 — 서버가 미리 준 값이 없을 때만 불러온다 (5분 캐시)
  useEffect(() => {
    if (stats) return;
    fetch("/api/stats").then(r => r.ok ? r.json() : null).then(d => { if (d && !d.error) setStats(d); }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps -- 처음 한 번만
  }, []);
  const regionCounts = stats ? (category === "전체" ? stats.byRegion : stats.byRegionByCategory[category] || {}) : undefined;
  const categoryTotal = stats ? (category === "전체" ? stats.total : stats.byCategory[category] || 0) : 0;
  const nationwideCount = regionCounts ? Math.max(0, Object.entries(regionCounts).filter(([k]) => normalizeSido(k) === NATIONWIDE).reduce((a, [, b]) => a + b, 0)) : 0;

  useEffect(() => {
    if (status === "loading") return;
    let cancelled = false;
    setReady(false);
    (async () => {
      let saved = "";
      try {
        // 로그인했든 아니든 "내 지역"은 브라우저에 둔다 — 회원 조건 저장 기능은 두지 않는다
        const local = JSON.parse(localStorage.getItem(REGION_KEY) || "null");
        if (local) saved = normalizeSido(local.region || "") || "";
      } catch { /* 저장된 지역이 없어도 목록은 뜬다 */ }
      if (!cancelled) { setDefaultRegion(saved); setReady(true); if (saved) setMapOpen(false); }
    })();
    return () => { cancelled = true; };
  }, [status]);

  useEffect(() => {
    // 저장된 지역을 읽는 동안에는 서버가 그린 첫 목록을 그대로 보여준다
    if (!ready && !explicitRegion) return;
    const filter = homeFilterKey({ category, query, sort, region, offset, agency });
    if (!initialUsed.current) {
      initialUsed.current = true;
      if (initial && filter === initial.key) return;   // 서버 목록과 같은 조건 → 다시 불러오지 않음
    }
    const controller = new AbortController();
    setLoading(true); setError(""); setRecords([]); setNext(undefined);
    fetch(`/api/programs?${filter}`, { signal: controller.signal })
      .then(async res => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || "load");
        return data;
      })
      .then(data => {
        setRecords(data.records || []); setNext(data.offset);
        if (scrollToResults.current) { scrollToResults.current = false; requestAnimationFrame(() => scrollToElementTop(resultsRef.current)); }
      })
      .catch(err => { if (err.name !== "AbortError") setError(err.message || "공고를 불러오지 못했어요. 잠시 후 다시 시도해 주세요."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- initial 은 처음 한 번만 쓴다
  }, [ready, explicitRegion, region, category, agency, query, sort, offset, retry]);

  function update(values: Record<string, string>, opts?: { scroll?: boolean }) {
    // 목록 위로 올라가야 하는 이동(검색·페이지)은 결과를 기다리지 않고 바로 움직인다
    if (opts?.scroll) {
      scrollToResults.current = true;
      requestAnimationFrame(() => scrollToElementTop(resultsRef.current));
    }
    const p = new URLSearchParams(qs);
    p.delete("offset");
    Object.entries(values).forEach(([k, v]) => v ? p.set(k, v) : p.delete(k));
    // router.push 는 popstate 를 쏘지 않는다 — 바뀐 주소를 바로 알려 다시 불러오게 한다
    setParams(p.toString());
    router.push(`/?${p.toString()}`, { scroll: false });
  }
  function selectRegion(value: string) {
    update({ region: value, all: "1" });
    try { localStorage.setItem(REGION_KEY, JSON.stringify({ region: value })); } catch { /* optional */ }
    setMapOpen(false);
  }

  const regionName = region ? regionLabel(region) : "전국";
  // 대상 계층 칩의 건수 — 지금 목록 기준 (제목·지원대상 낱말)
  const audienceOf = new Map(records.map((record) => [record.id, audiencesOf(record.fields.사업명, record.fields.지원대상)]));
  const audienceCounts: Record<string, number> = {};
  for (const audience of AUDIENCES) {
    audienceCounts[audience.id] = records.filter((record) => audienceOf.get(record.id)?.includes(audience.id)).length;
  }
  return <div className="home-shell">
    <section className="home-hero">
      <div className="hero-copy">
        <Heading level={1}>공공임대 공고,<br />보증금부터 자격까지.</Heading>
        <p>{stats ? <>지금 볼 수 있는 LH·SH·GH 공공임대 공고 <strong>{stats.total}건</strong>을 한곳에 모았어요.</> : "LH·SH·GH에 흩어진 공공임대 모집공고를 한곳에 모았어요."}</p>
        <form className="mt-6 flex items-center gap-2" onSubmit={e => {
          e.preventDefault();
          const q = search.trim();
          if (q === query) { scrollToElementTop(resultsRef.current); return; }
          update({ q }, {scroll: true});
        }}>
          <TextInput label="공고 검색" isLabelHidden type="search" size="lg" startIcon="search" width="100%" value={search} onChange={setSearch} placeholder="행복주택·국민임대·안양·청년 검색" enterKeyHint="search" />
          <Button type="submit" variant="primary" size="lg" label="검색" className="shrink-0" />
        </form>
        {query && !loading && !error && (
          <p className="search-result-hint" aria-live="polite">
            ‘{query}’ 검색 결과 <strong>{records.length}{next ? "+" : ""}건</strong>
            {records.length > 0
              ? <Button variant="ghost" size="sm" label="결과 보기 ↓" className="shrink-0" onClick={() => scrollToElementTop(resultsRef.current)} />
              : <Button variant="ghost" size="sm" label="검색어 지우기" className="shrink-0" onClick={() => update({ q: "" })} />}
          </p>
        )}
      </div>
      {/* 그림 대신 실제 숫자 — 올 때마다 달라지는 칸 */}
      <aside className="hero-week" aria-label="이번 주 소식">
        <Heading level={2}>이번 주</Heading>
        {initial?.week ? (
          <dl>
            <div><dt>새로 올라온 공고</dt><dd>{initial.week.fresh}건</dd></div>
            <div><dt>7일 안에 마감</dt><dd className={initial.week.closing ? "is-soon" : undefined}>{initial.week.closing}건</dd></div>
          </dl>
        ) : <p>새로 올라온 공고와 접수 마감이 가까운 공고를 모아 봤어요.</p>}
        <Link href="/open" className="week-link"><span className="week-link-long">지금 신청 가능한 공고 </span><span className="week-link-short">공고 전체 </span>보기</Link>
      </aside>
    </section>

    <section className="quick-categories" aria-label="공급 유형">
      {CATEGORY_PAGES.map((c, i) => { const n = stats ? (stats.byCategory[c.category] ?? 0) : null; return <Link key={c.slug} href={`/category/${c.slug}`} className={n === 0 ? "is-empty" : undefined} aria-label={n !== null ? `${c.label} ${n}건` : c.label}>
        <span className={`category-tile tile-${i}`}><CategoryIcon name={c.category} className="h-6 w-6" /></span><span>{c.label}{n !== null && <small className="category-count">{n}</small>}</span>
      </Link>; })}
    </section>

    <section className="explore-section" id="explore">
      <div className="section-heading"><div><Heading level={2}>어느 지역 공고를 찾으세요?</Heading></div></div>
      <div className="explore-grid">
        <aside className="region-panel">
          <div className="region-panel-heading"><Heading level={3}>지역으로 찾기</Heading><Button variant="ghost" size="sm" label="전국" className="shrink-0" onClick={() => selectRegion("")} /></div>
          <p>지도를 누르면 그 지역 공고를 먼저 보여 드려요.</p>
          <div className="region-selects"><Selector label="시·도 선택" isLabelHidden presentation="adaptive" width="100%" options={[{ value: "__all", label: "전국" }, ...SIDO_LIST.map(r => ({ value: r, label: `${regionLabel(r)}${regionCounts ? ` (${regionCounts[r] ?? 0})` : ""}` }))]} value={region || "__all"} onChange={v => selectRegion(!v || v === "__all" ? "" : v)} /></div>
          <Button variant="ghost" className="mobile-map-toggle" aria-expanded={mapOpen} aria-controls="region-map-panel" onClick={() => setMapOpen(!mapOpen)} label={mapOpen ? "지도 접기 −" : "지도에서 고르기 +"} />
          <div id="region-map-panel" className={`map-container ${mapOpen ? "map-open" : ""}`}><RegionMap selected={region} onSelect={selectRegion} counts={regionCounts} countsLoading={!stats}/></div>
          <div className="region-note"><span>⌖</span><div><strong>{region ? regionName : "어디에 있든, 놓치지 않게"}</strong><p>{region ? "전국 단위 공고도 함께 보여드려요." : "지역을 고르면 그 지역 공고를 먼저, 전국 공고를 뒤에 보여드려요."}{regionCounts && nationwideCount > 0 && <> 지도 숫자는 그 지역 공고이고, 전국 공고 {nationwideCount}건은 어느 지역에서나 함께 보여요.</>}</p></div></div>
          <Link href="/latest" className="save-region-link">새로 올라온 공고 보기 <span>→</span></Link>
        </aside>
        <div className="results-panel">
          <TabList value={category} onChange={v => update({ cat: v === "전체" ? "" : v })} hasDivider>{ALL_CATEGORIES.map(c => <Tab key={c.name} value={c.name} label={categoryLabel(c.name)} />)}</TabList>
          {/* 공사 필터 — 같은 유형이라도 LH·SH·GH 의 자격·일정이 다르다 */}
          <div className="agency-filter" role="group" aria-label="공사 선택">
            <Button variant={agency ? "ghost" : "secondary"} size="sm" label="전체 공사" className="shrink-0" onClick={() => update({ agency: "" })} />
            {AGENCIES.map(a => <Button key={a} variant={agency === a ? "secondary" : "ghost"} size="sm" label={a} className="shrink-0" onClick={() => update({ agency: a })} />)}
          </div>
          {/* 대상 계층 — 청년·신혼·고령자… 로 지금 목록을 거른다 (2026-12-04) */}
          <div className="mt-2">
            <AudienceFilter counts={audienceCounts} />
          </div>
          <div ref={resultsRef} className="results-toolbar" style={{ scrollMarginTop: 80 }}><div><strong>{regionName}</strong><span>{query ? `‘${query}’ 검색 결과` : `공고${!region && stats ? ` ${categoryTotal}건` : ""}`}</span>{region && !query && <small>{regionCounts ? `이 지역 공고 ${regionCounts[region] ?? 0}건 먼저, 전국 공고 ${nationwideCount}건 포함` : "이 지역 공고 먼저, 전국 공고 포함"}</small>}</div><Selector label="정렬 방식" isLabelHidden variant="ghost" size="sm" presentation="adaptive" options={[{ value: "deadline", label: "마감임박순" }, { value: "latest", label: "최신순" }, { value: "views", label: "인기순(조회순)" }]} value={sort} onChange={v => v && update({ sort: v })} /></div>
          <div aria-live="polite" aria-busy={loading}>
            {loading ? <div className="program-grid">{/* 한 쪽과 같은 수만큼 자리만 잡아 둔다 — 페이지를 넘기거나 뒤로 올 때 화면이 위로 튄다 */}{Array.from({ length: HOME_PAGE_SIZE }, (_, i) => <div className="program-skeleton" key={i}><i/><i/><i/><i/></div>)}</div> : error ? <Banner status="error" title="잠시 연결이 어려워요" description={error} endContent={<Button label="다시 불러오기" variant="secondary" className="shrink-0" onClick={() => setRetry(v => v + 1)} />} /> : records.length ? <div className="program-grid">{records.map((r, i) => <Fragment key={r.id}><div className="h-full" data-audience={(audienceOf.get(r.id) ?? []).join(",")}><ProgramCard data={r}/></div>{LIST_AD_AFTER.has(i) && i + 1 < records.length && records.length > 4 && <div className="col-span-full"><AdGate surface="grid" slot="list-feed" className="ad-banner-wrap ad-infeed"/></div>}</Fragment>)}</div> : <Card padding={8}><EmptyState headingLevel={3} title="조건에 맞는 공고가 아직 없어요" description={query ? `‘${query}’ 관련 공고는 아직 없어요. 다른 낱말로 찾아보세요.` : "검색어를 바꾸거나 지역·유형을 넓혀보세요."} actions={<div className="flex flex-wrap justify-center gap-2"><Button label="전체 공고 보기" variant="secondary" onClick={() => update({ region: "", all: "1", cat: "", q: "", agency: "" })} /></div>} /></Card>}
          </div>
          {!loading && !error && (offset !== "0" || next) && <div className="results-pagination"><Button label="← 이전" className="shrink-0" isDisabled={offset === "0"} onClick={() => update({ offset: String(Math.max(0, Number(offset) - HOME_PAGE_SIZE)) }, {scroll: true})} /><span>{Math.floor(Number(offset || 0) / HOME_PAGE_SIZE) + 1} 페이지</span><Button label="다음 →" className="shrink-0" isDisabled={!next} onClick={() => update({ offset: next || "" }, {scroll: true})} /></div>}
        </div>
      </div>
    </section>

    {/* 자주 찾는 것 — 첫 화면에서 한 번 더 이어 준다 */}
    <section className="home-pathways">
      <div className="section-heading"><div><Heading level={2}>자주 찾는 것</Heading></div><Link href="/community">청약 팁·경험 보기 →</Link></div>
      <div className="pathway-links">
        <Link href="/calculator/deposit"><span className="pathway-symbol">₩</span><div><Heading level={3}>보증금, 월세로 바꾸면?</Heading><p>전환 이율로 월세 절감액을 바로 계산해요.</p></div><span>↗</span></Link>
        <Link href="/calculator/eligibility"><span className="pathway-symbol">✓</span><div><Heading level={3}>내가 신청할 수 있는 유형은?</Heading><p>가구원수·소득·자산으로 행복주택·국민임대·영구임대를 확인해요.</p></div><span>↗</span></Link>
        <Link href="/category/permanent"><span className="pathway-symbol">▤</span><div><Heading level={3}>영구임대 준비서류</Heading><p>수급자·차상위가 챙겨야 할 서류와 순서를 모았어요.</p></div><span>↗</span></Link>
      </div>
    </section>
    <section className="home-alert"><div><Heading level={2}>새 공고와 마감 소식을 놓치지 마세요.</Heading><p>LH·SH·GH에 새로 올라온 공고와 접수 기한을 정리해 두었어요.</p></div><div className="flex flex-wrap gap-2"><Button label="새로 올라온 공고 →" href="/latest" /><Button label="청약 팁·경험 보기 →" variant="primary" href="/community" /></div></section>
  </div>;
}
