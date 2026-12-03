"use client";

/**
 * 상세 페이지 하단 — "공고문에서 바뀐 내용" · "같은 지역의 다른 공고" · "이런 공고도 있어요".
 *
 * 서버 HTML 에서 빼고 브라우저에서 그리는 이유 (2026-11-25)
 *  - 이 칸들은 조회 3~4번(같은 지역 80행 + 같은 분야 + 폴백 + 변경 이력)과 카드 4~8장을 더 쓰는,
 *    상세 페이지에서 가장 무거운 부분이었다. Workers 무료 플랜은 요청당 CPU 10ms 라
 *    그 무게 때문에 ISR 재생성이 실패한 글(142건 중 21건, 그중 10건은 25분 넘게)이 STALE 에 고정됐다.
 *    본문·한눈에 보기·자격 확인·FAQ 같은 SEO 본문은 서버 HTML 에 그대로 두고 탐색용 카드만 옮겼다.
 *  - 대신 페이지가 캐시에 고정돼 있어도 이 목록은 10분 캐시 API 에서 받으므로 늘 최신이다.
 *
 * 두 자리(변경 이력 / 추천 카드)에 따로 그리지만 요청은 한 번만 나간다 — 같은 주소의 약속을 모듈에서 재사용한다.
 */
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { useEffect, useState } from "react";
import ProgramCard from "./ProgramCard";
import ProgramChanges from "./ProgramChanges";
import type { ProgramChange, ProgramRecord } from "@/lib/db";

export interface DetailRelatedQuery {
  slug: string;
  /** 지금 보고 있는 글 제목 — 유사 공고 점수의 핵심 낱말 겹침에 쓴다(4개 사이트 공통 점수제) */
  title?: string;
  category?: string;
  /** 시도 (예: "서울") — 같은 지역 조회 기준 */
  region?: string;
  /** 시군구 (예: "관악구") — 있으면 그 시군구를 먼저 */
  district?: string;
  programId?: string;
}

interface Payload {
  same: ProgramRecord[];
  related: ProgramRecord[];
  changes: ProgramChange[];
}

const EMPTY: Payload = { same: [], related: [], changes: [] };

/** 같은 페이지에서 두 번 불러도 요청은 한 번 — 주소별 약속을 기억한다 */
const inflight = new Map<string, Promise<Payload>>();

function load(q: DetailRelatedQuery): Promise<Payload> {
  const params = new URLSearchParams({ slug: q.slug });
  if (q.title) params.set("title", q.title.slice(0, 120));
  if (q.category) params.set("cat", q.category);
  if (q.region) params.set("region", q.region);
  if (q.district) params.set("district", q.district);
  if (q.programId) params.set("id", q.programId);
  const url = `/api/post/related?${params.toString()}`;
  const hit = inflight.get(url);
  if (hit) return hit;
  const promise = fetch(url)
    .then((res) => (res.ok ? (res.json() as Promise<Payload>) : EMPTY))
    .then((json) => ({ ...EMPTY, ...json }))
    .catch(() => EMPTY);
  inflight.set(url, promise);
  return promise;
}

function useDetailRelated(q: DetailRelatedQuery): Payload | null {
  const [data, setData] = useState<Payload | null>(null);
  const { slug, title, category, region, district, programId } = q;
  useEffect(() => {
    let alive = true;
    void load({ slug, title, category, region, district, programId }).then((json) => {
      if (alive) setData(json);
    });
    return () => {
      alive = false;
    };
  }, [slug, title, category, region, district, programId]);
  return data;
}

/** 공고 원문이 바뀐 이력 — 예전에는 해설 아래, "신청 전에 같이 보면 좋아요" 위에 있었다 */
export function DetailChanges(props: DetailRelatedQuery) {
  const data = useDetailRelated(props);
  return <ProgramChanges changes={data?.changes ?? []} />;
}

interface ProgramsProps extends DetailRelatedQuery {
  /** 화면 제목용 지역 표기 (예: "서울 관악구") */
  regionLabel?: string;
  regionHref?: string | null;
  categoryHref?: string | null;
  categoryLabel?: string;
  color: string;
}

export default function DetailPrograms({
  slug,
  title,
  category,
  region,
  district,
  programId,
  regionLabel,
  regionHref,
  categoryHref,
  categoryLabel,
  color,
}: ProgramsProps) {
  const data = useDetailRelated({ slug, title, category, region, district, programId });
  if (!data) return null;
  const { same, related } = data;

  return (
    <>
      {same.length > 0 && (
        <section className="mt-8">
          <Heading level={2} className="mb-4">
            <span className="mr-2 w-1 h-4 rounded-full inline-block align-middle" style={{ backgroundColor: color }} />
            {regionLabel}에서 볼 수 있는 다른 공고
          </Heading>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {same.map((rec) => (
              <ProgramCard key={rec.id} data={rec as Parameters<typeof ProgramCard>[0]["data"]} />
            ))}
          </div>
          {regionHref && (
            <div className="mt-4 text-center">
              <Button href={regionHref} label={`${regionLabel} 자료 전체 보기 →`} />
            </div>
          )}
        </section>
      )}

      {related.length > 0 && (
        <section className="mt-8">
          <Heading level={2} className="mb-4">
            <span className="mr-2 w-1 h-4 rounded-full inline-block align-middle" style={{ backgroundColor: color }} />
            이런 자료도 있어요
          </Heading>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {related.map((rec) => (
              <ProgramCard key={rec.id} data={rec as Parameters<typeof ProgramCard>[0]["data"]} />
            ))}
          </div>
          {categoryHref && categoryLabel && (
            <div className="mt-4 text-center">
              <Button href={categoryHref} label={`${categoryLabel} 자료 전체 보기 →`} />
            </div>
          )}
        </section>
      )}
    </>
  );
}
