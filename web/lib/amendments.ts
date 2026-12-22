/**
 * 정정공고 합치기 — 같은 단지가 목록에 두 번 뜨지 않게.
 *
 * 왜 (2026-12-04 이용자 체험 보고서)
 *  LH·SH 는 같은 단지 공고를 고칠 때 `[정정공고]` 를 붙인 글을 새로 올린다. 원 공고는 그대로 남아
 *  목록에 같은 단지가 두 줄로 보이고, 사장님은 어느 쪽이 최신인지 알 수 없다.
 *  (예: 수원 호매실21·고등2, 대전 유성타워 국민임대)
 *
 * 하는 일
 *  · 이름에서 `[정정공고]`·`정정공고`·`재공고`·`변경공고` 표시를 떼고 같은 단지·지역의 글을 한 묶음으로 본다.
 *  · 목록은 정렬 순서를 지키며 **묶음마다 한 장만** 남긴다(먼저 나온 것 = 마감이 가까운 것).
 *  · 남긴 카드에 `정정` 표시와 함께 정정 횟수를 단다. 상세에서는 변경 요약을 보여 준다.
 *
 * 원문 링크는 지우지 않는다 — 정정된 글도 주소로는 열리고, 검색 결과에서 사라지지 않는다.
 */

export interface AmendableProgram {
  id: string;
  fields: {
    사업명: string;
    시도?: string;
    시군구?: string;
    단지?: string;
    /** 공사 코드 (LH/SH/GH) — 다른 공사의 같은 제목 공고를 한 장으로 합치지 않는다 */
    공사?: string;
    정정?: boolean;
    정정횟수?: number;
  };
}

const AMEND_MARK = /\[\s*(?:정정|재공고|변경)\s*(?:공고)?\s*\]|\(\s*(?:정정|재공고|변경)\s*\)|(?:정정|변경)\s*공고|재공고/g;
/** test 용 — `g` 플래그가 있으면 lastIndex 가 남아 같은 문자열도 번갈아 false 가 된다 */
const AMEND_TEST = /\[\s*(?:정정|재공고|변경)\s*(?:공고)?\s*\]|\(\s*(?:정정|재공고|변경)\s*\)|(?:정정|변경)\s*공고|재공고/;

/**
 * 제목 끝의 게시일 병기 — `… (12.07 공고)`.
 *
 * 2026-12-11: 원 공고와 정정 공고가 한 배치에 함께 들어오면 파이프라인이 구분하려고 제목 끝에
 * 게시일을 붙인다(`pipeline._label_rounds`). 이 표시를 키에 남기면 같은 공고가 두 장으로 보인다
 * (부천 행복주택 `lh-2015122300021172` / `…1191`). 파이프라인 normalize.ROUND_SUFFIX 와 같은 규칙.
 */
const ROUND_SUFFIX = /\s*[\(\[]\s*\d{1,2}\s*[.\-/]\s*\d{1,2}\s*(?:공고|모집)\s*[\)\]]\s*$/;

/**
 * 정정판 제목에만 덧붙는 자격 수식어 — 파이프라인 normalize.AMENDMENT_MODIFIER 와 같은 규칙.
 * 2026-12-22 충주: 원 공고 `… 국민(매입)임대주택 입주자 모집 공고('26.12.18)` 와 정정판
 * `[정정공고]… 국민(매입)임대주택 자격완화 입주자 모집 공고('26.12.18)` 이 '자격완화' 한 낱말
 * 차이로 다른 묶음이 되어 목록에 두 장으로 남았다.
 */
const AMENDMENT_MODIFIER = /(?:입주\s*)?자격\s*완화/g;

