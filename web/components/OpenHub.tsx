"use client";

/**
 * `/open` 목록 — 첫 화면 카드 수를 줄이고 **'더 보기'**로 이어 보여 준다 (2026-12-20 점검).
 *
 * 왜: `/open` 한 페이지 HTML 이 487KB(카드 47장)까지 커 모바일에서 느렸다. 카드마다 마크업이 약 8KB 라
 * 첫 화면에는 섹션별 12장만 그리고 나머지는 버튼을 누를 때 같은 데이터로 그린다. 검색엔진은 첫 장을,
 * 방문자는 '더 보기'로 전체를 본다. 섹션 제목·건수·설명·대상 계층 칩은 서버가 그린 HTML 그대로다.
 *
 * 대상 계층 칩(AudienceFilter)은 이제 DOM 숨김이 아니라 **부모가 상태를 들고 목록을 직접 거른다** —
 * 아직 안 그린 카드(첫 12장 뒤)에도 필터가 똑같이 적용되게 하려는 것이다.
 */
import { useEffect, useState } from "react";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import ProgramCard from "./ProgramCard";
import AdGate from "./AdGate";
import AudienceFilter from "./AudienceFilter";
import { AUDIENCES, audiencesOf } from "@/lib/audience";
import type { OpenHubRecord } from "@/lib/db";

type SectionKey = "soon" | "open" | "always";

