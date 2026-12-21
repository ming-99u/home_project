import { Breadcrumbs, BreadcrumbItem } from "@astryxdesign/core/Breadcrumbs";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { cache } from "react";
import { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import AdGate from "@/components/AdGate";
import BackButton from "@/components/BackButton";
import { countReviewsByProgram } from "@/lib/community";
import { PUBLIC_REVALIDATE } from "@/lib/supabase";
import DetailPrograms, { DetailChanges } from "@/components/DetailRelated";
import {
  findPostBySlug,
  findProgramForDetail,
  isEnterpriseOnlyTitle,
  isExpired,
  listDetailSlugs,
  listTopRelated,
  programGroupHead,
} from "@/lib/db";
import { districtLabel, normalizeSido } from "@/lib/regions";
import { CATEGORY_COLORS, categoryLabel } from "@/lib/constants";
import { SITE_NAME, SITE_URL, categoryPageByCategory, metaDescription, plainText } from "@/lib/site";
import { agencyLabel, contactText, sourceLabel } from "@/lib/program-contact";
import { programDescription, programTitle } from "@/lib/seo";
import { parseGuide, type ProgramGuide } from "@/lib/program-guide";
import ProgramGuideSections, { GuideQuick } from "@/components/ProgramGuideSections";
import RentalFacts from "@/components/RentalFacts";
import UnitTable from "@/components/UnitTable";
import TrustBox from "@/components/TrustBox";
import CrossSiteHint from "@/components/CrossSiteHint";
import TrackedLink from "@/components/TrackedLink";
import ProgramReviews, { ReviewTeaser } from "@/components/ProgramReviews";
import CommunityProgramReviews from "@/components/CommunityProgramReviews";
import FieldTips from "@/components/FieldTips";
import { listProgramReviews } from "@/lib/reviews";
import BookmarkButton from "@/components/BookmarkButton";
import ShareButtons from "@/components/ShareButtons";
import AddToCalendar from "@/components/AddToCalendar";
import CompareLinks from "@/components/CompareLinks";
import { deadlineDisplay, deadlineEnd, kstDate } from "@/lib/deadline";
import { applyMode, extractApplyUrl, linkifyHtml, type ApplyMode } from "@/lib/apply";
import { resolveDetailBlocks, type DetailBlocks, type DetailSource } from "@/lib/detail-blocks";
import { baseName, isAmendment, supersededBy } from "@/lib/amendments";
import {
  calculatorHref,
  conversionRate,
  dropTransitionExampleTerms,
  mergeTerms,
  rentGuideContext,
  rentalLine,
  stripTransitionExampleLead,
  termsFromGuideRent,
  type RentalTerms,
} from "@/lib/rental-terms";
import { stripLeadingBoilerplateHtml } from "@/lib/display-format";
import { stripBoilerplateLead } from "@/lib/card-summary";
import DocChecklist from "@/components/DocChecklist";
import RelatedForms from "@/components/RelatedForms";
import PitfallsBlock from "@/components/PitfallsBlock";
import YearChangesBlock from "@/components/YearChangesBlock";
import FloatingNav from "@/components/FloatingNav";

// 배포 때 만든 HTML 을 그대로 보낸다 — 시간 갱신(ISR) 없음.
// 2026-11-25 이전에는 300초, 그 뒤로는 1800초 ISR 이었는데, 캐시가 지난 뒤의 재생성이 Workers 무료
// 플랜 CPU 10ms 안에서 끝나지 못해 요청 간 프로미스가 남고 그 화면이 간헐 500 이 됐다(2026-12-03).
// 공고 데이터는 하루 한 번(수집) 갱신되고 재배포에서 새로 그려지므로 지연은 배포 주기만큼이다.
// 경위·되돌리는 법: docs/isr-cache.md
export const revalidate = false;

/**
 * 빌드할 때 공개 글의 페이지를 **미리 다 그려** R2 ISR 캐시에 넣어 둔다.
 *
 * 2026-11-25 이전에는 빈 배열이라, 배포 뒤 각 상세 주소의 첫 요청이 그 자리에서 서버 렌더를 했다.
 * 그 렌더(본문 HTML 가공 + React 렌더)가 Workers 무료 플랜 CPU 10ms 를 넘겨 간헐 503(1102)/500 이 났다
 * (미국 엣지에서 142개 중 73건 실패). 만들어 둔 페이지는 캐시에서 바로 나가서 렌더를 하지 않는다.
 * 배포에 없는 새 글은 dynamicParams(기본 true)로 첫 요청 때 그리고, 이후 revalidate 로 갱신된다.
 */
export async function generateStaticParams() {
  // 빌드 때 DB 를 못 읽어도 배포는 되어야 한다 — 그때는 지금처럼 첫 요청이 그린다
  const rows = await listDetailSlugs().catch(() => []);
  return rows.filter((p) => !!p.slug).slice(0, 400).map((p) => ({ slug: p.slug }));
}

/** 옛 크롤링 본문HTML에서 실제 내용(div.content)만 추출 후 정리 */
function extractBodyContent(html: string): string {
  const match = html.match(/<div[^>]*class=["']content["'][^>]*>([\s\S]*?)<\/div>\s*(?:<!--|<input)/);
  const raw = match ? match[1].trim() : html;
  return raw
    .replace(/\t+/g, "")
    .replace(/(<br\s*\/?>[\s\n\r]*){2,}/gi, "</p><p>")
    .replace(/^/, "<p>")
    .replace(/$/, "</p>")
    .trim();
}

/**
 * MCP 2차 가공 content_html 정리
 * - 맨 위 요약 섹션은 페이지 상단 리드 문장으로 따로 보여주므로 제거
 * - h3 → h2 (페이지 h1 아래 위계)
 * - "신청은 이렇게" 앞에서 둘로 나눠 그 사이에 본문 광고를 둔다 (그 섹션이 없으면 본문 끝에)
 */
function splitRefinedHtml(html: string, hasContact = false): [string, string] {
  let cleaned = html
    .replace(/<section class="program-summary">[\s\S]*?<\/section>\s*/i, "")
    .replace(/<h3>/g, "<h2>")
    .replace(/<\/h3>/g, "</h2>")
    // 바로가기(목차)가 가리킬 자리
    .replace(/<h2>(\s*이런 분이)/, '<h2 id="who">$1')
    .replace(/<h2>(\s*이만큼)/, '<h2 id="amount">$1')
    .replace(/<h2>(\s*신청은)/, '<h2 id="apply">$1');
  // 문의처는 제목 카드(휴대폰)와 오른쪽 카드(넓은 화면)에 이미 있다 — 본문에서 한 번 더 보여주지 않는다
  if (hasContact) cleaned = cleaned.replace(/<h2>\s*궁금한 점은 여기로\s*<\/h2>\s*<p>[\s\S]*?<\/p>\s*/, "");
  const idx = cleaned.search(/<h2[^>]*>\s*신청은/);
  if (idx <= 0) return [cleaned, ""];
  return [cleaned.slice(0, idx), cleaned.slice(idx)];
}

interface PostData {
  /** home_programs.id — 찜하기용 (home_blog_posts 는 없음) */
  id?: string;
  제목: string;
  슬러그: string;
  카테고리: string;
  요약?: string;
  지원금액?: string;
  지원대상?: string;
  신청방법?: string;
  마감일?: string;
  /** home_programs.apply_end — D-day 계산용 */
  신청마감일?: string;
  /** 접수 시작일 — 캘린더에 '접수 시작' 일정도 저장할 수 있게 (2026-12-04) */
  신청시작일?: string;
  /** 공고 원문(출처 사이트) 주소 */
  공식URL?: string;
  /** 원문에 적힌 실제 신청 페이지 주소 — 있으면 신청 버튼은 여기로, 공고 원문은 보조 버튼 */
  신청URL?: string;
  신청방식: ApplyMode;
  메타설명?: string;
  본문_HTML?: string | null;
  가공본문: boolean; // MCP 2차 가공 HTML 여부
  발행일?: string;
  확인일?: string;
  /** 구조화 데이터(dateModified)용 원래 시각 */
  확인시각?: string;
  시도?: string;
  시군구?: string;
  출처?: string;
  담당?: string;
  문의?: string;
  /** 상세 해설 — 체크리스트·서류·실수·비교·FAQ (lib/program-guide.ts) */
  해설?: ProgramGuide | null;
  /** 출처의 지원 유형 — 제목 꼬리말(금액/내용) 판단 */
  지원유형?: string;
  /** 공사 코드 (LH/SH/GH) */
  공사?: string;
  /** 단지명 */
  단지?: string;
  /** 자가진단·서류·함정·기준 변경의 재료 (home_programs row — 없으면 guide 로만 대체) */
  상세?: DetailSource;
  /** 마감 정리가 내린 글(status='expired') — 목록에는 없고 주소로만 들어올 수 있다. "마감" 안내를 띄운다 */
  마감?: boolean;
  /** 임대보증금·월임대료 범위(원) — JSON-LD·계산기 딥링크 (2026-12-05) */
  임대조건?: RentalTerms;
  /** 정정공고로 대체되어 내려간 글 — 정정판 slug·이름 (pipeline 006 extra.superseded_by) */
  정정대체?: { slug: string; name: string } | null;
}

// generateMetadata 와 페이지 본문이 같은 요청에서 두 번 부른다 — cache 로 한 번만 읽고 한 번만 가공한다.
// (guide JSON 파싱·정리가 큰 글에서는 이 중복이 그대로 CPU 로 잡혔다)
const getPost = cache(async (rawSlug: string): Promise<{ data: PostData; source: string } | null> => {
  const slug = decodeURIComponent(rawSlug);

  // 1순위: home_blog_posts
  try {
    const post = await findPostBySlug(slug);
    if (post) {
      return {
        data: {
          제목: post.title ?? "",
          슬러그: post.slug ?? slug,
          카테고리: post.category ?? "",
          지원금액: post.amount ?? undefined,
          지원대상: post.target ?? undefined,
          공식URL: post.url ?? undefined,
          신청방식: "unknown",
          메타설명: post.meta_description ?? undefined,
          본문_HTML: post.content_html ?? null,
          가공본문: false,
          발행일: post.published_at ?? undefined,
        },
        source: "post",
      };
    }
  } catch (err) {
    console.error("[getPost] home_blog_posts 조회 실패:", err);
  }

  // 2순위: home_programs
  try {
    // 마감으로 내려간 글도 읽는다 — 주소는 살아 있고 "신청 기간이 지난 자료" 안내를 보여 준다 (유예 30일 뒤엔 행이 없어 404)
    const program = await findProgramForDetail(slug);
    if (!program) return null;
    const refined = !!program.summary || /program-summary/.test(program.content_html ?? "");
    // 확인일 = 마지막으로 다시 본 때 — 2차 가공 반영(refined_at)과 수집(collected_at) 중 늦은 쪽
    const latestCheckedAt = laterIso(program.refined_at, program.collected_at);
    const guide = parseGuide(program.guide);
    // 전환 예시 문맥 — 해설의 전환 설명 글에 "추가 납부할 경우 월임대료 15,000원 감소" 같은 예시 문장이
    // 있으면 그 금액을 월세로 쓰지 않는다 (2026-12-21 lh:…1150). 숫자 조합은 실제 조건과 겹칠 수 있다.
    const rentContext = rentGuideContext(guide);
    // 요약 한 값만 정리해 화면(리드·카드)·메타설명·JSON-LD 가 같은 문장을 쓰게 한다 (2026-12-12).
    // 메타설명만 원본 summary 를 쓰면 <meta name="description">·og·twitter·JSON-LD 에
    // "□ LH에서는 마이홈센터… 상담을 실시하고 있습니다." 안내문이 그대로 남는다
    // (lh:…1156·1157·1160). 요약이 안내문뿐이라 정리 후 빈 값이 되는 경우에는 메타설명도 비운다.
    const cleanSummary = stripBoilerplateLead(program.summary) || undefined;
    // 임대보증금·월임대료 — DB 칸이 먼저, 비어 있으면 해설(guide.rent)에서 옮겨 적은 값.
    // 매입·전세임대의 **상호전환 예시** 금액은 해설을 읽는 자리에서 한 번 더 거른다 — 12-14 에
    // 세 건(1105·1156·1157)의 금액 칸을 비우고도 해설에는 "300만원"이 남아, 1157 의 '임대조건'
    // 표·JSON-LD 에 "임대보증금 300만원"이 그대로 나갔다(2026-12-15).
    // 2026-12-20 lh:…1154·1186 — 보증금 100·200만원 + 월 15,000원(전환 예시) 조합이면 월세 칸을 비운다
    // (DB 교정 전에도 화면·JSON-LD·계산기 딥링크가 '월 1만원'을 보여 주지 않게).
    const 임대조건 = dropTransitionExampleTerms(
      mergeTerms(
        {
          depositMin: program.deposit_min,
          depositMax: program.deposit_max,
          rentMin: program.rent_min,
          rentMax: program.rent_max,
        },
        termsFromGuideRent(guide?.rent, { category: program.category, context: rentContext }),
      ),
      { context: rentContext },
    );
    // 공고문에서 읽은 확정 금액(DB 칸)이 있는가 — 있으면 본문 요약은 손대지 않는다
    const 금액확정 = !!(program.deposit_min || program.deposit_max || program.rent_min || program.rent_max);
    const 본문HTML = program.content_html
      ? refined
        ? program.content_html
        : extractBodyContent(program.content_html)
      : null;
    return {
      data: {
        id: program.id,
        제목: program.name ?? "",
        슬러그: program.slug ?? slug,
        카테고리: program.category ?? "",
        // 앞머리의 상투 안내문("□ LH에서는 마이홈센터…")만 떼고 뒤 문장은 살린다 — 카드 요약·리드·메타설명·JSON-LD (2026-12-12)
        요약: cleanSummary,
        지원금액: program.amount ?? undefined,
        지원대상: program.target ?? undefined,
        신청방법: program.apply_method ?? undefined,
        마감일: program.deadline ?? undefined,
        신청마감일: program.apply_end ?? undefined,
        신청시작일: program.apply_start ?? undefined,
        공식URL: program.url ?? undefined,
        신청URL: extractApplyUrl(program.apply_method, program.url) ?? undefined,
        신청방식: applyMode(program.apply_method),
        시도: program.region ?? undefined,
        // 2026-12-20 lh:…1186 — 시군구 '외' 는 시군구가 아니다
        시군구: districtLabel(program.district),
        메타설명: cleanSummary,
        본문_HTML: stripTransitionExampleLead(본문HTML, { category: program.category, hasTerms: 금액확정 }),
        가공본문: refined,
        발행일: program.created_at ?? undefined,
        // 화면에는 한국 날짜로 — UTC 앞 10자를 쓰면 06:30 KST 수집분이 전날로 보인다(2026-12-07)
        // 2026-12-09: 다시 가공한 글은 collected_at 이 멈춰 있어(refined_at 만 갱신) 확인일이 옛 날짜로 남았다
        // (sh:314244 12-02). lib/db 의 '최근 공고 확인일'과 같은 기준으로 refined_at 까지 본다.
        확인일: kstDate(latestCheckedAt) ?? kstDate(program.source_updated_at) ?? undefined,
        확인시각: latestCheckedAt ?? program.source_updated_at ?? undefined,
        출처: sourceLabel(program.source),
        // "주택토지과" 처럼 부서만 보이지 않게 상위 기관을 앞에 붙인다 (구조화 데이터 provider 에도 그대로 쓴다)
        담당: agencyLabel(program.provider_name, program.managing_agency),
        문의: program.contact ?? undefined,
        해설: guide,
        지원유형: program.benefit_type ?? undefined,
        공사: program.provider_name ?? undefined,
        단지: program.complex_name ?? undefined,
        // migration 022 컬럼 + elig_* — 상세 페이지 위젯의 1순위 재료 (없으면 guide·target 으로 대체)
        상세: program,
        마감: isExpired(program.status),
        임대조건,
        정정대체: supersededBy(program.extra),
      },
      source: "program",
    };
  } catch (err) {
    console.error("[getPost] home_programs 조회 실패:", err);
    return null;
  }
});

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const result = await getPost(slug);
  if (!result) return { title: "페이지를 찾을 수 없어요" };
  const { data, source } = result;
  const description = postDescription(data);
  const pageUrl = `${SITE_URL}/post/${encodeURIComponent(data.슬러그)}`;
  // 같은 공고가 두 글로 들어온 경우(목록은 한 장으로 합친다) 대표 글을 canonical 로 — 서치콘솔 '중복' 경고(2026-12-12).
  // 내려간 글(마감·정정대체)은 noindex 라 묶음을 따지지 않는다.
  const head = source === "program" && !data.마감 && !data.정정대체 ? await programGroupHead(data.슬러그) : null;
  const canonicalUrl = head ? `${SITE_URL}/post/${encodeURIComponent(head)}` : pageUrl;
  // 레이아웃 template 이 "| 공공임대모아" 를 붙인다. 규칙은 lib/seo.ts
  const baseTitle = source === "program" ? programTitle(data.제목, data.확인일, data.지원유형) : data.제목;
  // 마감·정정으로 내려간 글은 제목에도 표시한다 — 검색 결과에서 지난 공고를 새 공고로 오해하지 않게
  const title = data.정정대체 ? `(정정) ${baseTitle}` : data.마감 ? `(마감) ${baseTitle}` : baseTitle;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: "article",
      url: pageUrl,
      siteName: SITE_NAME,
      locale: "ko_KR",
      // 모든 글이 기본 이미지 — 글마다 그리던 /og 는 Worker 번들(약 750KB)이 커서 뺐다 (2026-11-25)
      images: [{ url: `${SITE_URL}/og-default.png`, width: 1200, height: 630, alt: data.제목 }],
    },
    twitter: { card: "summary_large_image", title, description },
    alternates: { canonical: canonicalUrl },
    // 마감·정정으로 내려간 글 — 링크로는 열리지만 검색 결과에 지난 공고를 남기지 않는다 (유예 30일 뒤엔 404)
    // 개인이 신청할 수 없는 공고(기업체 기숙사·기업 전용)도 같은 이유로 색인하지 않는다 — 목록·사이트맵·
    // llms 에서는 이미 빠지는데 검색 결과에만 남아, 눌러도 신청할 수 없는 화면이 노출됐다(gh:811, 2026-12-14)
    ...((data.마감 || data.정정대체 || isEnterpriseOnlyTitle(data.제목)) && {
      robots: { index: false, follow: true },
    }),
  };
}

