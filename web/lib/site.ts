import { categoryLabel } from "./constants";

/** 사이트 기본 정보 — URL·이름을 한 곳에서 관리 */
export const SITE_URL = (process.env.NEXT_PUBLIC_URL || "https://home.mmiinngg.com").replace(/\/$/, "");
export const SITE_NAME = "공공임대모아";
export const SITE_DESCRIPTION =
  "LH·SH·GH 공공임대주택 모집공고를 한곳에 모아, 보증금·월세와 신청 자격을 쉬운 말로 정리했어요.";

// 시도 목록은 lib/regions.ts 가 소유한다 (URL 키·DB 표기·순서를 한 곳에서)
export { SIDO_LIST } from "./regions";

/** 공급 유형별 고정 주소 페이지 (/category/[slug]) — 순서는 메인 아이콘 순서(색) 그대로 */
export interface CategoryPage {
  slug: string;
  /** DB category 값 */
  category: string;
  /** 화면에 보이는 이름 */
  label: string;
  /** 페이지 소개 (해요체) */
  intro: string;
  keywords: string[];
}

export const CATEGORY_PAGES: CategoryPage[] = [
  {
    slug: "haengbok",
    category: "행복주택",
    label: "행복주택",
    intro:
      "대학생·청년·신혼부부에게 시세보다 낮은 임대료로 공급하는 주택이에요. 계층마다 소득·자산 기준이 달라, 내가 어느 계층으로 신청할 수 있는지 먼저 확인해 보세요.",
    keywords: ["행복주택", "행복주택 신청자격", "청년 행복주택", "신혼부부 행복주택", "행복주택 보증금"],
  },
  {
    slug: "national",
    category: "국민임대",
    label: "국민임대",
    intro:
      "무주택 서민의 주거 안정을 위해 30년 이상 장기로 빌려주는 임대주택이에요. 소득·자산 기준과 청약통장 순위를 함께 봐야 합니다.",
    keywords: ["국민임대", "국민임대 신청자격", "국민임대 소득기준", "국민임대 보증금", "국민임대 예비입주자"],
  },
  {
    slug: "permanent",
    category: "영구임대",
    label: "영구임대",
    intro:
      "기초생활수급자·차상위계층 등 주거취약계층에게 아주 낮은 임대료로 공급하는 주택이에요. 자격 요건이 까다로운 만큼 준비서류를 꼼꼼히 챙겨야 합니다.",
    keywords: ["영구임대", "영구임대 신청자격", "영구임대 예비입주자", "수급자 영구임대", "영구임대 임대료"],
  },
  {
    slug: "purchase",
    category: "매입·전세임대",
    label: "매입·전세임대",
    intro:
      "공사가 기존 주택을 사들이거나 전세를 구해 저렴하게 다시 빌려주는 방식이에요. 원하는 지역의 집을 직접 골라 신청할 수 있는 경우가 많습니다.",
    keywords: ["매입임대", "전세임대", "매입임대 신청자격", "전세임대 신청방법", "청년 매입임대"],
  },
  {
    slug: "jeonse",
    category: "장기전세·안심주택",
    label: "장기전세·안심주택",
    intro:
      "전세처럼 살면서 시세보다 낮은 보증금으로 오래 거주하는 주택이에요. 보증금을 월세로 돌리거나, 반대로 월세를 보증금으로 바꿀 수 있는 조건이 붙습니다.",
    keywords: ["장기전세", "장기안심주택", "안심주택", "보증금지원형 장기안심주택", "전세임대 전환"],
  },
  {
    slug: "newlywed",
    category: "신혼희망타운",
    label: "신혼희망타운",
    intro:
      "신혼부부·예비신혼부부를 위해 아이 키우기 좋은 곳에 짓는 분양·임대 주택이에요. 신청 자격과 소득 기준이 일반 공공임대와 다릅니다.",
    keywords: ["신혼희망타운", "신혼희망타운 신청자격", "신혼부부 공공주택", "신혼희망타운 소득기준"],
  },
];

export function categoryPageBySlug(slug: string): CategoryPage | undefined {
  return CATEGORY_PAGES.find((c) => c.slug === slug);
}

export function categoryPageByCategory(category: string): CategoryPage | undefined {
  return CATEGORY_PAGES.find((c) => c.category === category);
}

/** 마크다운 기호(**굵게**, `코드`)를 걷어낸 평문 */
export function plainText(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** 메타 설명용 — 평문화 후 길이 제한 */
export function metaDescription(s: string | null | undefined, max = 150): string {
  const t = plainText(s);
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

/**
 * 운영자 정보 — 소개·문의·개인정보처리방침·약관이 함께 쓴다.
 * 배포 환경변수로 채운다. 비어 있으면 화면에 "준비 중"으로 보인다.
 */
export const OPERATOR = {
  /** 운영자 이름 또는 상호 */
  name: process.env.NEXT_PUBLIC_OPERATOR_NAME || "evan",
  /** 문의·개인정보 보호책임자 연락 이메일 */
  email: process.env.NEXT_PUBLIC_CONTACT_EMAIL || "",
};

/** 신뢰 페이지 4종 — 푸터·사이트맵이 같은 목록을 쓴다 */
export const TRUST_PAGES = [
  { href: "/about", label: "서비스 소개" },
  { href: "/contact", label: "문의·오류 신고" },
  { href: "/terms", label: "이용약관" },
  { href: "/privacy", label: "개인정보처리방침" },
] as const;

/** 방침·약관 시행일 — 내용을 바꾸면 함께 고친다 */
export const POLICY_EFFECTIVE_DATE = "2026-11-30";

/** 카테고리 이름을 URL 슬러그로 — 사이트맵·푸터가 쓴다 */
export function categorySlug(category: string): string {
  return CATEGORY_PAGES.find((c) => c.category === category)?.slug ?? "";
}

export { categoryLabel };
