/**
 * 서식 다운로드 안내 페이지 — `/post/[slug]/download?i=0`
 *
 * 상세 페이지의 `다운로드 ↗` 가 이 페이지를 새 창으로 연다. 공사 파일 주소로 바로 보내던 것을
 * 한 번 거쳐 가게 만든 이유는 두 가지다.
 *  - 서식이 어느 사업·어떤 파일인지, 함께 준비할 서류와 놓치기 쉬운 점을 파일 받기 전에 보여 준다
 *  - 받는 사람에게 광고가 노출되는 자리를 우리 사이트 안에 둔다 (정부 사이트에는 광고를 넣을 수 없다)
 *
 * 보안: 쿼리로 주소(url=...)를 받지 않는다. 주소를 받으면 우리 주소로 아무 데나 보내는 오픈 리다이렉트가 된다.
 * 글(slug)과 서식 번호(i)만 받고, 실제 파일 주소는 DB `home_programs.guide.forms[i]` 에서 찾아 https 인지 확인한다.
 * (home_blog_posts 에는 guide 가 없어 서식도 없다 — 상세 페이지와 같은 home_programs 행에서 읽는다)
 *
 * 애드센스: 파일 버튼만 있는 빈 화면은 도어웨이 페이지가 된다. 사업 안내·준비 서류·주의할 점을 함께 두고,
 * 버튼과 광고 사이는 넉넉히 띄운다(my-8). 검색 결과에는 내보내지 않는다(noindex, follow).
 * 2026-11-30: 광고가 위에 있으면 `공식 문서 다운받기` 버튼이 첫 화면 아래로 밀렸다 —
 * 제목 카드·다운로드 카드를 먼저 두고 광고 두 개는 그 아래(첫 번째는 다운로드 카드 다음,
 * 두 번째는 마무리 카드 앞)로 내렸다.
 * 2026-12-03: `?i=` 을 서버에서 읽어 요청마다 SSR 되던 화면(Workers 무료 CPU 10ms 초과 → 503/1102)을
 * 정적으로 바꿨다. 서식 번호로 정해지는 조각(형식 배지·제목·다운로드 카드·서식 정보 두 줄·다른 서식 목록)만
 * `components/FormDownloadParts.tsx` 가 브라우저에서 고른다. 경위: docs/isr-cache.md
 */
import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { cache } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import AdGate from "@/components/AdGate";
import TrustBox from "@/components/TrustBox";
import { CATEGORY_COLORS, categoryLabel } from "@/lib/constants";
import { findProgramForDetail, isExpired, listSitemapPrograms, listOpenProgramsByCategory } from "@/lib/db";
import { kstDate } from "@/lib/deadline";
import { resolveDetailBlocks } from "@/lib/detail-blocks";
import { pickForm } from "@/lib/form-download";
import {
  FormDownloadCard,
  FormFactsRows,
  FormKindBadge,
  FormNameHeading,
  OtherFormsCard,
} from "@/components/FormDownloadParts";
import { agencyLabel, contactText, sourceLabel } from "@/lib/program-contact";
import { parseGuide } from "@/lib/program-guide";
import { categoryPageByCategory, plainText } from "@/lib/site";

// 상세 페이지와 같은 기준 — 배포 때 만든 HTML 을 그대로 보낸다(시간 갱신 없음, docs/isr-cache.md).
// 공고·서식 목록은 하루 한 번(수집) 갱신되고 재배포에서 새로 만들어진다.
export const revalidate = false;

/**
 * 배포 때 서식 다운로드 안내도 미리 그려 둔다 — 첫 방문 요청에서 그리면 Workers 무료 CPU 10ms 를 넘겨
 * 503(1102)이 날 수 있다(상세 페이지의 generateStaticParams 와 같은 이유). 서식이 없는 글은 404 로 남고
 * (예전과 같은 응답), 배포 뒤 새로 들어온 글은 요청 때 그려진다. 빌드 때 DB 를 못 읽으면 미리 그리기를 건너뛴다.
 */
export async function generateStaticParams() {
  const rows = await listSitemapPrograms().catch(() => []);
  return rows.filter((row) => !!row.slug).slice(0, 400).map((row) => ({ slug: row.slug }));
}

/** 화면에서 보여 줄 만큼만 자른 한 줄 — 원문 문장을 새로 쓰지 않는다 */
function clip(text: string | null | undefined, max: number): string {
  const t = plainText(text ?? "");
  return t.length > max ? `${t.slice(0, max - 1).trim()}…` : t;
}

/**
 * generateMetadata 와 본문이 같은 요청에서 두 번 읽는다 — cache 로 DB 조회를 한 번만 한다.
 * slug 를 못 찾거나 쓸 수 있는 서식이 하나도 없으면 null → 페이지는 notFound().
 */