/** 검색 결과 설명 — 120~150자 완결 문장 (lib/seo.ts) */
function postDescription(post: PostData): string {
  return (
    programDescription({
      name: post.제목,
      summary: post.요약 || post.메타설명,
      category: post.카테고리,
      region: post.시도,
      district: post.시군구,
      amount: post.지원금액,
      deadline: post.마감일,
    }) || metaDescription(post.메타설명 || post.지원대상)
  );
}

/**
 * 임대조건·접수기간 구조화 데이터 — Offer(월 임대료) + additionalProperty(보증금·월세 범위) +
 * 계산기 딥링크. 값이 없으면 아무것도 붙이지 않는다(추측값을 만들지 않는다).
 */
function rentalLd(post: PostData): Record<string, unknown> {
  const terms = post.임대조건 ?? {};
  const line = rentalLine(terms);
  if (!line) return {};
  // 공고문의 전환 이율을 함께 싣는다 — 없으면 계산기 기본값(3.5/7%) 그대로 (2026-12-14)
  const calc = calculatorHref(terms, post.카테고리, conversionRate(post.해설?.rent));
  const rentMin = Number(terms.rentMin);
  const rentMax = Number(terms.rentMax);
  const depositMin = Number(terms.depositMin);
  const depositMax = Number(terms.depositMax);
  const properties: Record<string, unknown>[] = [];
  if (Number.isFinite(depositMin) && depositMin > 0) {
    properties.push({
      "@type": "PropertyValue",
      name: "임대보증금",
      minValue: depositMin,
      maxValue: Number.isFinite(depositMax) && depositMax > 0 ? depositMax : depositMin,
      unitText: "KRW",
    });
  }
  if (Number.isFinite(rentMin) && rentMin >= 0) {
    properties.push({
      "@type": "PropertyValue",
      name: "월임대료",
      minValue: rentMin,
      maxValue: Number.isFinite(rentMax) && rentMax > 0 ? rentMax : rentMin,
      unitText: "KRW",
    });
  }
  const open = post.신청마감일 ? new Date(post.신청마감일).getTime() >= Date.now() : true;
  return {
    offers: {
      "@type": "Offer",
      name: `${post.제목} 임대조건`,
      priceCurrency: "KRW",
      ...(Number.isFinite(rentMin) && rentMin > 0 && { price: rentMin }),
      availability: post.마감 || post.정정대체 ? "https://schema.org/SoldOut" : open ? "https://schema.org/InStock" : "https://schema.org/SoldOut",
      // 접수 시작·끝 — availabilityStarts/Ends 에 더해 Offer 의 표준 칸(validFrom·validThrough)도 적는다.
      // 에이전트가 "언제부터 언제까지 접수"를 Offer 만 보고도 읽을 수 있게 (2026-12-11)
      ...(post.신청시작일 && { availabilityStarts: post.신청시작일.slice(0, 10), validFrom: post.신청시작일.slice(0, 10) }),
      ...(post.신청마감일 && { availabilityEnds: post.신청마감일.slice(0, 10), validThrough: post.신청마감일.slice(0, 10) }),
      // 신청은 각 공사 사이트에서 한다 — 이 링크는 조건을 담아 여는 계산기(지원금 아님)다
      ...(calc && { url: `${SITE_URL}${calc}` }),
    },
    ...(properties.length > 0 && { additionalProperty: properties }),
  };
}

