"use client";

/**
 * 지역 허브(`/region/[sido]`)의 목록 — **분야 탭(`?cat=`)으로 정해지는 부분**만 브라우저가 고른다.
 *
 * 왜: 이 페이지가 `searchParams.cat` 을 서버에서 읽으면 요청마다 SSR 이 되어 Workers 무료 플랜 CPU 10ms 를
 * 넘겼다(503 error code 1102, docs/isr-cache.md). 이제 서버는 분야와 무관한 목록(그 지역 전체, 최대 50건)을
 * 배포 때 한 번 그려 두고, 브라우저가 주소의 `?cat=` 을 읽어 걸러 낸다 — 홈의 `?cat=`·`?q=` 와 같은 방식
 * (app/useUrlParams.ts: 정적 HTML 에서 목록을 떼어 내지 않으려고 `useSearchParams` 대신 주소를 직접 읽는다).
 *
 * 목록이 50건을 넘는 지역은 없다(2026-12-03 서울 21건). 넘게 되면 서버 조회 한도를 올리면 된다.
 */
import { Fragment } from "react";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Text } from "@astryxdesign/core/Text";
import { usePathname, useRouter } from "next/navigation";
import ProgramCard from "@/components/ProgramCard";
import RegionCategoryTabs from "@/components/RegionCategoryTabs";
import AdGate from "@/components/AdGate";
import NoAds from "@/components/NoAds";
import { useUrlParams } from "@/app/useUrlParams";
import { LIST_AD_AFTER, isThinListing } from "@/lib/ad-policy";
import { CATEGORIES } from "@/lib/constants";
import type { ProgramRecord } from "@/lib/db";

export default function RegionProgramList({
  sido,
  programs,
  counts,
  emptyTitle,
}: {
  sido: string;
  /** 분야와 무관한 그 지역 전체 목록(서버가 배포 때 그린 것) */
  programs: ProgramRecord[];
  counts: Record<string, number>;
  emptyTitle: string;
}) {
  // 주소 조건은 브라우저에서만 읽는다 — 서버·첫 하이드레이션은 "전체"로 같은 결과
  const [params, setParams] = useUrlParams();
  const router = useRouter();
  const pathname = usePathname();
  const cat = params.get("cat") ?? "";
  const activeCat = (CATEGORIES as readonly string[]).includes(cat) ? cat : "전체";

  const visible = activeCat === "전체"
    ? programs
    : programs.filter((rec) => rec.fields["카테고리"] === activeCat);

  const select = (next: string) => {
    const query = next === "전체" ? "" : `?cat=${encodeURIComponent(next)}`;
    // router.push 는 popstate 를 쏘지 않는다 — 바뀐 주소를 바로 알려 다시 그리게 한다
    setParams(query.replace(/^\?/, ""));
    router.push(`${pathname}${query}`, { scroll: false });
  };

  return (
    <>
      {/* 보이는 목록이 얇으면 광고를 거둔다 (lib/ad-policy.ts) */}
      {isThinListing(visible.length) && <NoAds />}

      {/* 카테고리 탭 */}
      <div className="mb-6">
        <RegionCategoryTabs activeCat={activeCat} counts={counts} onSelect={select} />
      </div>

      {/* 결과 수 */}
      <Text as="p" display="block" color="secondary" className="mb-4">
        {activeCat === "전체" ? `${sido} 전체` : `${sido} · ${activeCat}`} {visible.length}건
      </Text>

      {/* 카드 그리드 */}
      {visible.length === 0 ? (
        <EmptyState
          headingLevel={2}
          title={emptyTitle}
          actions={<Button href={`/region/${encodeURIComponent(sido)}`} label="전체 보기" />}
        />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {visible.map((rec, i) => (
            <Fragment key={rec.id}>
              <ProgramCard data={rec as Parameters<typeof ProgramCard>[0]["data"]} />
              {/* 4번째·12번째 카드 뒤 — 목록 흐름의 쉼표 (LIST_AD_AFTER) */}
              {LIST_AD_AFTER.has(i) && (
                <div className="col-span-full">
                  <AdGate surface="grid" slot="list-feed" className="ad-banner-wrap ad-infeed" />
                </div>
              )}
            </Fragment>
          ))}
        </div>
      )}
    </>
  );
}