export default function OpenHub({
  soon,
  open,
  always,
  audienceCounts,
  categories,
  showAds = true,
  initial = 12,
  step = 12,
}: {
  soon: OpenHubRecord[];
  open: OpenHubRecord[];
  always: OpenHubRecord[];
  audienceCounts: Record<string, number>;
  categories: { slug: string; label: string }[];
  /** 얇은 목록(isThinListing)이면 광고를 거둔다 — 예전 서버 페이지와 같은 규칙 */
  showAds?: boolean;
  /** 첫 HTML 에 그리는 카드 수(섹션마다) */
  initial?: number;
  /** '더 보기' 한 번에 더 그리는 카드 수 */
  step?: number;
}) {
  const [active, setActive] = useState<string | null>(null);
  const [shown, setShown] = useState<Record<SectionKey, number>>({ soon: initial, open: initial, always: initial });

  // 2026-12-30: 대상 칩을 주소(`?audience=youth`)에도 싣는다. 전에는 클라이언트 상태만이라
  //   "장애인 공고만 보여 줘" 같은 링크를 공유·인용할 수 없었고, 에이전트가 `?audience=` 로
  //   불러도 전체 목록을 받았다. 서버 HTML 은 전체 목록 그대로이고(검색엔진은 모두 읽는다),
  //   브라우저에서만 주소를 읽어 칩을 맞춘다 — 배포 때 만든 정적 HTML 이 바뀌지 않는다.
  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("audience");
    if (value && AUDIENCES.some((audience) => audience.id === value)) setActive(value);
  }, []);

  const audienceOf = new Map<string, string[]>();
  for (const list of [soon, open, always]) {
    for (const record of list) audienceOf.set(record.id, audiencesOf(record.fields.사업명, record.fields.지원대상));
  }
  const matches = (record: OpenHubRecord) => !active || (audienceOf.get(record.id) ?? []).includes(active);
  const soonList = soon.filter(matches);
  const openList = open.filter(matches);
  const alwaysList = always.filter(matches);

  function selectAudience(next: string | null) {
    setActive(next);
    setShown({ soon: initial, open: initial, always: initial });
    // 주소에도 반영 — 새로 고침·공유·뒤로 가기가 같은 화면을 보여 준다(히스토리는 쌓지 않는다)
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (next) url.searchParams.set("audience", next);
    else url.searchParams.delete("audience");
    window.history.replaceState(null, "", `${url.pathname}${url.search}${url.hash}`);
  }
  function showMore(section: SectionKey) {
    setShown((prev) => ({ ...prev, [section]: prev[section] + step }));
  }

  const card = (record: OpenHubRecord) => (
    <div key={record.id} className="h-full" data-audience={(audienceOf.get(record.id) ?? []).join(",")}>
      <ProgramCard data={record} />
    </div>
  );
  const more = (section: SectionKey, total: number) =>
    total > shown[section] ? (
      <div className="mt-4 flex justify-center">
        <Button
          variant="secondary"
          label={`더 보기 (${total - shown[section]}건)`}
          onClick={() => showMore(section)}
        />
      </div>
    ) : null;

  return (
    <>
      <div className="mt-4">
        <AudienceFilter counts={audienceCounts} active={active} onChange={selectAudience} />
      </div>
      {/* 유형 칩 — 휴대폰에서는 한 줄 가로 스크롤(2026-12-10: 필터 13줄이 첫 화면을 먹었다) */}
      <div className="mt-3 -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 whitespace-nowrap [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0">
        {categories.map((c) => (
          <Link
            key={c.slug}
            href={`/category/${c.slug}`}
            className="shrink-0 rounded-full border border-[var(--border)] px-3 py-1.5 text-[13px] text-[var(--text-muted)] hover:border-[var(--accent-border)] hover:text-[var(--accent-dark)]"
          >
            {c.label}
          </Link>
        ))}
      </div>

      <section className="mb-10" aria-labelledby="open-soon">
        <Heading level={2} id="open-soon" className="mb-1">
          마감임박 <span className="text-[var(--danger)]">{soonList.length}</span>
        </Heading>
        <Text as="p" display="block" color="secondary" className="mb-3">
          7일 안에 접수가 끝나는 공고예요. 서류 준비에 며칠 걸리니 가장 먼저 확인하세요.
        </Text>
        {soonList.length ? (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {soonList.slice(0, shown.soon).map(card)}
            </div>
            {more("soon", soonList.length)}
          </>
        ) : (
          <Card elevation="low" padding={6}>
            <Text as="p" display="block" justify="center" color="secondary">
              {active ? "이 대상에 맞는 마감임박 공고가 없어요." : "7일 안에 끝나는 공고가 없어요. 아래 접수 중 공고를 보세요."}
            </Text>
          </Card>
        )}
      </section>

      {showAds && soonList.length > 0 && openList.length > 0 && (
        <AdGate surface="grid" slot="list-feed" className="ad-banner-wrap ad-infeed mb-10" />
      )}

      <section className="mb-10" aria-labelledby="open-now">
        <Heading level={2} id="open-now" className="mb-1">
          접수 중 <span className="text-[var(--accent)]">{openList.length}</span>
        </Heading>
        <Text as="p" display="block" color="secondary" className="mb-3">
          지금 접수하고 있는 공고예요. 마감이 가까운 순으로 놓았어요.
        </Text>
        {openList.length ? (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{openList.slice(0, shown.open).map(card)}</div>
            {more("open", openList.length)}
          </>
        ) : (
          <Card elevation="low" padding={6}>
            <Text as="p" display="block" justify="center" color="secondary">
              {active ? (
                "이 대상에 맞는 접수 중 공고가 없어요."
              ) : (
                <>
                  접수 중인 공고가 아직 없어요. <Link href="/" className="underline">전체 공고 보기</Link>
                </>
              )}
            </Text>
          </Card>
        )}
      </section>

      <section className="mb-10" aria-labelledby="open-always">
        <Heading level={2} id="open-always" className="mb-1">
          상시·기간 확인 <span className="text-[var(--text-subtle)]">{alwaysList.length}</span>
        </Heading>
        <Text as="p" display="block" color="secondary" className="mb-3">
          상시 접수이거나 공고문의 기간 표기가 분명하지 않은 자료예요. 원문에서 접수 여부를 확인하세요.
        </Text>
        {alwaysList.length ? (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {alwaysList.slice(0, shown.always).map(card)}
            </div>
            {more("always", alwaysList.length)}
          </>
        ) : (
          <Card elevation="low" padding={6}>
            <Text as="p" display="block" justify="center" color="secondary">
              {active ? "이 대상에 맞는 상시 공고가 없어요." : "상시 접수 자료가 없어요."}
            </Text>
          </Card>
        )}
      </section>
    </>
  );
}

