/**
 * 지원사업 상세 해설(home_programs.guide) — 2차 가공 때 채우는 선택 필드.
 *
 * 규격은 docs/refine-rules.md 6항과 같다. DB 값은 사람이 아닌 가공 파이프라인이 넣으므로
 * 화면에 쓰기 전에 모양·길이를 한 번 거른다 (이상한 값은 버리고, 비면 해당 칸을 숨긴다).
 */
import { plainText } from "./site";
import { stripTransitionExampleSentences } from "./rental-terms";
import { fitSentences } from "./text-fit";

export interface ProgramGuide {
  /** 상단 4문장 — 누가 · 얼마 · 언제 · 어디서 */
  quick?: { who?: string; amount?: string; when?: string; where?: string };
  /** 공공임대 임대조건 — 보증금·월세·전환 조건 */
  rent?: { deposit?: string; monthly?: string; conversion?: string; note?: string };
  /**
   * 주택형별 표 — 공고문(PDF·HWP)의 임대조건 표를 글자로 풀어 읽은 값 (파이프라인 units.py).
   * 전용면적·세대수·임대보증금·월임대료. 같은 면적이 가군/나군으로 나뉘면 group 으로 구분한다.
   */
  units?: UnitRow[];
  /** 단지 위치 — "1. 건설위치 : 경상북도 구미시 검성로 115" 의 주소 */
  location?: string;
  /** 공공임대 자격 — 소득·자산·자동차 기준 (원문 문장) */
  qualification?: { income?: string; asset?: string; vehicle?: string; note?: string };
  /** 모집 일정 — 접수·서류제출·당첨자발표·계약·입주 */
  schedule?: Record<string, string>;
  /** 자격 체크리스트 (질문형) */
  checklist?: string[];
  /**
   * 체크리스트 항목의 관계 — all: 모두 해당해야 함(기본) / any: 이 중 하나에 해당하면 됨.
   * 사회통합프로그램(외국인등록증 보유 / 귀화자 / 국적취득 3년 이내)처럼 서로 다른 대상을 나열한 사업에
   * "모두 해당하면" 이라고 쓰면 대상인 사람이 자기는 아니라고 오해한다.
   */
  checklistMode?: "all" | "any";
  /** 필요 서류 */
  documents?: string[];
  /** 자주 하는 실수 */
  mistakes?: string[];
  /** 유사 제도 비교 */
  compare?: { name: string; diff: string; slug?: string }[];
  faq?: { q: string; a: string }[];
  /** 사례 — 원문 조건을 가상의 사람에게 적용한 결과 (대상 2 + 비대상 1 권장) */
  examples?: { case: string; eligible: boolean; reason: string }[];
  /** 원문 밖 사실을 보강할 때 단 공식 출처 */
  sources?: { label: string; url: string }[];
  /**
   * 직접 신청해 본 사람들의 후기 요약 — 경험 정보(걸린 기간·절차 팁·막힌 점)만.
   * 금액·자격 같은 사실은 공식 원문 칸에만 둔다. 최대 3개 (docs/refine-rules.md 9항)
   */
  reviews?: ProgramReview[];
  /**
   * 후기에서 확인한 실무 정보 — 본문에 "신청해 본 분들이 알려 준 점" 으로 나온다.
   * 근거가 된 후기(reviews 에 실린 글)의 주소를 단다 (docs/refine-rules.md 12항)
   */
  tips?: { text: string; url: string }[];
  /**
   * 사이트 회원 후기·꿀팁에서 확인한 점 — 화면에 "회원 후기에서 확인한 점" 으로 나오고,
   * 바로 아래 회원 후기 칸(#community)으로 이어진다. 네이버 후기(tips)와 달리 원문 주소가 없다.
   * 파이프라인이 회원 후기를 반영할 때 채운다(guide.site_tips, 최대 4개)
   */
  siteTips?: string[];
  /**
   * 관련 서식·공고문 다운로드 — 원문(복지로 basfrmList 등)이 준 링크. 상세 페이지 오른쪽 카드·본문 하단에
   * "관련 서식 · 공고문" 으로 나온다. 파일을 복사해 두지 않고 출처 사이트 주소로 바로 보낸다.
   * (파이프라인 guide.forms, 최대 8개 — docs/refine-rules.md 6항-2)
   */
  forms?: ProgramForm[];
}