/** 시각 글자 둘 중 늦은 쪽 — 읽지 못한 값은 건너뛴다 */
function laterIso(...values: (string | null | undefined)[]): string | undefined {
  let best: string | undefined;
  let bestTime = -Infinity;
  for (const value of values) {
    if (!value) continue;
    const time = Date.parse(value);
    if (Number.isNaN(time) || time <= bestTime) continue;
    best = value;
    bestTime = time;
  }
  return best;
}

/** 검색·AI 검색용 구조화 데이터 */
function jsonLd(post: PostData, source: string) {
  const pageUrl = `${SITE_URL}/post/${encodeURIComponent(post.슬러그)}`;
  const area = [post.시도, post.시군구].filter((v) => v && v !== "전국").join(" ") || "대한민국";
  const catPage = categoryPageByCategory(post.카테고리);
  const graph: Record<string, unknown>[] = [
    {
      "@type": source === "post" ? "Article" : "GovernmentService",
      "@id": `${pageUrl}#service`,
      name: post.제목,
      description: postDescription(post),
      url: pageUrl,
      ...(post.카테고리 && { serviceType: `${post.카테고리} 지원` }),
      areaServed: { "@type": "AdministrativeArea", name: area },
      ...(post.담당 && { provider: { "@type": "GovernmentOrganization", name: post.담당 } }),
      ...(post.지원대상 && { audience: { "@type": "Audience", audienceType: plainText(post.지원대상).slice(0, 300) } }),
      ...((post.신청URL || post.공식URL) && {
        availableChannel: { "@type": "ServiceChannel", serviceUrl: post.신청URL || post.공식URL, name: post.신청URL ? "신청 페이지" : "공식 안내 페이지" },
      }),
      // 발행·확인 시각 — `dateModified` 가 `datePublished` 보다 앞서는 역전을 막는다
      // (2026-12-06: 새로 들어온 글은 created_at 이 수집 스냅샷의 collected_at 보다 늦어
      //  `dateModified 10:45 < datePublished 10:52` 로 나갔다). 확인일이 없으면 발행일을 쓰고,
      // 둘 다 있으면 늦은 쪽을 dateModified 로 둔다 — "최근에 다시 확인했다"는 말이 항상 참이게.
      // 신청 마감 — AI·검색이 본문을 읽지 않고도 "언제까지"를 알 수 있게 (2026-12-07)
      ...(() => {
        const end = deadlineEnd(post.신청마감일, post.마감일);
        return end ? { validThrough: end } : {};
      })(),
      ...(post.발행일 && { datePublished: post.발행일 }),
      ...(laterIso(post.확인시각, post.발행일, post.확인일) && { dateModified: laterIso(post.확인시각, post.발행일, post.확인일) }),
      // 임대조건·접수기간·계산기 동선 — AI 검색이 "보증금 얼마·월세 얼마·언제까지"를 그대로 인용하게 (2026-12-05)
      ...rentalLd(post),
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "홈", item: SITE_URL },
        ...(catPage
          ? [{ "@type": "ListItem", position: 2, name: catPage.label, item: `${SITE_URL}/category/${catPage.slug}` }]
          : []),
        { "@type": "ListItem", position: catPage ? 3 : 2, name: post.제목, item: pageUrl },
      ],
    },
  ];

  // 자주 묻는 질문 — 화면에 실제로 보이는 해설 FAQ(ProgramGuideSections)만 마크업한다.
  // 원문 필드로 자동 생성하던 FAQ 는 화면에 없어 구글 가이드(보이는 내용과 일치)에 어긋나 뺐다.
  const faq = post.해설?.faq ?? [];
  if (faq.length >= 2) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
    });
  }
  return { "@context": "https://schema.org", "@graph": graph };
}

