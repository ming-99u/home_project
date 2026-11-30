/**
 * 신청 방식·신청 주소 — 상세 페이지의 신청 버튼 문구와 연결처를 정한다.
 *
 * 원문 `apply_method` 는 "정부24에서 온라인으로 신청하면 돼요" / "부부 중 한 명이 직접 방문해서 신청" /
 * "온라인 신청 주소(https://…)에서 신청" 처럼 들어온다. 여기서
 *  - 온라인인지 방문인지 (버튼 문구: 방문 전용인데 "공식 사이트에서 신청하기" 라고 쓰면 눌러도 공고문만 나온다)
 *  - 본문에 적힌 실제 신청 주소 (공고 목록 사이트가 아니라 신청 페이지로 바로 보내기 위해)
 * 를 뽑는다. 서버·브라우저 모두에서 쓰므로 의존성 없이 작성한다.
 */

export type ApplyMode = "online" | "visit" | "mixed" | "unknown";

const ONLINE_RE = /온라인|홈페이지|누리집|사이트|정부24|복지로|워크넷|고용24|https?:\/\/|www\./;
const VISIT_RE = /방문|직접 (가서|찾아)|창구|주민센터|행정복지센터|센터에 가/;

export function applyMode(applyMethod?: string | null): ApplyMode {
  const t = applyMethod ?? "";
  const online = ONLINE_RE.test(t);
  const visit = VISIT_RE.test(t);
  if (online && visit) return "mixed";
  if (online) return "online";
  if (visit) return "visit";
  return "unknown";
}

/** 글 속의 주소 — 스키마가 없는 "www.x.kr/path", "gwwell.kr/hoengseong" 도 잡는다 (한글·괄호·마침표에서 끊는다) */
const URL_RE = /\bhttps?:\/\/[^\s<>()"'）」』]+|\b(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+\.(?:kr|com|net|org|go\.kr|or\.kr)(?:\/[^\s<>()"'）」』가-힣]*)?/gi;

function cleanUrl(raw: string): string {
  const trimmed = raw.replace(/[.,;:!?]+$/, "");
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

function host(u: string): string {
  try {
    return new URL(u).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * 원문 신청 방법에서 실제 신청 주소 하나. 공고 목록(officialUrl 과 같은 호스트)은 제외한다.
 * 없으면 null — 그때는 공고 원문(officialUrl)으로 보낸다.
 */
export function extractApplyUrl(applyMethod?: string | null, officialUrl?: string | null): string | null {
  const text = applyMethod ?? "";
  const officialHost = officialUrl ? host(officialUrl) : "";
  for (const m of Array.from(text.matchAll(URL_RE))) {
    const u = cleanUrl(m[0]);
    const h = host(u);
    if (!h || h === officialHost) continue;
    return u;
  }
  return null;
}

/**
 * HTML 본문의 맨글자 주소를 링크로. 이미 <a> 안에 있거나 태그 속성 안에 있는 주소는 건드리지 않는다.
 * 2차 가공 content_html 은 허용 태그(section·h3·p·ul·ol·li·strong·a·br)만 들어오므로 정규식으로 충분하다.
 */
export function linkifyHtml(html: string): string {
  if (!html) return html;
  // <a …>…</a> 덩어리와 태그는 그대로 두고, 그 사이 텍스트만 바꾼다
  return html.split(/(<a\b[^>]*>[\s\S]*?<\/a>|<[^>]+>)/gi).map((part, i) => {
    if (i % 2 === 1) return part; // 구분자(태그·기존 링크)
    return part.replace(URL_RE, (m) => {
      const u = cleanUrl(m);
      if (!host(u)) return m;
      return `<a href="${u}" target="_blank" rel="noopener noreferrer">${m}</a>`;
    });
  }).join("");
}