export interface UnitRow {
  /** 단지명 — 표가 단지별로 나뉜 공고(`산본매화1`·`산본가야2`)에만 있다 */
  complex?: string;
  /** 주택형 — 전용면적("26.34㎡")이거나 형 이름("26형")만 적힌 공고도 있다 */
  area: string;
  /** 가군/나군 같은 임대조건 묶음 — 없으면 빈 문자열 */
  group?: string;
  /** 세대수 — 공급계획 표에 있을 때만 */
  households?: number;
  /** 임대보증금 (예: "2,469,000원") */
  deposit?: string;
  /** 월임대료 */
  monthly?: string;
}

export interface ProgramForm {
  /** 파일 이름 (예: "2026년 청년월세 지원 신청서") */
  name: string;
  /** 다운로드할 주소 — https 만 */
  url: string;
}

export interface ProgramReview {
  /** 우리 말로 쓴 1~2문장 요약 (인용 아님) */
  summary: string;
  /** 블로그·사이트 이름 (예: 네이버 블로그) */
  site: string;
  /** 원문 글 제목 (선택) */
  title?: string;
  url: string;
  /** 후기 작성 연월 YYYY-MM */
  date: string;
}

/** 후기 링크 — https 만, 주소 단축·광고 추적 링크는 받지 않는다 */
const BLOCKED_REVIEW_HOST = /(^|\.)(bit\.ly|han\.gl|me2\.kr|url\.kr|t\.co|link\.coupang\.com|coupa\.ng)$/;

export function isReviewUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !BLOCKED_REVIEW_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

/** 서식 다운로드 주소 — https 만. 자격증명·IP·로컬 주소는 받지 않는다 (파이프라인과 같은 기준) */
const IP_HOST = /^\d{1,3}(\.\d{1,3}){3}$/;

export function isFormUrl(url: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return false;
    return u.hostname.includes(".") && u.hostname !== "localhost" && !IP_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

/** 서식 이름이 실제 파일이 아닌 자리표시인가 — `첨부파일없음.hwp` 같은 줄은 버튼으로 내보내지 않는다 */
// 확장자·공백·문장부호를 뗀 이름으로 견준다 (파이프라인 normalize.py 와 같은 목록)
const FORM_PLACEHOLDER_NAMES = new Set([
  "첨부파일없음",
  "첨부파일없습니다",
  "첨부파일이없습니다",
  "첨부파일없슴",
  "첨부파일미첨부",
  "첨부없음",
  "첨부없습니다",
  "첨부없슴",
  "첨부파일",
  "파일없음",
  "서식없음",
  "서식없습니다",
  "별첨없음",
  "미첨부",
  "무첨부",
  "해당없음",
  "해당사항없음",
  "해당사항없슴",
  "없음",
  "na",
  "none",
  "null",
  "placeholder",
]);
const FORM_EXT = /\.(hwp|hwpx|hml|pdf|docx?|xlsx?|pptx?|zip|alz|7z|rar|txt|csv|jpe?g|png|gif|bmp|tiff?)$/i;
const FORM_NAME_NOISE = /[\s.,·、…\-_~'"“”‘’()[\]{}<>|/\\]+/g;

export function isPlaceholderFormName(name: string): boolean {
  const raw = (name || "").trim();
  if (!raw) return false;
  const key = raw.replace(FORM_EXT, "").replace(FORM_NAME_NOISE, "").toLowerCase();
  if (!key) return true;
  return FORM_PLACEHOLDER_NAMES.has(key) || FORM_PLACEHOLDER_NAMES.has(key.replace(/\d+$/, ""));
}

/** 공식 출처로 인정하는 도메인 — 블로그·뉴스 요약은 받지 않는다 (docs/content-quality.md 4항) */
const OFFICIAL_HOST = /(^|\.)(go\.kr|or\.kr|law\.go\.kr|bokjiro\.go\.kr|gov\.kr|work24\.go\.kr|k-startup\.go\.kr|youthcenter\.go\.kr|nhis\.or\.kr|nps\.or\.kr|kosaf\.go\.kr)$/;

export function isOfficialUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && OFFICIAL_HOST.test(u.hostname);
  } catch {
    return false;
  }
}

