/**
 * 관련 서식 · 공고문 — home_programs.guide.forms 의 다운로드 버튼.
 *
 * 2026-11-30 부터 `다운로드 ↗` 는 정부 사이트 파일 주소로 바로 가지 않고, 우리 사이트의
 * 서식 다운로드 안내(`/post/[slug]/download?i=N`)를 새 창으로 연다. 그 화면에서 파일이 어느 사업의
 * 무엇인지, 함께 준비할 서류와 놓치기 쉬운 점을 먼저 보여 준 뒤 공식 파일 주소로 보낸다.
 * (정부 사이트에는 광고를 넣을 수 없어, 받는 사람에게 광고가 닿는 자리를 우리 쪽에 둔 것이기도 하다)
 *
 * 두 군데에 둔다 (2026-11-29 · 2026-11-30)
 *  - inline: 휴대폰 — '신청은 이렇게 해요' 를 읽은 바로 그 자리(본문 흐름)에 파일 목록으로
 *  - side: 넓은 화면 — 오른쪽 카드의 신청 기간 카드 바로 아래, 후기 미리보기·어려운 말 풀이 위
 *    (서식을 챙기는 일은 신청 준비라, 마감·신청 카드와 이어 두는 편이 찾기 쉽다)
 *
 * 파일 이름이 길어 오른쪽 좁은 카드(약 256px)에서 한 줄로 두면 이름이 거의 다 잘린다.
 * side 는 이름을 두 줄까지 보여 주고 다운로드 링크를 아래에 두며, inline 은 한 줄에 나란히 둔다.
 */
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { downloadPath } from "@/lib/form-download";
import type { ProgramForm } from "@/lib/program-guide";

const LINK_CLASS =
  "shrink-0 rounded-lg border border-[var(--border-strong)] px-2.5 py-1.5 text-[13px] font-semibold text-[var(--accent-dark)] transition-colors hover:bg-[var(--surface-subtle)]";

export default function RelatedForms({
  forms,
  slug,
  variant,
}: {
  forms: ProgramForm[];
  /** 글 주소 — 다운로드 안내(`/post/${slug}/download?i=`)의 기준 */
  slug: string;
  variant: "side" | "inline";
}) {
  if (!forms.length) return null;
  const side = variant === "side";
  return (
    <section aria-label="관련 서식 · 공고문">
      <Card elevation="low" padding={side ? 4 : 6}>
        <Heading level={2} className="mb-1.5">관련 서식 · 공고문</Heading>
        <p className={side ? "text-[12.5px] leading-relaxed text-[var(--text-subtle)]" : "text-[13px] text-[var(--text-subtle)]"}>
          다운받아 미리 적어 두면 신청할 때 빨라요. 파일마다 안내를 먼저 보여 드려요.
        </p>
        <ul className={side ? "mt-2 divide-y divide-[var(--border)]" : "mt-3 divide-y divide-[var(--border)]"}>
          {forms.map((form, idx) => {
            const href = downloadPath(slug, idx);
            return side ? (
              <li key={form.url} className="py-2.5">
                <p className="line-clamp-2 break-all text-[13.5px] leading-snug text-[var(--text)]" title={form.name}>
                  {form.name}
                </p>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${form.name} 다운로드 안내 (새 창)`}
                  className={`mt-1.5 inline-block ${LINK_CLASS}`}
                >
                  다운로드 ↗
                </a>
              </li>
            ) : (
              <li key={form.url} className="flex items-center justify-between gap-3 py-2.5">
                <span className="line-clamp-2 min-w-0 flex-1 break-all text-sm leading-snug text-[var(--text)]" title={form.name}>
                  {form.name}
                </span>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${form.name} 다운로드 안내 (새 창)`}
                  className={LINK_CLASS}
                >
                  다운로드 ↗
                </a>
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