/** 이름에서 정정·재공고 표시, 자격완화 수식어, 끝의 게시일 병기를 뗀 기본 이름 */
export function baseName(name: string): string {
  return (name || "")
    .replace(AMEND_MARK, " ")
    .replace(AMENDMENT_MODIFIER, " ")
    .replace(ROUND_SUFFIX, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

export function isAmendment(name: string): boolean {
  return AMEND_TEST.test(name || "");
}

/**
 * 정정공고로 대체되어 내려간 글인가 — 파이프라인이 `extra.superseded_by` 를 남긴다(006).
 *
 * 2026-12-05: 정정공고가 들어오면 같은 공고의 원본·지난 정정판을 status='expired' 로 내리고,
 * 그 글의 extra 에 정정판 slug·이름을 적는다. 상세 페이지는 이 값으로 "정정공고로 대체되었습니다"
 * 안내와 지금 유효한 공고 링크를 보여 준다(주소는 살아 있다).
 */
export function supersededBy(extra: unknown): { slug: string; name: string } | null {
  if (!extra || typeof extra !== "object") return null;
  const raw = (extra as Record<string, unknown>).superseded_by;
  const slug = typeof raw === "string" ? raw.trim() : "";
  if (!slug) return null;
  const nameRaw = (extra as Record<string, unknown>).superseded_name;
  return { slug, name: typeof nameRaw === "string" ? nameRaw : "" };
}

/** 묶음 키 — 같은 공사·지역·단지(있으면)의 같은 이름
 *
 * ★ 단지 값도 `[정정공고]` 표시를 뗀다 (2026-12-04 배포 뒤 라이브에서 확인).
 *   LH 는 정정 글을 올릴 때 제목뿐 아니라 단지 칸에도 `[정정공고]수원시지역 호매실21단지…` 처럼
 *   표시를 붙여 넣는다. 사업명만 정리하면 단지가 달라져 키가 갈리고, 목록에 같은 단지가 두 장 남았다.
 */
function groupKey(program: AmendableProgram): string {
  const f = program.fields;
  const site = baseName((f.단지 || "").trim());
  // 공사(agency)도 키에 넣는다 — LH·SH·GH 는 접수처·공고 번호가 달라, 제목이 같아도 같은 공고가 아니다
  // (파이프라인 normalize.amendment_key 와 같은 규칙 — 2026-12-05)
  return [f.공사 ?? "", f.시도 ?? "", f.시군구 ?? "", site, baseName(f.사업명)].join("|");
}

/** 단지 칸을 뺀 키 — 단지가 빈 글에 같은 공고의 단지를 빌려 줄 때 쓴다 */
function nameKey(fields: AmendableProgram["fields"]): string {
  return [fields.공사 ?? "", fields.시도 ?? "", fields.시군구 ?? "", baseName(fields.사업명)].join("|");
}

/**
 * 단지 칸이 빈 글의 단지를 같은 이름의 다른 글에서 채운다.
 *
 * 2026-12-06 라이브: `lh-2015122300021075`(원 공고, 단지 있음)와 `lh-2015122300021111`(정정공고, 단지 빈칸)이
 * 목록·llms.txt에 두 장으로 남았다. 파이프라임도 같은 규칙으로 채우므로 양쪽 키가 같아진다
 * (pipeline.amendment_groups). 같은 이름의 단지가 둘 이상이면 고르지 않는다.
 */
function withSiteFallback<T extends AmendableProgram>(records: T[]): T[] {
  const sites = new Map<string, Set<string>>();
  for (const record of records) {
    const site = baseName((record.fields.단지 || "").trim());
    if (!site) continue;
    const key = nameKey(record.fields);
    const set = sites.get(key) ?? new Set<string>();
    set.add(site);
    sites.set(key, set);
  }
  return records.map((record) => {
    if (baseName((record.fields.단지 || "").trim())) return record;
    const candidates = sites.get(nameKey(record.fields));
    if (!candidates || candidates.size !== 1) return record;
    const site = [...candidates][0];
    return { ...record, fields: { ...record.fields, 단지: site } };
  });
}

/**
 * 정정공고를 원 공고 자리로 합친다 — 먼저 나온 글을 남기고, 뒤에 나온 정정 글 수를 센다.
 * 정정 글만 있고 원 공고가 없으면 정정 글을 남긴다(그 글이 지금 유효한 공고다).
 */
export function collapseAmendments<T extends AmendableProgram>(input: T[]): T[] {
  const records = withSiteFallback(input);
  const groups = new Map<string, T[]>();
  for (const record of records) {
    const key = groupKey(record);
    const list = groups.get(key);
    if (list) list.push(record);
    else groups.set(key, [record]);
  }
  const firstOf = new Map<string, T>();
  for (const [key, list] of groups) {
    // 원 공고(정정 아님)를 먼저, 없으면 첫 글
    const primary = list.find((item) => !isAmendment(item.fields.사업명)) ?? list[0];
    const amendments = list.filter((item) => item !== primary && isAmendment(item.fields.사업명));
    const hasAmend = isAmendment(primary.fields.사업명) || amendments.length > 0;
    firstOf.set(
      key,
      hasAmend
        ? {
            ...primary,
            fields: {
              ...primary.fields,
              정정: true,
              정정횟수: Math.max(1, amendments.length + (isAmendment(primary.fields.사업명) ? 1 : 0)),
            },
          }
        : primary,
    );
  }
  // 원래 순서 유지 — 묶음마다 처음 나온 자리에 대표 카드를 둔다
  const emitted = new Set<string>();
  const out: T[] = [];
  for (const record of records) {
    const key = groupKey(record);
    if (emitted.has(key)) continue;
    emitted.add(key);
    const primary = firstOf.get(key);
    if (primary) out.push(primary);
  }
  return out;
}

/**
 * 글마다 그 묶음의 대표 글 id — 목록에 한 장만 남는 그 글(collapseAmendments 와 같은 규칙·같은 순서 기준).
 *
 * 2026-12-12 서치콘솔: 목록은 같은 공고를 한 장으로 합치지만, 사이트맵·상세 canonical 은 묶음을 몰라
 * 같은 제목의 글 두 개(`sh-314619`·`sh-314244` 옥류서원)가 각각 색인 대상이었다 → "중복 페이지" 경고.
 * 사이트맵은 대표만 넣고, 대표가 아닌 글의 상세는 canonical 을 대표로 둔다.
 */
export function groupHeads<T extends AmendableProgram>(input: T[]): Map<string, string> {
  const heads = new Map<string, string>();
  for (const head of collapseAmendments(input)) heads.set(groupKey(head), head.id);
  const out = new Map<string, string>();
  for (const record of withSiteFallback(input)) {
    const head = heads.get(groupKey(record));
    if (head) out.set(record.id, head);
  }
  return out;
}