/** 작성 연월이 24개월보다 오래된 후기 — 제도가 바뀌었을 수 있어 화면에 내지 않는다 (규칙 9항 '최근 2년') */
const MAX_AGE_MONTHS = 24;

export function recentReviews(reviews: ProgramReview[], now: Date = new Date()): ProgramReview[] {
  return reviews.filter((r) => {
    const [y, m] = r.date.split("-").map(Number);
    if (!y || !m) return false;
    return (now.getFullYear() - y) * 12 + (now.getMonth() + 1 - m) <= MAX_AGE_MONTHS;
  });
}

const str = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  // 공고문 표 한 행이 글자로 붙어 온 경우(`… 이하이고 | 북한이탈주민등록확인서 | X | 시·군·구청`)는
  // 첫 칸(문장)만 쓴다 — 옛 해설이 DB에 남아 있어도 화면에 표 조각이 보이지 않게(2026-12-05).
  const first = v.includes("|") ? v.split("|")[0].trim() : v;
  if (v.includes("|") && first.length < 8) return undefined; // 표 머리만 남은 조각
  const t = plainText(first);
  return t ? t.slice(0, max) : undefined;
};

const list = (v: unknown, max: number, each: number): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = v.map((x) => str(x, each)).filter((x): x is string => !!x).slice(0, max);
  return out.length ? out : undefined;
};

/**
 * 놓치기 쉬운 점(guide.mistakes) — 함정 블록이 한 줄로 그리는 문장들.
 *
 * 2026-12-15: 공고문의 상호전환 **예시** 문장("300만원을 더 내면 월 15,000원이 줄어듭니다")은 걷어 내고,
 * 길면 글자 수가 아니라 문장 끝에서 자른다 (상세 함정 블록과 같은 규칙 — lib/detail-blocks.ts).
 */
const mistakeList = (v: unknown, max: number, each: number): string[] | undefined => {
  if (!Array.isArray(v)) return undefined;
  const out = v
    .map((x) => str(x, 1000)) // 표 조각·HTML·공백 정리는 공통 규칙(str)에 맡긴다
    .map((x) => (x ? fitSentences(stripTransitionExampleSentences(x), each) : ""))
    .filter((x) => !!x)
    .slice(0, max);
  return out.length ? out : undefined;
};

/**
 * 같은 경험을 두 칸에 또 쓰지 않았는지 — 문장을 그대로 옮겼거나 앞머리만 같은 경우.
 * 상세에서 "장려금은 달마다 다시 행정복지센터에 가서…" 같은 문장이 해설(tips)·후기 카드·후기 칸에
 * 세 번 보이던 문제를 막는다. 두 칸을 모두 남기면 새 정보가 없고 자동 생성 티만 난다.
 */