const loadDownload = cache(async (rawSlug: string) => {
  // 주소에 잘못된 % 인코딩이 섞이면 decodeURIComponent 가 던진다 — 500 대신 없는 글로 본다
  let slug: string;
  try {
    slug = decodeURIComponent(rawSlug);
  } catch {
    return null;
  }
  // 상세 페이지와 같은 공개 범위(published·draft·expired). 마감된 글도 서식은 참고용으로 남긴다.
  const program = await findProgramForDetail(slug).catch(() => null);
  if (!program) return null;
  const guide = parseGuide(program.guide);
  const forms = guide?.forms;
  if (!pickForm(forms, 0)) return null;
  return { program, guide, forms: forms ?? [], slug: program.slug ?? slug };
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const data = await loadDownload(slug);
  // 없는 글·서식 — 404 화면(noindex)이 뜬다. 메타데이터만 먼저 요청되는 경우에도 색인되지 않게 둔다
  if (!data) return { title: "서식을 찾을 수 없어요", robots: { index: false, follow: true } };
  const { program } = data;
  return {
    // 서식 이름은 주소(`?i=`)에 따라 달라진다 — 서버가 만드는 제목은 자료 단위까지만 적는다(색인 제외 화면)
    title: `${program.name} 서식 다운로드`,
    description: `${program.name} 신청에 쓰는 서식 파일을 공식 사이트에서 다운로드하는 방법과 함께 준비할 서류, 놓치기 쉬운 점을 안내합니다.`,
    // 같은 내용이 상세 페이지에 이어지는 화면이라 검색 결과에서 중복으로 잡히지 않게 한다.
    // follow 는 남긴다 — 상세·출처로 가는 링크는 따라가게.
    robots: { index: false, follow: true },
  };
}

export default async function FormDownloadPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const data = await loadDownload(slug);
  if (!data) notFound();

  const { program, guide, forms, slug: postSlug } = data;
  const detailHref = `/post/${encodeURIComponent(postSlug)}`;
  const color = CATEGORY_COLORS[program.category ?? ""] || "#64748b";
  const catPage = categoryPageByCategory(program.category ?? "");
  const source = sourceLabel(program.source);
  const agency = agencyLabel(program.provider_name, program.managing_agency);
  const contact = program.contact ? contactText(program.contact) : undefined;
  // 확인일 — 상세 페이지와 같은 기준(2차 가공 refined_at → 수집 collected_at)을 한국 날짜로.
  // collected_at 만 앞 10자를 쓰면 ① 다시 가공만 한 글은 날짜가 멈추고 ② UTC 라 06:30 KST 수집분이 전날로 보인다(2026-12-11).
  const checkedAt = kstDate(program.refined_at ?? program.collected_at ?? program.source_updated_at) ?? "";
  const expired = isExpired(program.status);
  // 함정·서류는 상세 페이지와 같은 규칙으로 채운다 — guide 가 비어 있어도 원문(체크리스트·요약)에서 뽑은 값이 있으면 쓴다
  const detail = resolveDetailBlocks(program, guide);
  const docs = detail.docs.slice(0, 6);
  const pitfalls = detail.pitfalls.slice(0, 3);
  const summary = clip(program.summary, 400);
  // 같은 유형의 모집 중 공고 — 파일을 받은 사람이 다음 후보로 바로 갈 수 있게 (같은 지역을 먼저)
  const sameType = program.category
    ? Object.values(await listOpenProgramsByCategory([program.category], 5).catch(() => ({})))
        .flat()
        .filter((candidate) => candidate.fields.슬러그 && candidate.fields.슬러그 !== postSlug)
        .sort((a, b) => {
          const mine = a.fields.시도 === program.region ? 0 : 1;
          const other = b.fields.시도 === program.region ? 0 : 1;
          return mine - other;
        })
        .slice(0, 4)
    : [];

  // 첫 두 줄(서식 파일·파일 형식)은 서식 번호에 따라 달라진다 — 브라우저가 고르는 FormFactsRows 가 그린다
  const facts: { label: string; value: string }[] = [
    { label: "자료", value: program.name },
    ...(source ? [{ label: "출처", value: source }] : []),
    ...(agency && agency !== source ? [{ label: "담당", value: agency }] : []),
    ...(contact ? [{ label: "문의", value: contact }] : []),
    ...(checkedAt ? [{ label: "확인일", value: checkedAt }] : []),
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <div className="max-w-5xl mx-auto px-4 py-8">
        <div className="mx-auto max-w-3xl">
          {/* 경로 — 현재 위치(서식 다운로드)까지 4단계. 2026-11-30 부터 사업명은 상세로 가는 링크이고,
              휴대폰에서도 줄이 바뀌지 않게 사업명만 말줄임한다 (globals.css .dl-crumbs). */}
          <Breadcrumbs label="현재 위치" separator="›" variant="supporting" className="dl-crumbs">
            <BreadcrumbItem href="/">홈</BreadcrumbItem>
            {program.category && (
              <BreadcrumbItem href={catPage ? `/category/${catPage.slug}` : `/?cat=${encodeURIComponent(program.category)}&all=1`}>
                {categoryLabel(program.category)}
              </BreadcrumbItem>
            )}
            <BreadcrumbItem href={detailHref}>{program.name}</BreadcrumbItem>
            <BreadcrumbItem isCurrent>서식 다운로드</BreadcrumbItem>
          </Breadcrumbs>

          <article className="mt-4 space-y-4">
            {expired && (
              <Banner
                status="warning"
                title="신청 기간이 끝난 사업입니다"
                description="서식은 참고용으로 다운로드할 수 있어요. 최신 판은 원문에서 다시 확인해 주세요."
              />
            )}

            {/* 제목 — 어떤 사업의 어떤 파일인지 먼저 보여 준다 */}
            <Card elevation="low" padding={6}>
              <div className="flex flex-wrap items-center gap-2 mb-3">
                <Badge label="서식 다운로드" />
                {program.category && (
                  <Badge
                    label={categoryLabel(program.category)}
                    style={{ backgroundColor: `${color}15`, color, border: `1px solid ${color}30` }}
                  />
                )}
                <FormKindBadge forms={forms} />
              </div>
              <FormNameHeading forms={forms} />
              <p className="mt-3 text-base leading-relaxed text-[var(--text-muted)]">
                {program.name} 신청에 쓰는 서식이에요. 파일을 다운받기 전에 어느 사업의 서식인지, 함께 준비할 서류와
                놓치기 쉬운 점을 확인해 두세요.
              </p>

              <p className="mt-4 text-xs leading-relaxed text-[var(--text-subtle)]">
                이 페이지는 서식 파일을 복사해 두지 않아요. 아래 버튼을 누르면 {source ?? "출처 기관"} 공식 사이트가 열리고,
                파일은 그곳에서 다운로드됩니다.
              </p>
            </Card>

            {/* 파일 다운로드 — 이 페이지의 목적. 2026-11-30 부터 첫 광고보다 위에 둔다.
                전에는 광고(휴대폰 844px)가 먼저 나와, 정작 `공식 문서 다운받기` 버튼이
                첫 화면의 두 배 지점까지 밀렸다. 서식 정보 표(facts)도 이 카드 아래로 내려
                버튼이 휴대폰 첫 화면 안에 들어오게 했다.
                카드 안의 서식 이름·주소·형식 안내는 `?i=` 에 따라 달라진다 — FormDownloadCard 가 고른다. */}
            <FormDownloadCard forms={forms} slug={postSlug} programName={program.name} source={source} />

            {/* 서식 정보 — 누가 낸 서식이고 어느 기관에 물어보는지. 버튼을 누르기 전에 읽어야 하는 내용은 아니라
                다운로드 카드 아래로 내리고(2026-11-30), 광고보다는 위에 두어 광고가 정보를 가리지 않게 했다. */}
            <Card elevation="low" padding={6}>
              <Heading level={2}>서식 정보</Heading>
              <dl className="mt-4 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                <FormFactsRows forms={forms} />
                {facts.map((f) => (
                  <div key={f.label} className="flex gap-4 py-2.5">
                    <dt className="w-16 shrink-0 pt-px text-[14px] text-[var(--text-subtle)]">{f.label}</dt>
                    <dd className="min-w-0 break-all text-sm leading-relaxed text-[var(--text)]">{f.value}</dd>
                  </div>
                ))}
              </dl>
            </Card>

            {/* 첫 광고 — 다운로드 카드를 지난 지점(버튼과는 mt-8 로 떨어뜨린다) */}
            <AdGate surface="in-article" slot="post-top" className="ad-banner-wrap my-8" />

            {summary && (
              <Card elevation="low" padding={6}>
                <Heading level={2}>어떤 자료의 서식인가요</Heading>
                <p className="mt-2 text-sm leading-relaxed text-[var(--text-muted)]">{summary}</p>
                <p className="mt-3 text-[13px]">
                  <Link href={detailHref} className="text-[var(--accent-dark)] underline underline-offset-2">
                    {program.name} 자격·금액·신청 방법 보기 →
                  </Link>
                </p>
              </Card>
            )}

            {docs.length > 0 && (
              <Card elevation="low" padding={6}>
                <Heading level={2}>서식과 함께 준비할 서류</Heading>
                <p className="mt-1 text-[13.5px] text-[var(--text-subtle)]">
                  이 사업 공고에서 확인한 서류예요. 신청하기 전에 미리 챙겨 두면 한 번에 끝낼 수 있어요.
                </p>
                <ul className="mt-3 divide-y divide-[var(--border)]">
                  {docs.map((doc) => (
                    <li key={doc} className="flex gap-2.5 py-2.5 text-sm leading-relaxed text-[var(--text)]">
                      <span aria-hidden="true" className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                      <span className="min-w-0">{doc}</span>
                    </li>
                  ))}
                </ul>
                {detail.docs.length > docs.length && (
                  <p className="mt-2 text-[13px] text-[var(--text-subtle)]">
                    외 {detail.docs.length - docs.length}개는{" "}
                    <Link href={`${detailHref}#doccheck`} className="underline underline-offset-2">
                      자료 안내의 서류 체크리스트
                    </Link>
                    에서 볼 수 있어요.
                  </p>
                )}
              </Card>
            )}

            {sameType.length > 0 && (
              <Card elevation="low" padding={6}>
                <Heading level={2}>같은 유형의 다른 공고</Heading>
                <p className="mt-1 text-[13.5px] text-[var(--text-subtle)]">
                  {program.category} 모집 중인 공고예요. 서식만 보고 끝내지 말고 조건이 맞는 공고를 함께 확인해 보세요.
                </p>
                <ul className="mt-3 divide-y divide-[var(--border)]">
                  {sameType.map((candidate) => {
                    const candidateSlug = candidate.fields.슬러그 as string;
                    const where = [candidate.fields.시도, candidate.fields.시군구].filter(Boolean).join(" ");
                    return (
                      <li key={candidateSlug} className="py-3">
                        <Link
                          href={`/post/${encodeURIComponent(candidateSlug)}`}
                          className="text-sm font-medium leading-snug text-[var(--accent-dark)] underline underline-offset-2"
                        >
                          {candidate.fields.사업명}
                        </Link>
                        <p className="mt-1 text-[13px] text-[var(--text-subtle)]">
                          {[where, plainText(candidate.fields.지원금액)].filter(Boolean).join(" · ")}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            )}

            {pitfalls.length > 0 && (
              <Card elevation="low" padding={6}>
                <Heading level={2}>작성·제출할 때 자주 놓치는 점</Heading>
                <ul className="mt-3 space-y-3">
                  {pitfalls.map((p) => (
                    <li key={p.title}>
                      <p className="text-sm font-semibold leading-snug text-[var(--text)]">{p.title}</p>
                      {p.detail && <p className="mt-1 text-[13.5px] leading-relaxed text-[var(--text-muted)]">{p.detail}</p>}
                    </li>
                  ))}
                </ul>
              </Card>
            )}

            {/* 같은 글의 다른 서식 — 목록은 고른 서식에 따라 달라진다(FormDownloadParts) */}
            <OtherFormsCard forms={forms} slug={postSlug} />

            {/* 둘째 광고 — 본문 카드를 다 읽고 마무리로 넘어가는 자리. 다운로드 버튼과는 여러 화면 떨어져 있고,
                첫 광고와도 카드 여러 장으로 떨어져 있다 */}
            <AdGate surface="in-article" slot="post-mid" className="ad-banner-wrap my-8" />

            {/* 마무리 — 어디로 돌아가고, 무엇을 믿어야 하는지 */}
            <Card elevation="low" padding={6}>
              <Heading level={2}>다운로드한 서식, 이렇게 쓰세요</Heading>
              <ul className="mt-3 space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
                <li>· 서식에 적는 내용은 공고의 신청 자격·기간과 같은지 먼저 확인하세요.</li>
                <li>· 제출처와 제출 방법은 사업마다 달라요. {agency ?? source ?? "공고의 안내"}에 적힌 방법을 따라 주세요.</li>
                <li>· 서식이 개정되면 예전 파일과 내용이 다를 수 있어요. 신청 직전에 이 페이지에서 다시 다운받는 편이 안전해요.</li>
              </ul>
              <p className="mt-4 text-xs leading-relaxed text-[var(--text-subtle)]">
                공공임대모아는 공사 공식 사이트가 아니에요. 공고문의 최신 판과 제출 방법은 {agency ?? source ?? "출처 기관"} 안내를 따르세요.
                {checkedAt ? ` 이 글의 정보는 ${checkedAt} 에 확인했어요.` : ""}
              </p>
              <div className="mt-4">
                <Button label="← 자료 상세로 돌아가기" variant="secondary" size="lg" href={detailHref} />
              </div>
            </Card>

            {/* 신뢰 박스 — 출처·최종 확인일·민간 서비스 고지·오류 신고 (2026-12-04) */}
            <TrustBox
              source={`${agency ?? source ?? "공사"} 공고 게시판`}
              checkedAt={checkedAt}
              note="서식은 공고 원문 첨부 파일이 기준입니다. 개정된 서식이 있을 수 있어 신청 직전에 다시 확인하세요."
            />
          </article>
        </div>
      </div>
    </div>
  );
}
