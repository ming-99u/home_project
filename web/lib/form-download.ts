/**
 * 서식 다운로드 안내 페이지(`/post/[slug]/download?i=0`)가 쓰는 순수 함수.
 *
 * 외부 주소를 쿼리로 받지 않는다 — 주소를 받으면 우리 사이트 주소로 아무 데나 보내는
 * 오픈 리다이렉트가 된다. 화면은 글(slug)과 서식 번호(i)만 받고, 실제 주소는 서버가
 * DB의 `guide.forms[i]` 에서 찾아 검증(`isFormUrl`, https 만)한 것만 쓴다.
 *
 * 이 파일은 DB·Next 를 모르는 순수 함수만 둔다 (node 테스트가 typescript 로 그대로 돌린다).
 */
import { isFormUrl, type ProgramForm } from "./program-guide";

/** `guide.forms` 는 최대 8개(lib/program-guide.ts) — 서식 번호는 0~7 만 유효하다 */
export const MAX_FORM_INDEX = 7;

/**
 * `?i=` 값 → 서식 번호.
 * - 없음(undefined·빈 값) → 0 (첫 번째 서식 — 링크에 i 가 빠져도 열린다)
 * - "0"~"7" 만 받는다. "1.5"·"-1"·"1abc"·" 1" 같은 값은 null → 호출부가 notFound()
 *   (`parseInt` 는 "1abc" 를 1로 읽어 조용히 다른 파일을 보여 준다)
 */
export function parseFormIndex(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === undefined || value === "") return 0;
  if (!/^[0-9]$/.test(value)) return null;
  const index = Number(value);
  return index <= MAX_FORM_INDEX ? index : null;
}

/** 번호에 해당하는 서식 — 없거나 주소가 https 공식 주소가 아니면 null */
export function pickForm(forms: ProgramForm[] | undefined, index: number): ProgramForm | null {
  if (!forms || !Number.isInteger(index) || index < 0 || index >= forms.length) return null;
  const form = forms[index];
  if (!form || !form.name || !isFormUrl(form.url)) return null;
  return form;
}

/** 같은 글의 다른 서식 — 현재 서식을 뺀 나머지 (번호는 `guide.forms` 의 원래 자리) */
export function otherForms(
  forms: ProgramForm[] | undefined,
  index: number,
): { form: ProgramForm; index: number }[] {
  if (!forms) return [];
  return forms
    .map((form, i) => ({ form, index: i }))
    .filter(({ form, index: i }) => i !== index && !!form.name && isFormUrl(form.url))
    .slice(0, MAX_FORM_INDEX);
}

/** 서식 다운로드 안내 페이지 주소 — 글 주소는 슬러그 그대로(한글·공백 인코딩) */
export function downloadPath(slug: string, index: number): string {
  return `/post/${encodeURIComponent(slug)}/download?i=${index}`;
}

/** 파일 형식 이름 — 서식 이름의 확장자로만 판단한다 (파일을 열어 보지 않는다) */
const FILE_KIND: Record<string, string> = {
  hwp: "한글(HWP)",
  hwpx: "한글(HWPX)",
  hml: "한글(HML)",
  pdf: "PDF",
  doc: "Word",
  docx: "Word",
  xls: "Excel",
  xlsx: "Excel",
  ppt: "PowerPoint",
  pptx: "PowerPoint",
  zip: "압축(ZIP)",
};

/** 서식 이름 → 화면에 적을 파일 형식 (모르는 확장자는 대문자로) */
export function fileKind(name: string): string | undefined {
  const ext = /\.([a-z0-9]{2,5})$/i.exec(name.trim())?.[1]?.toLowerCase();
  return ext ? FILE_KIND[ext] ?? ext.toUpperCase() : undefined;
}
