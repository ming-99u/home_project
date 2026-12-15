/**
 * 상세 페이지 인터랙티브 칸의 재료 — 함정·기준 변경·자가진단·서류 체크리스트.
 *
 * DB 는 home_programs.pitfalls / year_changes / self_check_items / checklist_docs (migration 022) 에 담고,
 * 아직 채우지 않은 63개 글은 **있는 데이터로만** 보조한다 (없는 사실을 만들지 않는다):
 *
 *   함정      home_programs.pitfalls → guide.mistakes (2차 가공이 쓴 "이런 점을 많이 놓쳐요")
 *   기준 변경  home_programs.year_changes → guide.year_changes
 *   자가진단   self_check_items → guide.checklist (예/아니오 질문) → elig_* 요건 → target bullet
 *   서류      checklist_docs → guide.documents → 원문(대상·요약)에 적힌 서류 이름
 *
 * 이 파일은 DB·Next 를 모르는 순수 함수만 둔다 (node 테스트가 typescript 로 그대로 돌린다).
 */
import { stripTransitionExampleSentences } from "./rental-terms";
import { splitAtClause, fitSentences } from "./text-fit";

export interface Pitfall {
  title: string;
  /** 비어 있으면 제목 한 줄로만 보여 준다 */
  detail: string;
}

export interface YearChange {
  item: string;
  before: string;
  after: string;
  note?: string;
}

export interface SelfCheckItem {
  question: string;
  hint?: string;
}

/** 계산기 결과 아래에 붙는 지원사업 카드 한 건 (lib/calc-next-steps.ts 가 DB 에서 채운다) */
export interface CalcNextStep {
  slug: string;
  name: string;
  category: string;
  /** 지원 내용 한 줄 (없으면 빈 문자열) */
  amount: string;
  /** "11월 20일까지" 같은 신청 기간 문구 */
  deadlineText: string;
  /** D-13 / 오늘 마감 / 상시 / 마감 */
  dday: string;
  closed: boolean;
  /** 핵심 준비서류 (최대 3) — 공고의 서류 칸이 없으면 빈 배열 */
  docs: string[];
}

export interface DetailBlocks {
  /** 자주 막히는 함정 · 탈락 사유 (최대 5) */
  pitfalls: Pitfall[];
  /** pitfalls 를 어디서 가져왔는지 — 화면 문구(출처 안내)에 쓴다 */
  pitfallsSource: "db" | "guide" | "mixed" | "none";
  /** 전년 대비 바뀐 기준 (최대 5) */
  yearChanges: YearChange[];
  /** 내 조건 자가진단 문항 (최대 6) */
  selfChecks: SelfCheckItem[];
  /** 문항의 관계 — all: 모두 해당 / any: 이 중 하나 */
  selfCheckMode: "all" | "any";
  /** 서류 준비 체크리스트 (최대 12) */
  docs: string[];
  docsSource: "db" | "guide" | "text" | "none";
}

const LIMITS = { pitfalls: 3, yearChanges: 5, selfChecks: 6, docs: 12 };
/** 화면에 보여 줄 함정 수 — db(pitfalls) + guide(mistakes) 를 합친 뒤의 상한 (2026-12-13) */
const PITFALLS_SHOWN = 5;
/** 함정 한 줄의 길이 — 제목 80자·설명 220자 (2026-12-15 부터 글자 수가 아니라 문장 끝에서 자른다) */
const PITFALL_CHARS = { title: 80, detail: 220 };

/** 태그·엔티티를 걷어내고 한 줄로 (길이는 부르는 쪽이 fitSentences 로 맞춘다) */
function plain(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return raw
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .replace(/\s*\n+\s*/g, " ")
    .trim();
}

/** 태그·엔티티를 걷어내고 한 줄로, 길면 **문장 끝에서** 자른다 (2026-12-15) */
function line(raw: unknown, max: number): string {
  return fitSentences(plain(raw), max);
}

