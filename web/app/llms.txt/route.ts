import { fetchProgramStats, listProgramsForLlms } from "@/lib/db";
import { CATEGORY_PAGES, SITE_DESCRIPTION, SITE_NAME, SITE_URL, SIDO_LIST, plainText } from "@/lib/site";
import { isThinListing } from "@/lib/ad-policy";
import { normalizeSido } from "@/lib/regions";
import { applyWindow, rentalLine } from "@/lib/rental-terms";

// AI 검색(ChatGPT·Claude·Perplexity 등)이 사이트 구조를 빠르게 파악하도록 하는 안내문 (llmstxt.org 형식)
export const revalidate = false; // 배포 때 만든 안내문을 그대로 (시간 갱신 없음 — docs/isr-cache.md)

// 예시 주소의 한글 값은 퍼센트 인코딩해서 싣는다 — `cat=국민임대` 를 그대로 호출하면 400 + 0바이트가
// 와서, 이 안내문을 복사한 에이전트가 빈 응답을 받았다(2026-12-14 점검, `?cat=%EA%B5%AD…` 는 200).
const CAT_EXAMPLE = encodeURIComponent("국민임대");

// 대표 질문 — 2026-12-22 새로 올라온 공고 가운데 많이 찾는 것. 지금 목록에 남아 있는 공고만 싣는다.
const FEATURED_QUESTIONS: { q: string; a: string; slug: string }[] = [
  {
    q: "제52차 장기전세주택 접수 일정은? (순위별)",
    a: "1순위 2027년 1월 14~15일, 2순위 1월 18일, 3·4순위 1월 19일에 SH 인터넷청약시스템(i-sh.co.kr/app)에서 순위별로 접수합니다. 전세금은 1억 5,600만원~13억 8,840만원이고 월세는 없습니다.",
    slug: "sh-315155",
  },
  {
    q: "제9차 장기전세주택2(미리내집) 신청 자격과 출산 혜택은?",
    a: "공고일 현재 서울시에 거주하는 무주택세대구성원인 신혼부부(혼인 7년 이내)·예비신혼부부가 대상입니다. 접수는 2027년 1월 4~6일이고 전세금은 2억 5,506만원~13억 8,840만원, 출산 가구는 거주기간 연장(최대 20년)·보증금 할인 등의 혜택이 있습니다.",
    slug: "sh-315160",
  },
  {
    q: "충주 더푸른 리버뷰·호암부강 동호지정 접수는 언제 어디서 하나요?",
    a: "2026년 12월 29일(더푸른 리버뷰 101동 215호)·12월 30일(호암부강 101동 217호) 10:00~15:00 현장 접수만 받습니다. 선착순 동호지정 후 당일 계약이며 보증금 215만원~687만원·월 3만원~8만원입니다.",
    slug: "lh-2015122300021233",
  },
  {
    q: "경남 4차 신혼·신생아 매입임대Ⅰ 87호는 어느 지역 주택인가요?",
    a: "창원 25호, 진주 2호, 사천 5호, 김해 50호, 양산 5호로 9개 주택군 87호입니다. 접수는 2026년 12월 28~30일 LH청약플러스에서 받고 보증금 462만 5,000원~1,363만원·월 6만 7,910원~33만 4,390원입니다.",
    slug: "lh-2015122300021231",
  },
];