function sameGist(a: string, b: string): boolean {
  const norm = (s: string) => s.replace(/[\s.,\u00b7\u2026!?"'()[\]~-]/g, "");
  const na = norm(a);
  const nb = norm(b);
  if (!na || !nb) return false;
  if (na.includes(nb) || nb.includes(na)) return Math.min(na.length, nb.length) >= 20;
  return na.length >= 25 && nb.length >= 25 && na.slice(0, 25) === nb.slice(0, 25);
}

/** DB jsonb → 화면용. 쓸 만한 내용이 하나도 없으면 null */
export function parseGuide(raw: unknown): ProgramGuide | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const g = raw as Record<string, unknown>;
  const q = (g.quick && typeof g.quick === "object" ? g.quick : {}) as Record<string, unknown>;
  const quick = { who: str(q.who, 200), amount: str(q.amount, 200), when: str(q.when, 200), where: str(q.where, 200) };
  const hasQuick = Object.values(quick).filter(Boolean).length >= 3; // 4문장 중 3개 이상일 때만

  const obj = (value: unknown, keys: readonly string[]): Record<string, string> | undefined => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
    const source = value as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const key of keys) {
      const v = str(source[key], 400);
      if (v) out[key] = v;
    }
    return Object.keys(out).length ? out : undefined;
  };
  const rent = obj(g.rent, ["deposit", "monthly", "conversion", "note"]);
  // 주택형별 표 — 모양이 맞는 행만 (면적이 있고, 보증금·월세 중 하나 이상)
  const units: UnitRow[] = Array.isArray(g.units)
    ? g.units
        .map((row) => {
          const o = (row ?? {}) as Record<string, unknown>;
          const area = typeof o.area === "string" ? o.area.trim().slice(0, 12) : "";
          const deposit = typeof o.deposit === "string" ? o.deposit.trim().slice(0, 20) : undefined;
          const monthly = typeof o.monthly === "string" ? o.monthly.trim().slice(0, 20) : undefined;
          if (!area || (!deposit && !monthly)) return null;
          const households = typeof o.households === "number" && o.households > 0 && o.households <= 5000 ? o.households : undefined;
          const group = typeof o.group === "string" ? o.group.trim().slice(0, 4) : undefined;
          const complex = typeof o.complex === "string" ? o.complex.trim().slice(0, 20) : undefined;
          return { area, ...(complex ? { complex } : {}), ...(group ? { group } : {}), ...(households ? { households } : {}), ...(deposit ? { deposit } : {}), ...(monthly ? { monthly } : {}) };
        })
        .filter((row): row is UnitRow => !!row)
        .slice(0, 12)
    : [];
  const location = str(g.location, 90);
  const qualification = obj(g.qualification, ["income", "asset", "vehicle", "note"]);
  const schedule = obj(g.schedule, ["접수", "방문접수", "현장접수", "서류심사발표", "서류제출대상자발표", "서류제출", "당첨자발표", "계약", "입주예정", "마감"]);

  const compare = Array.isArray(g.compare)
    ? g.compare
        .map((c) => {
          const o = (c ?? {}) as Record<string, unknown>;
          const name = str(o.name, 60);
          const diff = str(o.diff, 300);
          const slug = typeof o.slug === "string" && /^[\w가-힣-]{1,200}$/.test(o.slug) ? o.slug : undefined;
          return name && diff ? { name, diff, ...(slug ? { slug } : {}) } : null;
        })
        .filter((c): c is NonNullable<typeof c> => !!c)
        .slice(0, 4)
    : [];

  const faq = Array.isArray(g.faq)
    ? g.faq
        .map((f) => {
          const o = (f ?? {}) as Record<string, unknown>;
          const qq = str(o.q, 120);
          const a = str(o.a, 600);
          return qq && a ? { q: qq, a } : null;
        })
        .filter((f): f is NonNullable<typeof f> => !!f)
        .slice(0, 10)
    : [];

  const examples = Array.isArray(g.examples)
    ? g.examples
        .map((e) => {
          const o = (e ?? {}) as Record<string, unknown>;
          const c = str(o.case, 150);
          const reason = str(o.reason, 200);
          return c && reason && typeof o.eligible === "boolean" ? { case: c, eligible: o.eligible, reason } : null;
        })
        .filter((e): e is NonNullable<typeof e> => !!e)
        .slice(0, 4)
    : [];

  const sources = Array.isArray(g.sources)
    ? g.sources
        .map((x) => {
          const o = (x ?? {}) as Record<string, unknown>;
          const label = str(o.label, 60);
          const url = typeof o.url === "string" ? o.url.trim() : "";
          return label && isOfficialUrl(url) ? { label, url } : null;
        })
        .filter((x): x is NonNullable<typeof x> => !!x)
        .slice(0, 6)
    : [];

  const reviews = Array.isArray(g.reviews)
    ? g.reviews
        .map((x) => {
          const o = (x ?? {}) as Record<string, unknown>;
          const summary = str(o.summary, 400); // 규칙 9항: 1~4문장(400자)까지
          const site = str(o.site, 30);
          const title = str(o.title, 80);
          const url = typeof o.url === "string" ? o.url.trim() : "";
          const date = typeof o.date === "string" && /^20\d{2}-(0[1-9]|1[0-2])/.test(o.date) ? o.date.slice(0, 7) : "";
          return summary && site && date && isReviewUrl(url) ? { summary, site, url, date, ...(title ? { title } : {}) } : null;
        })
        .filter((x): x is NonNullable<typeof x> => !!x)
        .slice(0, 3)
    : [];

  // 팁은 화면에 보이는 후기를 근거로 한 것만 (2년 넘어 숨겨질 후기는 화면에서 따로 거른다)
  // 후기 카드에 이미 같은 문장이 있으면 팁에서 뺀다 — 바로 아래 후기 칸과 같은 말이 두 번 보인다
  const reviewUrls = new Set(reviews.map((r) => r.url));
  const visibleReviews = recentReviews(reviews); // 화면에 실제로 보이는 후기(2년 이내)만 견준다
  const tips = Array.isArray(g.tips)
    ? g.tips
        .map((x) => {
          const o = (x ?? {}) as Record<string, unknown>;
          const text = str(o.text, 200);
          const url = typeof o.url === "string" ? o.url.trim() : "";
          if (!text || !reviewUrls.has(url)) return null;
          if (visibleReviews.some((r) => sameGist(text, r.summary))) return null;
          return { text, url };
        })
        .filter((x): x is NonNullable<typeof x> => !!x)
        .slice(0, 5)
    : [];

  // 사이트 회원 후기에서 확인한 점 — 네이버 후기(tips)와 따로 둔다(근거가 사이트 안에 있다)
  const siteTips = Array.isArray(g.site_tips)
    ? g.site_tips
        .map((x) => str(typeof x === "string" ? x : ((x ?? {}) as Record<string, unknown>).text, 200))
        .filter((x): x is string => !!x)
        .slice(0, 4)
    : [];

  // 관련 서식·공고문 — 이름과 주소가 다 있는 항목만, 같은 주소는 한 번만. https 가 아니거나
  // 이름이 자리표시(첨부파일없음.hwp 등)면 버린다
  const forms: ProgramForm[] = [];
  if (Array.isArray(g.forms)) {
    const seenFormUrls = new Set<string>();
    for (const x of g.forms) {
      const o = (x ?? {}) as Record<string, unknown>;
      const name = str(o.name, 100);
      const url = typeof o.url === "string" ? o.url.trim() : "";
      if (!name || isPlaceholderFormName(name) || !isFormUrl(url) || seenFormUrls.has(url)) continue;
      seenFormUrls.add(url);
      forms.push({ name, url });
      if (forms.length >= 8) break;
    }
  }

  const checklist = list(g.checklist, 8, 150);
  const modeRaw = g.checklist_mode ?? g.checklistMode;
  const checklistMode: "all" | "any" = modeRaw === "any" ? "any" : "all";

  const guide: ProgramGuide = {
    ...(hasQuick ? { quick } : {}),
    ...(rent ? { rent } : {}),
    ...(units.length ? { units } : {}),
    ...(location ? { location } : {}),
    ...(qualification ? { qualification } : {}),
    ...(schedule ? { schedule } : {}),
    checklist,
    ...(checklist ? { checklistMode } : {}),
    documents: list(g.documents, 10, 120),
    mistakes: mistakeList(g.mistakes, 5, 250),
    ...(compare.length ? { compare } : {}),
    ...(faq.length ? { faq } : {}),
    ...(examples.length ? { examples } : {}),
    ...(sources.length ? { sources } : {}),
    ...(reviews.length ? { reviews } : {}),
    ...(tips.length ? { tips } : {}),
    ...(siteTips.length ? { siteTips } : {}),
    ...(forms.length ? { forms } : {}),
  };
  const filled = Object.values(guide).some((v) => v !== undefined);
  return filled ? guide : null;
}