const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

// ── 함정 ────────────────────────────────────────────────────

/**
 * 함정 목록. DB(pitfalls)는 규격상 3개까지지만, guide.mistakes 를 대신 보여 줄 때는 이미 실린 5개를
 * 잘라 버리지 않는다 (있던 내용을 숨기는 셈이 된다) — limit 으로 받는다.
 *
 * 2026-12-15: 항목이 길면 제목 칸에서 **문장 끝**까지만 보여 주고 나머지는 설명 칸으로 넘긴다.
 * 예전에는 글자 수로 80자에서 잘라 "…청약의사가 없는 것으로 보고 제…" 처럼 어절 중간이 끊겼다
 * (라이브 39건 중 9건). 공고문의 상호전환 **예시** 문장("300만원을 더 내면 월 15,000원이
 * 줄어듭니다")은 확인 포인트에서 걷어 낸다.
 */
export function parsePitfalls(raw: unknown, limit = LIMITS.pitfalls): Pitfall[] {
  const out: (Pitfall | null)[] = asArray(raw).map((x) => {
    if (typeof x === "string") return pitfallFromText(x);
    if (!x || typeof x !== "object") return null;
    const o = x as Record<string, unknown>;
    const titleSource = stripTransitionExampleSentences(plain(o.title ?? o.name ?? o.reason));
    const detailSource = stripTransitionExampleSentences(plain(o.detail ?? o.body ?? o.how));
    if (titleSource) return splitPitfall(titleSource, detailSource);
    return detailSource ? splitPitfall(detailSource, "") : null;
  });
  return out.filter((p): p is Pitfall => !!p).slice(0, limit);
}

/**
 * 문장 하나짜리 항목(guide.mistakes) → 제목 + 설명.
 * 첫 문장이 제목 칸에 들어가고 남는 문장은 설명으로 간다 — 잘라 버리지 않는다.
 */
function pitfallFromText(raw: string): Pitfall | null {
  const text = stripTransitionExampleSentences(plain(raw));
  return text ? splitPitfall(text, "") : null;
}

/**
 * 제목·설명 두 찬으로 나누기 — 제목이 제한을 넘으면 문장 끝(없으면 절 경계)에서 나누고,
 * 나눠 낸 나머지는 **설명 칸 맨 앞**에 붙인다. 제목을 `…` 로 끊지 않는 것이 목적이다.
 */
function splitPitfall(titleSource: string, detailSource: string): Pitfall | null {
  const text = titleSource.trim();
  if (!text) return null;
  const join = (value: string) => fitSentences(value, PITFALL_CHARS.detail);
  const title = fitSentences(text, PITFALL_CHARS.title);
  if (!title.endsWith("…")) {
    const rest = text.slice(title.length).trim();
    const detail = [rest, detailSource].filter(Boolean).join(" ");
    return { title, detail: detail ? join(detail) : "" };
  }
  // 문장 끝이 없어 낱말 중간에서 끊겨야 하는 글 — 끊는 대신 다음 칸으로 넘긴다
  const [head, tail] = splitAtClause(text, PITFALL_CHARS.title);
  if (!head || !tail) return { title, detail: detailSource ? join(detailSource) : "" };
  const detail = [tail, detailSource].filter(Boolean).join(" ");
  return { title: head, detail: detail ? join(detail) : "" };
}

/**
 * 함정 두 목록 합치기 — 제목이 같은 것만 빼고 db 를 앞에 둔다 (2026-12-13).
 *
 * AI 가 `pitfalls` 를 쓰면 화면은 그것만 그려, 원문에서 뽑아 둔 `guide.mistakes` 가 저장돼 있어도
 * 보이지 않았다(오늘 재작성 4건 모두 해당). 제목은 띄어쓰기·문장부호를 떼고 비교하고, 한쪽이 다른
 * 쪽을 포함하면 같은 안내로 본다(예: "무주택 요건" / "무주택세대구성원 요건").
 */