export async function GET() {
  const [programs, stats] = await Promise.all([
    listProgramsForLlms().catch(() => []),
    fetchProgramStats().catch(() => []),
  ]);
  const regionCounts = stats.reduce<Record<string, number>>((acc, row) => {
    const sido = row.region ? normalizeSido(row.region) : null;
    if (sido) acc[sido] = (acc[sido] ?? 0) + (Number(row.cnt) || 0);
    return acc;
  }, {});
  const listedSlugs = new Set(programs.map((p) => p.slug));
  const featured = FEATURED_QUESTIONS.filter((item) => listedSlugs.has(item.slug));
  const lines: string[] = [
    `# ${SITE_NAME}`,
    "",
    `> ${SITE_DESCRIPTION}`,
    "",
    `${SITE_NAME}는 공사 공식 사이트가 아니며, LH·SH·GH가 공개한 모집공고를 모아 정리합니다.`,
    "공고마다 원문 주소와 공고문 첨부를 함께 제공하고, 보증금·자격·일정·준비서류는 공고문에서 확인한 값만 표시합니다.",
    "신청·문의는 각 페이지의 공고 원문에서 합니다.",
    `운영: 민간 개인 서비스 (소개: ${SITE_URL}/about, 문의: ${SITE_URL}/contact)`,
    "",
    "## 핵심 경로",
    "",
    `- [지금 신청 가능한 공고](${SITE_URL}/open): 접수 기간이 남은 공고만 마감 임박 순으로 모았습니다.`,
    `- [전체 공고](${SITE_URL}/): 지역·유형별 검색`,
    `- [새 공고·마감 임박](${SITE_URL}/latest): 최근 7일 새 공고와 접수 기한이 가까운 공고`,
    `- [계산기](${SITE_URL}/calculator): 보증금·월세 전환, 소득·자산 자격 — 아래 계산기 항목의 URL 파라미터로 조건을 담아 바로 계산할 수 있습니다.`,
    `- [유형 비교](${SITE_URL}/compare): 행복주택·국민임대·영구임대·전세임대·매입임대를 나란히 비교한 글`,
    `- [공고문·서식 안내](${SITE_URL}/post/{슬러그}/download?i=0): 파일이 어느 공고의 무엇인지, 준비 서류와 함께 안내한 뒤 공사 원문으로 연결`,
    `- [청약 팁·경험](${SITE_URL}/community): 청약해 본 사람의 팁과 건의`,
    "",
    ...(featured.length
      ? [
          "## 대표 질문",
          "",
          ...featured.flatMap((item) => [
            `### ${item.q}`,
            `${item.a} → ${SITE_URL}/post/${encodeURIComponent(item.slug)}`,
            "",
          ]),
        ]
      : []),
    "## 계산기 (주소에 조건을 실어 바로 계산할 수 있습니다)",
    "",
    `### 보증금 ↔ 월세 전환 계산기 — ${SITE_URL}/calculator/deposit`,
    "",
    "공고문의 전환 이율로 임대보증금을 월임대료로(또는 반대로) 바꿀 때 달라지는 월 임대료를 계산합니다.",
    "계산식: 보증금 → 월세는 `옮긴 금액 × 연이율 ÷ 12`(1만원 단위 반올림), 월세 → 보증금은 `낮출 월세 × 12 ÷ 연이율`.",
    "기본 이율은 3.5%(보증금→월세)·7%(월세→보증금)이고, 2026-11-13 GH 국민임대 공고에서 확인한 값입니다. 공고마다 다르니 공고문의 '임대조건' 표를 확인하세요.",
    `- 예: ${SITE_URL}/calculator/deposit?deposit=200000000&monthly=150000&move=10000000&rate=3.5&limit=20000000&mode=toMonthly&cat=${CAT_EXAMPLE}`,
    "- 파라미터: deposit 현재 임대보증금(원) · monthly 현재 월임대료(원) · move 옮길 금액(원) · rate 연 전환 이율(%) · limit 전환 한도(원, 선택) · mode=toMonthly|toDeposit · cat=공급 유형(선택)",
    "- 주소의 한글 값(cat·region 등)은 퍼센트 인코딩(UTF-8)해서 보내세요. 인코딩하지 않으면 400 으로 빈 응답이 옵니다.",
    "- 참고값: 보증금 1,000만원을 3.5%로 옮기면 월 3만원(연 36만원) 감소, 3,000만원이면 월 9만원 감소. 전환 한도가 있으면 한도까지만 계산하고 '전환 한도 적용'을 표시합니다.",
    "",
    `### 소득·자산 자격 체크기 — ${SITE_URL}/calculator/eligibility`,
    "",
    "가구원수·월평균소득(세전)·총자산·자동차가액으로 행복주택·국민임대·영구임대 중 신청 가능한 유형을 판정합니다.",
    "기준은 2026년 공고문의 전년도 도시근로자 가구원수별 월평균소득표와 유형별 자산·자동차 한도입니다.",
    `- 예: ${SITE_URL}/calculator/eligibility?household=2&income=4500000&asset=150000000&vehicle=0&cat=${CAT_EXAMPLE}`,
    "- 파라미터: household 가구원수(1~7) · income 월평균소득(원) · asset 총자산(원) · vehicle 자동차가액(원, 없으면 0) · cat=공급 유형(선택)",
    "- 2026년 기준 100% 월평균소득: 1인 3,813,363원 · 2인 5,866,270원 · 3인 8,168,429원 · 4인 8,802,202원 · 5인 9,326,985원 · 6인 9,906,263원 (7인 이상은 6인 기준 + 1인당 579,278원)",
    "- 완화: 행복주택 1인 120%·2인 110%(맞벌이 120%), 국민임대·영구임대 1인 90%·2인 80%",
    "- 자산 한도(2026): 행복주택 청년 총자산 2억 5,100만원, 신혼부부·한부모가족 3억 4,500만원, 국민임대 3억 4,500만원. 자동차는 4,542만원 이하",
    "- 결과의 '가능'은 소득·자산 기준만 통과했다는 뜻입니다. 무주택세대구성원·청약통장 순위 등 추가 요건과 사회보장정보시스템 검증이 있습니다.",
    "",
    "## 공고문·서식",
    "",
    `- 각 공고의 공식 문서는 ${SITE_URL}/post/{slug}/download?i=0 에서 안내합니다. 파일이 어느 공고의 무엇인지, 함께 준비할 서류와 놓치기 쉬운 점을 먼저 보여 주고 공사 원본 주소로 연결합니다.`,
    "",
    "## 공급 유형별",
    "",
    ...CATEGORY_PAGES.map((c) => `- [${c.label}](${SITE_URL}/category/${c.slug}): ${c.intro}`),
    "",
    "## 지역별",
    "",
    ...SIDO_LIST.filter((s) => !isThinListing(regionCounts[s] ?? 0)).map(
      (s) => `- [${s} 공고](${SITE_URL}/region/${encodeURIComponent(s)})`
    ),
    "",
    "## 유형 비교",
    "",
    `- [행복주택 vs 국민임대](${SITE_URL}/compare/happy-vs-national): 대상·소득 기준·거주기간 비교. 행복주택은 계층별(청년 10년·신혼 10~14년·고령 20년), 국민임대는 30년 임대의무기간입니다.`,
    `- [국민임대 vs 영구임대](${SITE_URL}/compare/national-vs-permanent): 임대료는 국민임대 시세 60~80%, 영구임대 30% 수준. 영구임대는 수급자·차상위 등 대상이 정해져 있습니다.`,
    `- [전세임대 vs 매입임대](${SITE_URL}/compare/jeonse-vs-purchase): 전세임대는 입주자가 찾은 전셋집을 공사가 계약해 재임대하고, 매입임대는 공사가 매입한 주택에 입주합니다.`,
    "",
    "## 공고",
    "",
    `- 전체 공고 JSON: ${SITE_URL}/api/programs?limit=100&offset=0 — 응답의 \`total\` 이 조건에 맞는 전체 건수이고, \`offset\` 을 다음 값으로 넘기면 다음 장입니다. \`limit\`(또는 pageSize)은 최대 200 입니다.`,
    "- 각 레코드에는 \`detailUrl\`(이 사이트 상세 주소)과 \`applyStart\`·\`applyEnd\`(접수 시작·마감일, 있는 경우), \`qualification\`(지원 대상 한 줄), \`conversionRate\`(공고문 전환 이율 %, 있는 경우)가 함께 옵니다. 상세의 임대보증금·월임대료는 \`fields.보증금\`·\`fields.월세\`(원)입니다.",
    "",
    ...programs.map((p) => {
      const where = p.region && p.region !== "전국" ? p.region : "전국";
      // 2026-12-05: 각 줄을 "유형 · 보증금 · 월세 · 접수기간" 으로 — 예전엔 공고문 첫 문장(상투 안내문)이 붙어
      //   에이전트가 인용할 숫자가 없었다(`‘19.9.27일 이후 중복선정이 되지 않으며 …`).
      // 2026-12-06: 단지와 마감일을 더해 "단지/공고명 · 보증금/월세 · 마감일 · 주소" 한 줄이 되게 한다.
      //   마감일이 있는데 접수기간이 비는 공고(`sh-314244`)도 줄에서 기한을 알 수 있게 된 것이 목적.
      const terms = rentalLine({
        depositMin: p.deposit_min,
        depositMax: p.deposit_max,
        rentMin: p.rent_min,
        rentMax: p.rent_max,
      });
      const window = applyWindow(p.apply_start, p.apply_end);
      const deadline = (p.apply_end || p.deadline || "").slice(0, 10);
      const kind = p.category ?? "";
      const complex = (p.complex_name ?? "").trim();
      const facts = [
        where,
        kind,
        // 단지 이름이 공고명에 이미 들어 있으면 두 번 적지 않는다
        complex && !p.name.includes(complex) ? complex : "",
        // 임대료(보증금·월세)와 마감을 **둘 다** 적는다 — 접수기간이 있어도 마감일을 따로 알 수 있게 (2026-12-07)
        terms || p.amount || "",
        window ? `접수 ${window}` : "",
        deadline ? `마감 ${deadline}` : "",
        !window && !deadline ? "기간 확인" : "",
      ].filter(Boolean);
      const name = p.name.replace(/\[/g, "(").replace(/\]/g, ")");
      const desc = facts.length ? facts.join(" · ") : plainText(p.summary) || "공공임대 공고";
      return `- [${name}](${SITE_URL}/post/${encodeURIComponent(p.slug)}): ${desc}`;
    }),
    "",
    `사이트맵: ${SITE_URL}/sitemap.xml`,
  ];
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "s-maxage=3600, stale-while-revalidate=86400" },
  });
}
