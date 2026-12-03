"use client";

/**
 * 서식 다운로드 안내(`/post/[slug]/download?i=0`)에서 **서식 번호(`?i=`)로 정해지는 조각**만 브라우저가 고른다.
 *
 * 왜: 이 페이지가 `searchParams` 를 서버에서 읽으면 요청마다 SSR 이 되어 Workers 무료 플랜 CPU 10ms 를
 * 넘겼다(503 error code 1102). 글(slug)로 정해지는 내용은 서버가 배포 때 한 번 그리고, 서식 번호로 정해지는
 * 조각(형식 배지·제목·다운로드 카드·서식 정보 행·다른 서식 목록)은 브라우저가 주소를 읽어 고른다 —
 * 홈의 `?cat=`·`?q=` 와 같은 방식(app/useUrlParams.ts: 정적 HTML 에서 목록을 떼어 내지 않으려고
 * `useSearchParams` 대신 주소를 브라우저에서 읽는다).
 *
 * 번호가 없으면 첫 서식(`parseFormIndex` 규칙). 범위 밖·모양이 다른 값(예: `?i=9`)은 예전에는 404 였지만
 * 이제는 첫 서식으로 연다 — 이 화면은 noindex 이고 들어오는 링크는 모두 우리 상세 페이지가 만드는
 * 올바른 번호라, 잘못된 주소로 404 를 보여 줄 이유가 없다.
 */
import { Badge } from "@astryxdesign/core/Badge";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import Link from "next/link";
import { useUrlParams } from "@/app/useUrlParams";
import { downloadPath, fileKind, otherForms, parseFormIndex, pickForm } from "@/lib/form-download";
import type { ProgramForm } from "@/lib/program-guide";

/** 주소의 `?i=` → 지금 보여 줄 서식 (없거나 잘못된 값이면 첫 서식) */
function useSelectedForm(forms: ProgramForm[]) {
  const [params] = useUrlParams();
  const index = parseFormIndex(params.get("i") ?? undefined) ?? 0;
  return { index, form: pickForm(forms, index) };
}

/** 파일 형식 배지 — 제목 위 배지 줄의 마지막 */
export function FormKindBadge({ forms }: { forms: ProgramForm[] }) {
  const { form } = useSelectedForm(forms);
  const kind = form ? fileKind(form.name) : undefined;
  return kind ? <Badge variant="neutral" label={kind} /> : null;
}

/** 제목 — 어느 서식인지 화면에서 가장 큰 글자 */
export function FormNameHeading({ forms }: { forms: ProgramForm[] }) {
  const { form } = useSelectedForm(forms);
  return <Heading level={1}>{form?.name ?? "서식"}</Heading>;
}

/**
 * 다운로드 카드 — 이 페이지의 목적.
 * 2026-11-30 부터 첫 광고보다 위에 둔다(버튼이 휴대폰 첫 화면 안에 들어오게).
 */
export function FormDownloadCard({
  forms,
  slug,
  programName,
  source,
}: {
  forms: ProgramForm[];
  slug: string;
  programName: string;
  source?: string;
}) {
  const { form } = useSelectedForm(forms);
  const kind = form ? fileKind(form.name) : undefined;
  const detailHref = `/post/${encodeURIComponent(slug)}`;
  return (
    <Card elevation="low" padding={6} id="download">
      <Heading level={2}>파일 다운로드</Heading>
      <p className="mt-2 break-all text-[15px] font-semibold leading-snug text-[var(--text)]">{form?.name}</p>
      <p className="mt-1 text-[13px] text-[var(--text-subtle)]">
        {source ?? "출처 기관"} 공식 사이트의 원본 파일 주소로 연결해요.
      </p>
      <div className="mt-4">
        {form && (
          <Button
            label="공식 문서 다운받기 ↗"
            variant="primary"
            size="lg"
            href={form.url}
            target="_blank"
            rel="noopener noreferrer"
          />
        )}
      </div>
      <p className="mt-3 text-[13px] leading-relaxed text-[var(--text-muted)]">
        새 창이 열리면 파일이 바로 다운받아지거나, 다운로드 버튼이 있는 화면이 나옵니다.
        {kind === "한글(HWP)" || kind === "한글(HWPX)" || kind === "한글(HML)"
          ? " 한글 파일은 한글 뷰어나 한글 오피스에서 열려요."
          : kind === "PDF"
            ? " PDF 파일은 휴대폰·PC 기본 뷰어에서 열려요."
            : ""}
      </p>
      <p className="mt-4 text-[13px] text-[var(--text-subtle)]">
        <Link href={detailHref} className="underline underline-offset-2 hover:text-[var(--text)]">
          ← {programName} 안내로 돌아가기
        </Link>
      </p>
    </Card>
  );
}

/** 서식 정보 표의 앞 두 줄 — 어떤 파일인지, 무슨 형식인지 */
export function FormFactsRows({ forms }: { forms: ProgramForm[] }) {
  const { form } = useSelectedForm(forms);
  const kind = form ? fileKind(form.name) : undefined;
  return (
    <>
      <div className="flex gap-4 py-2.5">
        <dt className="w-16 shrink-0 pt-px text-[14px] text-[var(--text-subtle)]">서식 파일</dt>
        <dd className="min-w-0 break-all text-sm leading-relaxed text-[var(--text)]">{form?.name}</dd>
      </div>
      {kind && (
        <div className="flex gap-4 py-2.5">
          <dt className="w-16 shrink-0 pt-px text-[14px] text-[var(--text-subtle)]">파일 형식</dt>
          <dd className="min-w-0 break-all text-sm leading-relaxed text-[var(--text)]">{kind}</dd>
        </div>
      )}
    </>
  );
}

/** 같은 글의 다른 서식 — 고른 서식을 뺀 나머지 */
export function OtherFormsCard({ forms, slug }: { forms: ProgramForm[]; slug: string }) {
  const { index } = useSelectedForm(forms);
  const others = otherForms(forms, index);
  if (others.length === 0) return null;
  return (
    <Card elevation="low" padding={6}>
      <Heading level={2}>같은 글의 다른 서식</Heading>
      <p className="mt-1 text-[13.5px] text-[var(--text-subtle)]">
        서식이 여러 개면 이름을 보고 골라 다운받으세요. 이 페이지에서 파일마다 안내를 볼 수 있어요.
      </p>
      <ul className="mt-3 divide-y divide-[var(--border)]">
        {others.map((o) => (
          <li key={o.form.url} className="py-3">
            <Link
              href={downloadPath(slug, o.index)}
              className="break-all text-sm font-medium leading-snug text-[var(--accent-dark)] underline underline-offset-2"
            >
              {o.form.name}
            </Link>
            <p className="mt-1">
              <a
                href={o.form.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12.5px] text-[var(--text-subtle)] underline underline-offset-2 hover:text-[var(--text)]"
              >
                공식 파일 바로 받기 ↗
              </a>
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}