export function mergePitfalls(primary: Pitfall[], secondary: Pitfall[], limit = PITFALLS_SHOWN): Pitfall[] {
  const key = (text: string) => text.replace(/[\s·ㆍ.,!?'"()[\]{}]/g, "").slice(0, 24);
  const seen: string[] = [];
  const out: Pitfall[] = [];
  for (const item of [...primary, ...secondary]) {
    const k = key(item.title);
    if (!k) continue;
    const duplicate = seen.some((other) => other === k || other.includes(k) || k.includes(other));
    if (duplicate) continue;
    seen.push(k);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

// ── 전년 대비 바뀐 기준 ──────────────────────────────────────

export function parseYearChanges(raw: unknown): YearChange[] {
  const out: (YearChange | null)[] = asArray(raw).map((x) => {
    if (typeof x === "string") {
      const item = line(x, 120);
      return item ? { item, before: "", after: "" } : null;
    }
    if (!x || typeof x !== "object") return null;
    const o = x as Record<string, unknown>;
    const item = line(o.item ?? o.title ?? o.name, 40);
    const before = line(o.before ?? o.prev ?? o.previous, 80);
    const after = line(o.after ?? o.now ?? o.current, 80);
    const note = line(o.note ?? o.aside, 200) || undefined;
    if (!item) return null;
    // 항목만 있고 무엇이 바뀌었는지가 없으면 화면에 보여 줄 게 없다
    if (!before && !after && !note) return null;
    return { item, before, after, ...(note ? { note } : {}) };
  });
  return out.filter((c): c is YearChange => !!c).slice(0, LIMITS.yearChanges);
}

// ── 자가진단 문항 ───────────────────────────────────────────

export function parseSelfChecks(raw: unknown): SelfCheckItem[] {
  const out: (SelfCheckItem | null)[] = asArray(raw).map((x) => {
    if (typeof x === "string") {
      const question = line(x, 150);
      return question ? { question } : null;
    }
    if (!x || typeof x !== "object") return null;
    const o = x as Record<string, unknown>;
    const question = line(o.question ?? o.q ?? o.text ?? o.item, 150);
    const hint = line(o.hint ?? o.note, 120) || undefined;
    return question ? { question, ...(hint ? { hint } : {}) } : null;
  });
  return out.filter((s): s is SelfCheckItem => !!s).slice(0, LIMITS.selfChecks);
}

// ── 서류 ────────────────────────────────────────────────────

export function parseDocs(raw: unknown): string[] {
  const out = asArray(raw)
    .map((x) => {
      if (typeof x === "string") return line(x, 120);
      if (x && typeof x === "object") {
        const o = x as Record<string, unknown>;
        return line(o.name ?? o.doc ?? o.title, 120);
      }
      return "";
    })
    .filter(Boolean);
  return [...new Set(out)].slice(0, LIMITS.docs);
}

/** 원문(대상·요약)에 실제로 적힌 서류 이름만 골라 낸다 — 짐작으로 "신분증" 같은 말을 붙이지 않는다 */
const DOC_WORDS: { re: RegExp; label: string }[] = [
  { re: /주민등록등본/, label: "주민등록등본" },
  { re: /주민등록초본/, label: "주민등록초본" },
  { re: /가족관계증명서/, label: "가족관계증명서" },
  { re: /혼인관계증명서/, label: "혼인관계증명서" },
  { re: /건강보험\s*자격득실확인서/, label: "건강보험 자격득실확인서" },
  { re: /소득증(?:명|빙)서?/, label: "소득증명서" },
  { re: /재산세\s*(?:납부)?증명서/, label: "재산세 증명서" },
  { re: /재학증명서/, label: "재학증명서" },
  { re: /졸업증명서/, label: "졸업증명서" },
  { re: /임대차\s*계약서/, label: "임대차 계약서" },
  { re: /사업자등록증/, label: "사업자등록증" },
  { re: /납세증명서/, label: "납세증명서" },
  { re: /장애인\s*(?:증명서|등록증|복지카드)/, label: "장애인 증명서" },
  { re: /통장\s*사본/, label: "통장 사본" },
  { re: /신분증/, label: "신분증" },
  { re: /신청서/, label: "신청서" },
];

export function extractDocHints(text: string | null | undefined, limit = LIMITS.docs): string[] {
  const body = typeof text === "string" ? text : "";
  if (!body) return [];
  const found = DOC_WORDS.filter((w) => w.re.test(body)).map((w) => w.label);
  return [...new Set(found)].slice(0, limit);
}

// ── 자격 요건(elig_*) → 예/아니오 문항 ──────────────────────
// 2차 가공이 원문에서 뽑아 둔 구조화 값만 쓴다 (추측 금지). 없으면 target bullet 로 내려간다.

const CONDITION_LABEL: Record<string, string> = {
  noHome: "무주택",
  pregnant: "임신·출산",
  singleParent: "한부모",
  multiChild: "다자녀",
  disabled: "장애",
  newlywed: "신혼부부",
  student: "재학생",
  worker: "재직 중",
  jobSeeker: "구직 중",
  startup: "창업 준비·초기",
  senior: "만 65세 이상",
  veteran: "국가보훈대상자",
  multicultural: "다문화·북한이탈주민",
  basicRecipient: "기초생활수급자",
  nearPoor: "차상위계층",
  foreigner: "외국인·귀화자",
  business: "기업·사업자",
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export interface EligibilityLike {
  elig_age_min?: unknown;
  elig_age_max?: unknown;
  elig_income_max?: unknown;
  elig_household_min?: unknown;
  elig_household_max?: unknown;
  elig_regions?: unknown;
  elig_requires?: unknown;
}

export function selfChecksFromEligibility(row: EligibilityLike, limit = LIMITS.selfChecks): SelfCheckItem[] {
  const out: SelfCheckItem[] = [];
  const ageMin = num(row.elig_age_min);
  const ageMax = num(row.elig_age_max);
  if (ageMin !== null && ageMax !== null) out.push({ question: `만 ${ageMin}~${ageMax}세인가요?` });
  else if (ageMin !== null) out.push({ question: `만 ${ageMin}세 이상인가요?` });
  else if (ageMax !== null) out.push({ question: `만 ${ageMax}세 이하인가요?` });

  const regions = asArray(row.elig_regions).filter((r): r is string => typeof r === "string" && !!r.trim());
  if (regions.length) {
    const shown = regions.slice(0, 3).join("·");
    out.push({ question: `${shown}${regions.length > 3 ? " 등" : ""}에 살고 있나요?` });
  }

  const requires = asArray(row.elig_requires)
    .map((c) => (typeof c === "string" ? CONDITION_LABEL[c] ?? c : ""))
    .filter(Boolean);
  for (const label of requires) out.push({ question: `${label}에 해당하나요?` });

  const incomeMax = num(row.elig_income_max);
  if (incomeMax !== null && incomeMax > 0) {
    out.push({ question: `가구 소득이 기준 중위소득 ${incomeMax}% 이하인가요?` });
  }
  const hMin = num(row.elig_household_min);
  const hMax = num(row.elig_household_max);
  if (hMin !== null && hMax !== null) out.push({ question: `가구원이 ${hMin}~${hMax}명인가요?` });
  else if (hMin !== null && hMin > 1) out.push({ question: `가구원이 ${hMin}명 이상인가요?` });
  else if (hMax !== null && hMax < 10) out.push({ question: `가구원이 ${hMax}명 이하인가요?` });

  return out.slice(0, limit);
}

const BULLET = /^\s*(?:[-•▪◦·*]|\d+[.)]|[①-⑳])\s*/;

/**
 * target bullet → 자가진단 항목.
 * 문장을 **그대로** 쓴다 — 끝을 "인가요?" 로 바꾸면 "…이어야 합니다인가요?" 처럼 말이 깨지고,
 * 원문을 다듬다 사실을 바꿀 위험도 있다. 화면은 항목마다 예/아니오만 받으므로 문장이어도 답할 수 있다.
 */
export function selfChecksFromTarget(target: string | null | undefined, limit = LIMITS.selfChecks): SelfCheckItem[] {
  if (!target) return [];
  // "…해요. …해요." 가 한 줄로 붙어 오면 문장 단위로 끊는다 (뷰포트 폭이 아니라 문장이 기준)
  const lines = target
    .split(/\n+/)
    .flatMap((l) => l.split(/다\.\s+/).map((s, i, arr) => (i < arr.length - 1 ? `${s}다.` : s)))
    .map((s) => s.replace(BULLET, "").replace(/[.。]\s*$/, "").trim())
    .filter((s) => s.length >= 4 && s.length <= 120);
  // 원문에 태그·엔티티가 섞여 있어도 화면에 그대로 나가지 않게 한 번 더 정리한다
  return [...new Set(lines.map((l) => line(l, 120)).filter(Boolean))].slice(0, limit).map((question) => ({ question }));
}

// ── 판정 ────────────────────────────────────────────────────

export type SelfCheckAnswer = "yes" | "no" | null;
export type SelfCheckLevel = "high" | "check" | "low";

export interface SelfCheckVerdict {
  level: SelfCheckLevel;
  /** 결과 제목 — 신청 가능성 높음 / 일부 조건 확인 필요 / 대상 외 가능성 */
  title: string;
  /** 이유 한두 문장 */
  detail: string;
  /** 아니오로 답한 문항 (이유 목록에 그대로 보여 준다) */
  missed: number[];
}

const LEVEL_TITLE: Record<SelfCheckLevel, string> = {
  high: "신청 가능성 높음",
  check: "일부 조건 확인 필요",
  low: "대상 외 가능성",
};

/**
 * 답한 것만으로 판정한다 (빈칸은 세지 않는다).
 *  - all: 모두 "예"면 높음 · "아니오"가 섞이면 확인 필요 · 전부 "아니오"면 대상 외 가능성
 *  - any: 하나라도 "예"면 높음 · 모두 "아니오"면 대상 외 가능성 · 아직 모르면 확인 필요
 */
export function verdictFor(
  answers: readonly SelfCheckAnswer[],
  mode: "all" | "any" = "all"
): SelfCheckVerdict | null {
  const total = answers.length;
  if (!total) return null;
  const missed = answers.reduce<number[]>((acc, a, i) => (a === "no" ? [...acc, i] : acc), []);
  const yes = answers.filter((a) => a === "yes").length;
  const answered = answers.filter((a) => a !== null).length;
  if (!answered) return null;

  let level: SelfCheckLevel;
  if (mode === "any") {
    level = yes > 0 ? "high" : answered === total ? "low" : "check";
  } else if (yes === 0) {
    level = "low";
  } else if (missed.length === 0 && answered === total) {
    level = "high";
  } else {
    level = "check";
  }

  const remaining = total - answered;
  const detail =
    level === "high"
      ? mode === "any"
        ? "해당되는 조건이 있어요. 공고의 신청 기간과 서류를 확인하고 신청해 보세요."
        : "적어 주신 조건이 모두 맞아요. 공고의 신청 기간과 서류를 확인하고 신청해 보세요."
      : level === "low"
        ? "답한 조건이 공고의 대상과 맞지 않아요. 비슷한 다른 지원사업을 함께 살펴보세요."
        : remaining > 0 && missed.length === 0
          ? `남은 ${remaining}개 항목까지 답하면 판정이 끝나요.`
          : "답한 항목 중 맞지 않는 조건이 있어요. 아래 내용을 확인해 보세요.";

  return { level, title: LEVEL_TITLE[level], detail, missed };
}

// ── 화면용 묶음 ─────────────────────────────────────────────

export interface GuideLike {
  checklist?: string[];
  checklistMode?: "all" | "any";
  documents?: string[];
  mistakes?: string[];
  /** guide jsonb 에 함께 담아 둔 경우 (컬럼이 없는 DB·옛 글) */
  pitfalls?: unknown;
  year_changes?: unknown;
  self_check_items?: unknown;
  checklist_docs?: unknown;
}

export interface DetailSource extends EligibilityLike {
  pitfalls?: unknown;
  year_changes?: unknown;
  self_check_items?: unknown;
  checklist_docs?: unknown;
  target?: string | null;
  summary?: string | null;
}

export function resolveDetailBlocks(row: DetailSource, guide?: GuideLike | null): DetailBlocks {
  const dbPitfalls = parsePitfalls(row.pitfalls);
  // guide.mistakes 는 최대 5개까지 실려 있다 — 대신 보여 줄 때는 그대로 다 보여 준다
  const guidePitfalls = parsePitfalls(guide?.pitfalls).length
    ? parsePitfalls(guide?.pitfalls)
    : parsePitfalls(guide?.mistakes, 5);
  // 2026-12-13: 예전에는 `dbPitfalls.length > 0 ? dbPitfalls : guidePitfalls` 라 한쪽만 그렸다.
  // AI 가 pitfalls 를 쓰면 원문에서 뽑은 guide.mistakes(최대 5)가 저장돼 있어도 화면에서 사라져
  // 최대 두 개 안내가 없어졌다. 두 목록을 제목 유사도로 합쳐 중복만 빼고 최대 5개 보여 준다.
  const pitfalls = mergePitfalls(dbPitfalls, guidePitfalls, PITFALLS_SHOWN);
  // db 만으로 차는 칸 수 — guide 가 실제로 한 칸이라도 보태면 mixed
  const dbShown = mergePitfalls(dbPitfalls, [], PITFALLS_SHOWN).length;
  const pitfallsSource: DetailBlocks["pitfallsSource"] =
    dbPitfalls.length === 0
      ? pitfalls.length > 0
        ? "guide"
        : "none"
      : pitfalls.length > dbShown
        ? "mixed"
        : "db";

  const yearChanges = parseYearChanges(row.year_changes).length
    ? parseYearChanges(row.year_changes)
    : parseYearChanges(guide?.year_changes);

  const dbSelfChecks = parseSelfChecks(row.self_check_items);
  const guideSelfChecks = parseSelfChecks(guide?.checklist);
  const eligSelfChecks = selfChecksFromEligibility(row);
  const targetSelfChecks = selfChecksFromTarget(row.target);
  const selfChecks = dbSelfChecks.length
    ? dbSelfChecks
    : guideSelfChecks.length >= 2
      ? guideSelfChecks
      : eligSelfChecks.length >= 2
        ? eligSelfChecks
        : targetSelfChecks.length >= 2
          ? targetSelfChecks
          : [];
  // guide.checklist 는 "이 중 하나(any)" 사업에서도 문항 자체는 그대로 쓴다
  const selfCheckMode: "all" | "any" =
    !dbSelfChecks.length && guideSelfChecks.length >= 2 && guide?.checklistMode === "any" ? "any" : "all";

  const dbDocs = parseDocs(row.checklist_docs);
  const guideDocs = parseDocs(guide?.documents);
  const textDocs = extractDocHints([row.target, row.summary].filter(Boolean).join(" "));
  const docs = dbDocs.length ? dbDocs : guideDocs.length ? guideDocs : textDocs;
  const docsSource: DetailBlocks["docsSource"] = dbDocs.length
    ? "db"
    : guideDocs.length
      ? "guide"
      : textDocs.length
        ? "text"
        : "none";

  return { pitfalls, pitfallsSource, yearChanges, selfChecks, selfCheckMode, docs, docsSource };
}