export default async function PostPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const result = await getPost(slug);
  if (!result) notFound();

  const { data: post, source } = result;
  const color = CATEGORY_COLORS[post.카테고리] || "#64748b";
  // 하단의 "같은 지역"·"이런 지원사업도" 카드와 원문 변경 이력, 회원 후기 글 목록은
  // 브라우저가 /api/post/related · /api/community/posts 로 받아 그린다 (DetailPrograms · DetailChanges).
  // 서버는 제목 위 "회원 후기 N" 배지에 쓸 개수만 가볍게 센다 — 조회 수를 10번대에서 3번으로 줄였다.
  // 이 개수는 후기 글이라 기본이 5분 캐시(REVIEW_REVALIDATE)지만, 여기서 그 값을 쓰면 페이지 캐시
  // TTL 이 fetch TTL 쪽(5분)으로 깎인다(PR #74 에서 고친 문제). 상세 본문은 PUBLIC_REVALIDATE 로 센다 —
  // 배지 숫자가 낡는 것보다 상세 캐시가 배포 전에 풀리는 쪽이 훨씬 비싸다.
  const programId = post.id;
  const reviewTotal = programId
    ? await countReviewsByProgram([programId], { revalidate: PUBLIC_REVALIDATE })
        .then((m) => m[programId] ?? 0)
        .catch(() => 0)
    : 0;
  // 블로그를 읽고 다시 쓴 청약·입주 현장 후기 — 005 이전 DB면 빈 목록이라 이 칸이 뜨지 않는다.
  // 상세 페이지 캐시(revalidate = false)를 깎지 않도록 기본 PUBLIC_REVALIDATE 로 읽는다(lib/reviews.ts).
  const fieldTips = programId ? await listProgramReviews(programId, 3).catch(() => []) : [];
  // 마감된 글 상단 — 지금 신청 가능한 비슷한 공고 3건(공통 점수제). 마감 글에서만 조회한다(드물게 열린다)
  const topRelated = post.마감
    ? await listTopRelated({ slug: post.슬러그, category: post.카테고리, region: post.시도, district: post.시군구, title: post.제목, limit: 3 }).catch(() => [])
    : [];
  // 지역 표기 → 지역 허브 링크
  const sidoKey = post.시도 ? normalizeSido(post.시도) : null; // 약칭 = URL 키 (lib/regions.ts)
  const regionHref = !sidoKey || sidoKey === "전국" ? null : `/region/${encodeURIComponent(sidoKey)}`;
  const catPage = categoryPageByCategory(post.카테고리);
  // 자가진단·서류 체크리스트·함정·전년 대비 기준 — DB 컬럼 → guide → 원문 순으로 채운다 (lib/detail-blocks.ts)
  const detail: DetailBlocks = resolveDetailBlocks(post.상세 ?? {}, post.해설);
  const region = [post.시도, post.시군구].filter(Boolean).join(" ");
  // "2026-10-02 ~ 2026-11-20" → "10월 2일 ~ 11월 20일 · D-13" (lib/deadline.ts)
  const dl = deadlineDisplay(post.마감일, post.신청마감일);
  // 캘린더에 저장할 마감일 — 날짜를 못 읽는 상시·기간 미상이면 null 이라 버튼을 두지 않는다
  const calendarDay = deadlineEnd(post.신청마감일, post.마감일);
  const dday = dl.days === null ? null : dl.dday;
  const deadline = dday ? `${dl.text} · ${dl.dday}` : dl.text;
  // 본문 속 맨글자 주소(gwwell.kr/…, 네이버 단축 주소)는 눌리게
  // 본문 첫 문단이 상투 안내문("□ LH에서는 마이홈센터…")이면 걷어 내고 보여 준다 (2026-12-12)
  const [bodyA, bodyB] = post.가공본문 && post.본문_HTML
    ? (splitRefinedHtml(post.본문_HTML, !!post.문의).map((part) => linkifyHtml(stripLeadingBoilerplateHtml(part))) as [string, string])
    : ["", ""];
  const legacyHtml = !post.가공본문 && post.본문_HTML ? linkifyHtml(stripLeadingBoilerplateHtml(post.본문_HTML)) : null;

  // 신청 버튼 — 방문 전용인데 "공식 사이트에서 신청하기" 라고 쓰면 눌러도 공고문만 나온다
  // 마감된 글은 신청 페이지 대신 공고 원문으로 보낸다 (신청 페이지는 이미 닫혔거나 오류 화면이다)
  const primaryHref = (post.마감 ? post.공식URL : post.신청URL || post.공식URL) || null;
  const cta = ((): { lead: string; label: string } => {
    if (post.마감) return { lead: "신청 기간이 끝나 지금은 접수하지 않는 사업이에요. 새 자료가 올라오면 목록에서 확인하실 수 있어요.", label: "공고 원문 보기 →" };
    if (post.신청URL) return { lead: "원문에 적힌 신청 페이지로 바로 갈 수 있어요.", label: "신청 페이지로 가기 →" };
    switch (post.신청방식) {
      case "visit": return { lead: "이 자료는 방문·공문으로 진행돼요. 접수처와 서류는 아래 원문에서 확인하세요.", label: "공고 원문 보기 →" };
      case "mixed": return { lead: "온라인으로도, 직접 방문해서도 신청할 수 있어요.", label: "공식 사이트에서 신청하기 →" };
      case "online": return { lead: "신청은 공식 사이트에서 할 수 있어요.", label: "공식 사이트에서 신청하기 →" };
      default: return { lead: "자세한 신청 방법은 공고 원문에서 확인할 수 있어요.", label: "공고 원문 보기 →" };
    }
  })();

  // 제목 카드·옆 칸은 밖으로 내보내지 않고 본문의 신청 안내로 내린다 — 외부 신청 버튼은 본문 끝과 휴대폰 하단 바뿐
  const applyAnchor = bodyB ? "#apply" : "#apply-cta";

  // 공식 문서(공고문·서식) 다운로드 — 우리 다운로드 안내 페이지를 새 창으로 연다.
  // 공고문 PDF/HWP 를 먼저 읽고 싶은 사람이 가장 먼저 누르는 버튼이라 제목 카드에 둔다.
  const downloadHref = post.해설?.forms?.length ? `/post/${encodeURIComponent(post.슬러그)}/download?i=0` : null;

  // 이 글에 실제로 있는 섹션만 (ProgramReviews 는 2년 넘은 후기를 숨기므로 후기는 개수만 본다)
  const g = post.해설;
  const toc = [
    post.가공본문 && /이런 분이/.test(bodyA) && { id: "who", label: "대상" },
    post.가공본문 && /이만큼/.test(bodyA) && { id: "amount", label: "금액" },
    bodyB && { id: "apply", label: "신청 방법" },
    g?.checklist && g.checklist.length >= 2 && { id: "check", label: "자격 확인" },
    detail.docs.length > 0 && { id: "doccheck", label: "서류" },
    detail.pitfalls.length > 0 && { id: "pitfalls", label: "함정" },
    detail.yearChanges.length > 0 && { id: "year-changes", label: "바뀐 기준" },
    g?.tips && { id: "tips", label: "신청 팁" },
    g?.faq && { id: "faq", label: "자주 묻는 질문" },
    reviewTotal > 0 && { id: "community", label: "회원 후기" },
    fieldTips.length > 0 && { id: "field-tips", label: "현장 후기" },
    g?.reviews?.length && { id: "reviews", label: "신청 후기" },
  ].filter(Boolean) as { id: string; label: string }[];

  // 공고문에서 뽑은 보증금·월세 — '한눈에 보기'와 제목 카드가 같이 쓴다(빈 금액 줄 방지, 2026-12-04)
  // 2026-12-15: 해설(guide.rent) 글자를 그대로 쓰지 않고 합쳐 둔 임대조건(post.임대조건)을 쓴다 —
  // DB 칸이 빈 매입임대에서 상호전환 **예시** "보증금 300만원 · 월 1만원" 이 금액 줄에 나갔다.
  const amountFallback = rentalLine(post.임대조건);
  const referenceDate = (post.신청마감일 || post.마감일 || post.확인일 || "").slice(0, 10) || null;

  const facts: { label: string; value: string; strong?: boolean }[] = [
    // 2차 가공 본문에는 '이만큼 받아요' 섹션이 같은 내용을 담고 있어 카드로 한 번 더 보여주지 않는다
    !post.가공본문 && post.지원금액 && { label: "지원 내용", value: plainText(post.지원금액), strong: true },
    // 금액 칸이 비는 공고 — 원문에서 뽑은 보증금·월세를 대신 적고, 그것도 없으면 '공고문 확인'
    !post.가공본문 && !post.지원금액 && { label: "금액", value: amountFallback || "공고문 확인", strong: !!amountFallback },
    { label: "신청 기간", value: dl.text }, // D-day 는 바로 위 배지에 있다
    region && { label: "지역", value: region },
    // 문의처가 부서 이름까지 담고 있으면 담당 칸은 같은 말의 반복이다
    post.담당 && !post.문의 && { label: "담당", value: post.담당 },
    post.문의 && { label: "문의", value: contactText(post.문의) }, // 휴대폰에서는 오른쪽 카드가 숨겨져 여기서만 보인다
  ].filter(Boolean) as { label: string; value: string; strong?: boolean }[];

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd(post, source)) }} />
      <FloatingNav />
      <div className="max-w-5xl mx-auto px-4 py-8">
        <BackButton />

        {/* 경로 */}
        <div className="mt-3">
          <Breadcrumbs label="현재 위치" separator="›" variant="supporting">
          <BreadcrumbItem href="/">홈</BreadcrumbItem>
          {post.카테고리 && (
            <>
<BreadcrumbItem href={catPage ? `/category/${catPage.slug}` : `/?cat=${encodeURIComponent(post.카테고리)}&all=1`}>{categoryLabel(post.카테고리)}</BreadcrumbItem>
            </>
          )}
        </Breadcrumbs>
        </div>

        <div className="flex flex-col lg:flex-row gap-6 mt-4">
          {/* ── 본문 ── */}
          <article className="flex-1 min-w-0 space-y-4">
            {/* 정정공고로 대체된 글 — 원 공고가 같은 공고의 정정판으로 넘어갔다. 지금 유효한 공고로 바로 보낸다 (2026-12-05) */}
            {post.정정대체 && (
              <Banner
                status="warning"
                title="정정공고로 대체된 공고입니다"
                description={
                  <>
                    <span className="block">
                      이 공고는 같은 단지·같은 공고의 정정공고가 새로 올라와 목록과 검색에서 내려갔어요. 조건·일정은
                      정정공고에서 확인하세요.
                    </span>
                    <Link
                      href={`/post/${encodeURIComponent(post.정정대체.slug)}`}
                      className="mt-1.5 inline-block font-semibold text-[var(--accent-dark)] underline underline-offset-2"
                    >
                      {post.정정대체.name ? `${baseName(post.정정대체.name)} 정정공고 보기` : "정정공고 보기"} →
                    </Link>
                  </>
                }
              />
            )}
            {/* 마감 정리가 내린 글(소프트 딜리트) — 목록·검색에서는 빠졌고 주소로만 들어온 사람에게 이유와 대안을 준다 */}
            {post.마감 && !post.정정대체 && (
              <div className="space-y-2">
                <Banner
                  status="warning"
                  title="신청 기간이 지난 자료입니다"
                  description={
                    <>
                      <span className="block">
                        신청 기간이 끝나 목록과 검색에서 내려갔어요. 내용은 참고용으로 남겨 두었으니,
                        지금 볼 수 있는 비슷한 자료는 아래 ‘이런 자료도 있어요’에서 확인해 보세요.
                      </span>
                      {deadline && <span className="mt-1.5 block">신청 기간: {deadline}</span>}
                    </>
                  }
                />
                {/* 마감 글 상단 — 지금 신청 가능한 대안 3건 (4개 사이트 공통 점수제) */}
                {topRelated.length > 0 && (
                  <Card elevation="low" padding={4}>
                    <p className="text-[13.5px] font-bold text-[var(--text)]">지금 신청할 수 있는 비슷한 공고</p>
                    <ul className="mt-2 divide-y divide-[var(--border)]">
                      {topRelated.map((item) => (
                        <li key={item.id} className="py-2">
                          <Link
                            href={`/post/${encodeURIComponent(item.fields.슬러그 || "")}`}
                            className="text-[13.5px] font-semibold text-[var(--accent-dark)] underline-offset-2 hover:underline"
                          >
                            {item.fields.사업명}
                          </Link>
                          <p className="mt-0.5 text-[12px] text-[var(--text-subtle)]">
                            {[item.fields.시도, item.fields.카테고리, deadlineDisplay(item.fields.마감일).text].filter(Boolean).join(" · ")}
                          </p>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-2 text-[12.5px]">
                      <Link href="/open" className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
                        지금 신청 가능한 공고 전체 보기 →
                      </Link>
                    </p>
                  </Card>
                )}
              </div>
            )}
            <header id="post-header"><Card elevation="low" padding={6}>
              <div className="flex flex-wrap items-center gap-2 mb-3">
                {dday && (
                  <Badge variant={!dl.closed && dl.days !== null && dl.days <= 7 ? "error" : "neutral"} label={dday} />
                )}
                {post.카테고리 && (
                  <Badge label={categoryLabel(post.카테고리)} style={{ backgroundColor: `${color}15`, color, border: `1px solid ${color}30` }} />
                )}
                {/* 회원 후기가 쌓였으면 제목 바로 위에서 보여 준다 — 눌러서 아래 후기 칸으로 내려간다 */}
                {reviewTotal > 0 && (
                  <a href="#community" className="hover:brightness-95" aria-label={`회원 후기·꿀팁 ${reviewTotal}건 — 후기 칸으로 이동`}>
                    <Badge variant="info" label={`회원 후기 ${reviewTotal}`} />
                  </a>
                )}
                {region && (regionHref ? (
                  <Link href={regionHref} className="text-xs text-[var(--text-subtle)] underline-offset-2 hover:text-[var(--accent-dark)] hover:underline">
                    {region} 공고 더 보기 →
                  </Link>
                ) : (
                  <span className="text-xs text-[var(--text-subtle)]">{region}</span>
                ))}
              </div>
              <Heading level={1}>
                {post.제목}
              </Heading>
              {post.요약 && (
                <p className="mt-3 text-base sm:text-lg leading-relaxed text-[var(--text-muted)]">{plainText(post.요약)}</p>
              )}

              {/* 정정·재공고 — 원 공고가 바뀌었다는 사실을 맨 위에서 알린다 (2026-12-04) */}
              {isAmendment(post.제목) && (
                <div className="mt-4">
                  <Banner
                    status="warning"
                    title="정정·재공고입니다"
                    description={
                      <>
                        원 공고의 조건·일정이 바뀌었을 수 있어요. 바뀐 내용은 아래 공고문 원문에서 확인하시고, 같은 단지의 다른 공고는{" "}
                        <Link
                          href={`/?q=${encodeURIComponent(baseName(post.제목))}`}
                          className="font-semibold text-[var(--accent-dark)] underline underline-offset-2"
                        >
                          목록에서 함께 보기
                        </Link>
                        에서 확인하세요.
                      </>
                    }
                  />
                </div>
              )}

              {/* 핵심 요약 — 한눈에 보는 정보 */}
              {/* 카드 안에 카드를 또 넣지 않는다 — 이름·값을 한 줄씩, 선으로만 나눈다 */}
              <dl className="mt-5 divide-y divide-[var(--border)] border-y border-[var(--border)]">
                {facts.map((f) => (
                  <div key={f.label} className="flex gap-4 py-2.5">
                    <dt className="w-16 shrink-0 text-[14px] text-[var(--text-subtle)] pt-px">{f.label}</dt>
                    <dd className={`min-w-0 text-sm leading-relaxed ${f.strong ? "font-semibold" : "text-[var(--text)]"}`} style={f.strong ? { color } : undefined}>
                      <span className="line-clamp-3">{f.value}</span>
                    </dd>
                  </div>
                ))}
              </dl>

              {/*
                원문·신청으로 나가는 외부 버튼은 첫 화면에 두지 않는다 — 본문·해설·서류·후기·관련 공고를
                모두 읽은 글 맨 끝(id="apply-cta")에만 둔다. 2026-12-04 이용자 체험 보고서(공고 원문 4,788px)
                를 받아들여 제목 카드에도 같은 목적지 버튼을 두었는데(place: top), 첫 화면에서 바로
                외부로 빠져나간다는 지적을 받았고, 2026-12-08 걷었다. 실제 신청은 원문에서 하므로
                버튼 자체는 지우지 않고 글 맨 끝으로 내렸다.
              */}

              {(post.출처 || post.확인일) && (
                <p className="mt-4 text-xs text-[var(--text-subtle)]">
                  {post.출처 && <>출처: {post.출처}</>}
                  {post.출처 && post.확인일 && " · "}
                  {post.확인일 && <>정보 확인일: {post.확인일}</>}
                </p>
              )}

              {/* 공유 + 휴대폰 신청·찜 (넓은 화면은 오른쪽 카드가 맡는다) */}
              <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <ShareButtons title={post.제목} text={post.요약 ? plainText(post.요약) : undefined} url={`${SITE_URL}/post/${encodeURIComponent(post.슬러그)}`} slug={post.슬러그} />
                {(post.id || downloadHref) && (
                  <div className="flex items-center gap-2 lg:hidden">
                    {post.id && <BookmarkButton programId={post.id} name={post.제목} size="sm" />}
                    {downloadHref && (
                      <a href={downloadHref} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-lg border border-[var(--border-strong)] px-3 py-2 text-[13px] font-semibold text-[var(--accent-dark)]">
                        공식 문서 다운받기 ↗
                      </a>
                    )}
                  </div>
                )}
              </div>

              {/* 마감일 저장 — 서버에 파일을 만들지 않고 브라우저에서만 .ics 를 만든다(정적 캐시 유지) */}
              {!post.마감 && calendarDay && (
                <div className="mt-4">
                  <AddToCalendar
                    title={post.제목}
                    date={calendarDay}
                    startDate={post.신청시작일}
                    deadlineText={dl.text}
                    url={`${SITE_URL}/post/${encodeURIComponent(post.슬러그)}`}
                    siteName={SITE_NAME}
                  />
                </div>
              )}
            </Card></header>

            {post.해설?.quick && <GuideQuick quick={post.해설.quick} color={color} fallbackAmount={amountFallback} />}

            {/* 공공임대는 보증금·자격·일정이 가장 먼저 궁금하다 — 요약 바로 아래에 둔다 */}
            {/* 접수 시작·마감(apply_start·apply_end)을 넘겨 표의 접수 기간을 날짜 원본에 맞춘다 (2026-12-12) */}
            <RentalFacts
              guide={post.해설}
              terms={post.임대조건}
              color={color}
              agency={post.공사}
              complex={post.단지}
              referenceDate={referenceDate}
              applyStart={post.신청시작일}
              applyEnd={post.신청마감일}
            />

            {/* 주택형별 표 — 공고문 PDF 를 열지 않아도 보증금·월세가 보이게 (2026-12-04) */}
            {post.해설?.units?.length || post.해설?.location ? (
              <UnitTable units={post.해설?.units ?? []} location={post.해설?.location} />
            ) : null}

            {/* 보증금·자격·유형 비교로 이어지는 길 — 공급 유형에 맞는 계산기·비교 글.
                임대조건·전환이율을 같이 넘겨 보증금·월세 칸이 미리 채워지게 한다 (2026-12-17) */}
            <CompareLinks
              category={post.카테고리}
              terms={post.임대조건}
              rate={conversionRate(post.해설?.rent)}
            />

            {/* 바로가기 — 휴대폰에서 9,000px 넘는 글이라 후기·FAQ 까지 한 번에 내려갈 길을 준다 */}
            {toc.length >= 3 && (
              <nav aria-label="이 글에서 바로가기" className="flex flex-wrap gap-2">
                {toc.map((t) => (
                  <Button key={t.id} href={`#${t.id}`} label={t.label} size="lg" />
                ))}
              </nav>
            )}

            {/* 휴대폰: 후기 미리보기를 글 위쪽에 — 넓은 화면은 오른쪽 카드 아래에 있다 */}
            {post.해설?.reviews && <div className="space-y-3 lg:hidden"><ReviewTeaser reviews={post.해설.reviews} /></div>}

            {/* 상단 광고 — '한눈에 보기' 를 읽은 지점. 첫 화면은 콘텐츠로 시작하므로 제목 카드 위에는 두지 않는다 */}
            <AdGate surface="in-article" slot="post-top" className="ad-banner-wrap" />

            {!post.가공본문 && !post.요약 && (
              <Banner
                status="info"
                title="공고 원문 그대로 보여 드려요"
                description="쉬운 말 정리와 해설은 준비 중이에요. 공고 원문 주소는 이 글 맨 끝에서 확인할 수 있어요."
              />
            )}

            {post.가공본문 && post.본문_HTML ? (
              <Card elevation="low" padding={0}><div className="prose prose-lg max-w-none p-6 sm:p-8 prose-h2:text-lg prose-h2:mt-8 prose-h2:mb-3 first:prose-h2:mt-0">
                <div dangerouslySetInnerHTML={{ __html: bodyA }} />
                {/* 본문 광고 1개 — '신청은 이렇게' 섹션이 있으면 그 앞, 없으면 본문 끝 (어느 쪽이든 항상 1개) */}
                <div className="not-prose -mx-6 sm:-mx-8">
                  <AdGate surface="in-article" slot="post-mid" className="ad-banner-wrap" />
                </div>
                {bodyB && <div dangerouslySetInnerHTML={{ __html: bodyB }} />}
              </div></Card>
            ) : post.본문_HTML ? (
              <>
                <Card elevation="low" padding={0}>
                  <div className="prose prose-lg max-w-none p-6" dangerouslySetInnerHTML={{ __html: legacyHtml ?? "" }} />
                </Card>
                <AdGate surface="in-article" slot="post-mid" className="ad-banner-wrap" />
              </>
            ) : (
              <Card elevation="low" padding={6}><div className="space-y-5">
                {post.지원대상 && (
                  <section>
                    <Heading level={2} className="mb-3">
                      <span className="mr-2 w-0.5 h-4 rounded-full inline-block align-middle" style={{ backgroundColor: color }} />
                      이런 분이 받을 수 있어요
                    </Heading>
                    <Card variant="muted" padding={4}>
                      <div className="text-sm text-[var(--text-muted)] leading-relaxed whitespace-pre-line">{post.지원대상}</div>
                    </Card>
                  </section>
                )}

                <AdGate surface="in-article" slot="post-mid" className="ad-banner-wrap" />

                {post.신청방법 && (
                  <section>
                    <Heading level={2} className="mb-3">
                      <span className="mr-2 w-0.5 h-4 rounded-full inline-block align-middle" style={{ backgroundColor: color }} />
                      신청은 이렇게 해요
                    </Heading>
                    <div className="space-y-2">
                      {post.신청방법.split(/\n|(?=\d+\.)/).filter((s) => s.trim()).map((step, i) => (
                        <Card key={i} variant="muted" padding={3}><div className="flex items-start gap-3">
                          <span
                            className="flex-shrink-0 w-5 h-5 rounded-full text-white text-xs font-bold flex items-center justify-center mt-0.5"
                            style={{ backgroundColor: color }}
                          >
                            {i + 1}
                          </span>
                          <p className="text-sm text-[var(--text-muted)] leading-relaxed [&_a]:underline [&_a]:underline-offset-2" dangerouslySetInnerHTML={{ __html: linkifyHtml(plainText(step.replace(/^\d+\.\s*/, "").trim())) }} />
                        </div></Card>
                      ))}
                    </div>
                  </section>
                )}
              </div></Card>
            )}

            {/* 휴대폰: 신청 방법('신청은 이렇게 해요')을 읽은 바로 그 자리 — 넓은 화면은 오른쪽 카드에 있다.
                본문이 세 갈래(가공본문+원문 / 원문만 / 폴백)로 갈려도 어느 쪽이든 본문 끝 = 신청 방법 끝이다 */}
            {post.해설?.forms && (
              <div className="lg:hidden">
                <RelatedForms forms={post.해설.forms} slug={post.슬러그} variant="inline" />
              </div>
            )}

            {/* 해설(guide)이 아직 없는 글 — 서류·함정·기준 변경은 원문에서 뽑은 값만으로도 보여 준다 */}
            {!post.해설 && (detail.pitfalls.length > 0 || detail.docs.length > 0 || detail.yearChanges.length > 0) && (
              <div className="space-y-4">
                <PitfallsBlock pitfalls={detail.pitfalls} source={detail.pitfallsSource} color={color} />
                <YearChangesBlock changes={detail.yearChanges} color={color} />
                {detail.docs.length > 0 && <DocChecklist docs={detail.docs} slug={post.슬러그} />}
              </div>
            )}

            {post.해설 && (
              <ProgramGuideSections guide={post.해설} color={color} name={post.제목} detail={detail} slug={post.슬러그} />
            )}

            {/* 세 번째 광고 — 해설(FAQ)을 다 읽은 자리. 예전에는 글 맨 끝(휴대폰에서 82% 지점)이라 거의 보이지 않았고,
                두 번째 광고와 4,900px 떨어져 있었다. 개수는 그대로 3개, 신청 버튼과는 떨어져 있다 */}
            <AdGate surface="in-article" slot="post-bottom" className="ad-banner-wrap" />

            {/* 회원이 직접 남긴 후기·꿀팁 & 건의 — 공식 정보·해설을 읽은 자리에서 이어진다.
                누구나 전문을 읽는다(2026-11-30). 쓰기만 로그인 회원. */}
            {post.id && (
              <CommunityProgramReviews
                programId={post.id}
                programName={post.제목}
                otherReviews={fieldTips.length + (post.해설?.reviews?.length ?? 0)}
              />
            )}

            {/* 경험 정보 — 공식 사실·해설 바로 아래에 따로. '놓치기 쉬운 점'·FAQ 를 읽은 흐름에서 이어진다 */}
            {post.해설?.reviews && <ProgramReviews reviews={post.해설.reviews} name={post.제목} />}

            {/* 청약·입주 현장 후기 — 청약·입주 경험을 정리한 글. 회원 후기(#community)와 다른 칸 */}
            {fieldTips.length > 0 && <FieldTips tips={fieldTips} />}

            <DetailChanges
              slug={post.슬러그}
              category={post.카테고리}
              region={post.시도}
              district={post.시군구}
              programId={post.id}
            />

            {/* 같은 지역·같은 분야 카드 — 브라우저가 /api/post/related 로 받아 그린다 (DetailRelated.tsx).
                서버 HTML 에서 빼서 ISR 재생성 CPU 를 낮췄다. 검색에 실리는 본문이 아니라 탐색용 목록이다. */}
            <DetailPrograms
              slug={post.슬러그}
              title={post.제목}
              category={post.카테고리}
              region={post.시도}
              district={post.시군구}
              regionLabel={region}
              regionHref={regionHref}
              categoryHref={catPage ? `/category/${catPage.slug}` : post.카테고리 ? `/?cat=${encodeURIComponent(post.카테고리)}&all=1` : null}
              categoryLabel={post.카테고리 ? categoryLabel(post.카테고리) : undefined}
              programId={post.id}
              color={color}
            />
            {/* 문맥 링크 — 주거 공고를 보는 사람에게 복지모아의 주거 지원금 (2026-12-04) */}
            <CrossSiteHint
              site="복지모아"
              href="https://gov.mmiinngg.com/category/housing"
              title="월세·보증금이 부담되면 주거 지원금도 함께 보세요"
              desc="공공임대와 별개로, 청년·신혼부부·주거급여 대상 월세 지원은 복지모아에서 모아 봅니다."
              cta="복지모아에서 주거 지원금 보기"
            />

            {/* 신뢰 박스 — 출처·최종 확인일·민간 서비스 고지·오류 신고 (2026-12-04) */}
            <TrustBox
              // 담당(agencyLabel)이 이미 공사 코드를 앞에 붙인다 — 앞에 또 붙이면 "SH SH 서울주택도시개발공사"(2026-12-07)
              source={post.담당 || post.공사 || "공사 공고 게시판"}
              sourceUrl={post.공식URL}
              checkedAt={post.확인일 || (post.발행일 || "").slice(0, 10) || referenceDate}
              note="공고 원문·첨부 공고문이 기준입니다. 자격·일정은 해당 공사 안내를 따르세요."
            />

            {/* 원문·신청으로 나가는 유일한 외부 버튼 — 본문·해설·서류·후기·관련 공고를 모두 읽은 글 맨 끝.
                공공임대는 실제 청약을 LH·SH·GH청약센터에서 해야 하므로 버튼은 지우지 않고 자리만 내렸다. */}
            {primaryHref && (
              <Card id="apply-cta" elevation="low" padding={6} className="text-center" style={{ borderTop: `3px solid ${color}` }}>
                <p className="text-sm text-[var(--text-muted)] mb-3">{cta.lead}</p>
                {dday && <p className={`text-xs font-bold mb-3 ${dl.closed ? "text-stone-500" : "text-[var(--danger)]"}`}>{dl.text} · {dl.dday}</p>}
                <TrackedLink event="official_click" params={{ slug: post.슬러그, place: "body" }}
                  href={primaryHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  button="primary"
                >
                  {cta.label}
                </TrackedLink>
                {post.신청URL && post.공식URL && (
                  <p className="mt-3 text-xs text-[var(--text-subtle)]">
                    <a href={post.공식URL} target="_blank" rel="noopener noreferrer" className="py-3 underline underline-offset-2 hover:text-[var(--text)]">원문 보기 ↗</a>
                  </p>
                )}
                {post.id && (
                  <div className="mx-auto mt-3 max-w-[280px]">
                    <BookmarkButton programId={post.id} name={post.제목} size="lg" />
                  </div>
                )}
              </Card>
            )}

            {/* 휴대폰 하단 고정 신청 바는 2026-11-30에 걷었다 — 화면 아래를 계속 덮고 있어
                본문보다 외부 이동을 재촉하는 것처럼 보였다는 지적. 신청·원문 링크는 본문의
                '신청 방법' 버튼과 아랫칸 카드에 그대로 있다. */}
          </article>

          {/* ── 오른쪽: 마감·찜 요약 카드 (광고 없음, 외부 링크 없음) ── */}
          <aside className="lg:w-64 space-y-4 sidebar-sticky self-start hidden lg:block max-h-[calc(100vh-92px)] overflow-y-auto">
            <Card elevation="low" padding={5} style={{ borderTop: `3px solid ${color}` }}>
              <p className="text-xs text-[var(--text-subtle)] mb-1">신청 기간</p>
              <p className={`text-sm font-semibold mb-4 ${dday ? (dl.closed ? "text-stone-500" : "text-[var(--danger)]") : "text-[var(--accent-dark)]"}`}>
                {deadline}
              </p>
              {post.id && <BookmarkButton programId={post.id} name={post.제목} size="lg" />}
              {downloadHref && (
                <a href={downloadHref} target="_blank" rel="noopener noreferrer" className="mb-2 block rounded-lg border border-[var(--border-strong)] px-3 py-2 text-center text-[13px] font-semibold text-[var(--accent-dark)]">
                  공식 문서 다운받기 ↗
                </a>
              )}
              {primaryHref && (
                <Button label="신청 방법 보기 ↓" variant="ghost" width="100%" href={applyAnchor} />
              )}
            </Card>
            {/* 서식·공고문 — 신청 기간 카드에 이어 두고, 후기 미리보기·어려운 말 풀이 위에 (휴대폰은 본문 흐름) */}
            {post.해설?.forms && <RelatedForms forms={post.해설.forms} slug={post.슬러그} variant="side" />}
            {/* 글을 읽는 동안 옆에서 같이 보이게 — 스크롤해도 따라온다 */}
            {post.해설?.reviews && <ReviewTeaser reviews={post.해설.reviews} />}
          </aside>
        </div>
      </div>
    </div>
  );
}
