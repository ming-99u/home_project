/**
 * 상세 페이지 해설 칸 — home_programs.guide 에 내용이 있는 칸만 그린다.
 * 상단 4문장(GuideQuick)과 본문 아래 칸들(ProgramGuideSections)로 나뉜다.
 */
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Table, TableBody, TableCell, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import Link from "next/link";
import type { ProgramGuide } from "@/lib/program-guide";
import type { DetailBlocks } from "@/lib/detail-blocks";
import DocChecklist from "./DocChecklist";
import PitfallsBlock from "./PitfallsBlock";
import YearChangesBlock from "./YearChangesBlock";

function SectionHeading({ children, color, id }: { children: React.ReactNode; color: string; id?: string }) {
  return (
    <Heading level={2} id={id} className="mb-3">
      <span className="mr-2 inline-block h-4 w-0.5 rounded-full align-middle" style={{ backgroundColor: color }} />
      {children}
    </Heading>
  );
}

/**
 * 상단 4문장 — 누가·얼마·언제·어디서.
 *
 * '얼마'는 비워 두지 않는다(2026-12-04 이용자 체험 보고서: 공고에 따라 한눈에 보기에서 금액 줄이
 * 통째로 빠져 보증금·월세를 찾을 수 없었다). 원문에서 뽑은 임대보증금·월임대료를 fallback 으로 받고,
 * 그것도 없으면 "공고문 확인" 이라고 적는다.
 */
export function GuideQuick({
  quick,
  color,
  fallbackAmount,
}: {
  quick: NonNullable<ProgramGuide["quick"]>;
  color: string;
  fallbackAmount?: string;
}) {
  const rows = [
    { k: "누가", v: quick.who },
    { k: "얼마", v: quick.amount || fallbackAmount || "공고문 확인" },
    { k: "언제", v: quick.when },
    { k: "어디서", v: quick.where },
  ].filter((r) => r.v);
  return (
    <section aria-label="한눈에 보기"><Card elevation="low" padding={6}>
      <SectionHeading color={color}>한눈에 보기</SectionHeading>
      <dl className="space-y-2.5">
        {rows.map((r) => (
          <div key={r.k} className="flex gap-3 text-[15px] leading-relaxed">
            <dt className="w-12 shrink-0 font-semibold" style={{ color }}>{r.k}</dt>
            <dd className="text-[var(--text-muted)]">{r.v}</dd>
          </div>
        ))}
      </dl>
    </Card></section>
  );
}

/**
 * 본문 아래 — 자격 체크리스트 · 필요 서류 · 자주 하는 실수 · 유사 제도 비교 · 자주 묻는 질문
 *
 * detail(상세 블록)이 오면 서류·함정은 같은 내용을 **인터랙티브 위젯**으로 바꿔 그린다 (상세 페이지):
 * documents 는 서류 체크리스트, mistakes 는 함정 블록이 맡는다. 그때는 같은 말이 두 번 보이지 않게 정적 목록을 그리지 않는다.
 * 자격 체크리스트(checklist)는 위젯 없이 이 자리의 목록을 그대로 쓴다 — 상세 페이지 위쪽의 '내 조건' 자가진단은 없애고
 * 그 자리를 이 목록이 대신한다.
 */
export default function ProgramGuideSections({
  guide,
  color,
  name,
  detail,
  slug,
}: {
  guide: ProgramGuide;
  color: string;
  name: string;
  detail?: DetailBlocks;
  slug?: string;
}) {
  const interactiveDocs = !!detail && detail.docs.length > 0 && !!slug;
  const interactivePitfalls = !!detail && detail.pitfalls.length > 0;
  return (
    <>
      {/* 항목이 하나뿐이면 체크리스트로 보여 줄 게 없다 — 본문의 대상 설명으로 충분 */}
      {guide.checklist && guide.checklist.length >= 2 && (
        <section><Card elevation="low" padding={6}>
          <SectionHeading color={color} id="check">나도 받을 수 있을까? 체크해 보세요</SectionHeading>
          {guide.checklistMode === "any" && (
            <p className="mb-2 text-xs font-semibold text-[var(--accent-dark)]">이 중 하나에 해당하면 돼요</p>
          )}
          <ul className="space-y-2">
            {guide.checklist.map((c) => (
              <li key={c} className="flex items-start gap-2.5 text-sm leading-relaxed text-[var(--text-muted)]">
                <span aria-hidden="true" className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border border-[var(--border-strong)] text-[13px]">✓</span>
                {c}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-[var(--text-subtle)]">
            {guide.checklistMode === "any" ? "하나라도 해당하면 신청해 볼 만해요." : "모두 해당하면 신청해 볼 만해요."} 최종 자격은 담당 기관 심사로 정해져요.
          </p>
        </Card></section>
      )}

      {guide.examples && (
        <section><Card elevation="low" padding={6}>
          <SectionHeading color={color}>이런 분은 받을 수 있어요 · 없어요</SectionHeading>
          <ul className="space-y-2.5">
            {guide.examples.map((e) => (
              <li key={e.case}>
                <Card variant="muted" padding={3}>
                  <div className="flex items-start gap-3">
                    <span className="mt-0.5 shrink-0">
                      <Badge variant={e.eligible ? "success" : "error"} label={e.eligible ? "대상" : "대상 아님"} />
                    </span>
                    <div className="text-sm leading-relaxed">
                      <p className="font-medium text-[var(--text)]">{e.case}</p>
                      <p className="mt-0.5 text-[var(--text-muted)]">{e.reason}</p>
                    </div>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-[var(--text-subtle)]">공고의 조건을 예시에 적용해 본 결과예요. 실제 판단은 담당 기관 심사로 정해져요.</p>
        </Card></section>
      )}

      {interactiveDocs && detail && slug && <DocChecklist docs={detail.docs} slug={slug} />}

      {guide.documents && !interactiveDocs && (
        <section><Card elevation="low" padding={6}>
          <SectionHeading color={color} id="docs">준비할 서류</SectionHeading>
          <ul className="list-disc space-y-1.5 pl-5 text-sm leading-relaxed text-[var(--text-muted)]">
            {guide.documents.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </Card></section>
      )}

      {/* 후기에서 확인한 실무 정보 — 공식 원문과 섞이지 않게 칸을 따로 둔다(출처 사이트·원문 링크는 화면에 내지 않는다) */}
      {guide.tips && (
        <section><Card elevation="low" padding={6}>
          <SectionHeading color={color} id="tips">신청해 본 분들이 알려 준 점</SectionHeading>
          <ul className="space-y-2.5 text-sm leading-relaxed text-[var(--text)]">
            {guide.tips.map((t) => (
              <li key={t.text} className="flex gap-2">
                <span aria-hidden="true" className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                <span>{t.text}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[13px] leading-relaxed text-[var(--text-subtle)]">
            신청해 본 분들이 알려 준 경험이에요. 지역이나 시기에 따라 다를 수 있으니 신청 전에 담당 기관에 확인해 주세요.
          </p>
        </Card></section>
      )}

      {/* 사이트 회원 후기에서 확인한 점 — 네이버 후기와 칸을 나누고, 바로 아래 회원 후기 칸으로 보낸다 */}
      {guide.siteTips && (
        <section><Card variant="blue" padding={6}>
          <SectionHeading color={color}>회원 후기에서 확인한 점</SectionHeading>
          <ul className="space-y-2.5 text-sm leading-relaxed text-[var(--text)]">
            {guide.siteTips.map((t) => (
              <li key={t} className="flex gap-2">
                <span aria-hidden="true" className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                <span>{t}</span>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[13px] leading-relaxed text-[var(--text-subtle)]">
            이 사이트 회원이 직접 신청하고 남긴 후기에서 정리했어요.{" "}
            <a href="#community" className="font-semibold text-[var(--accent-dark)] underline underline-offset-2">
              회원 후기 전체 보기 →
            </a>
          </p>
        </Card></section>
      )}

      {/* 함정·탈락 사유 — home_programs.pitfalls 가 있으면 그걸, 없으면 guide.mistakes 를 같은 모양으로 */}
      {interactivePitfalls && detail ? (
        <PitfallsBlock pitfalls={detail.pitfalls} source={detail.pitfallsSource} color={color} />
      ) : guide.mistakes && (
        <section><Card elevation="low" padding={6}>
          <SectionHeading color={color}>이런 점을 많이 놓쳐요</SectionHeading>
          <ul className="space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
            {guide.mistakes.map((m) => (
              <li key={m}><Banner status="warning" title={m} /></li>
            ))}
          </ul>
        </Card></section>
      )}

      {detail && detail.yearChanges.length > 0 && <YearChangesBlock changes={detail.yearChanges} color={color} />}

      {guide.compare && (
        <section><Card elevation="low" padding={6}>
          <SectionHeading color={color}>비슷한 제도와 뭐가 다른가요</SectionHeading>
          <div className="overflow-x-auto">
            <Table className="w-full text-sm">
              <TableBody>
                {guide.compare.map((c) => (
                  <TableRow key={c.name} className="border-t border-[var(--border)] align-top first:border-t-0">
                    <TableHeaderCell scope="row" className="w-32 py-2.5 pr-3 text-left font-semibold text-[var(--text)]">
                      {c.slug ? <Link href={`/post/${encodeURIComponent(c.slug)}`} className="underline underline-offset-2">{c.name}</Link> : c.name}
                    </TableHeaderCell>
                    <TableCell className="py-2.5 leading-relaxed text-[var(--text-muted)]">{c.diff}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </Card></section>
      )}

      {guide.faq && (
        <section><Card elevation="low" padding={6}>
          <SectionHeading color={color} id="faq">{name} 자주 묻는 질문</SectionHeading>
          <div className="divide-y divide-[var(--border)]">
            {guide.faq.map((f) => (
              <Collapsible key={f.q} className="py-2.5" defaultIsOpen={false} trigger={<><span className="mr-1.5" style={{ color }}>Q.</span>{f.q}</>}><p className="pb-3 text-sm leading-relaxed text-[var(--text-muted)]">{f.a}</p></Collapsible>
            ))}
          </div>
        </Card></section>
      )}
      {guide.sources && (
        <section><Card variant="muted" padding={5}>
          <Heading level={2} className="mb-2">참고한 공식 자료</Heading>
          <ul className="space-y-1 text-[14px]">
            {guide.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-[var(--accent-dark)] underline underline-offset-2">
                  {s.label}
                </a>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[13px] text-[var(--text-subtle)]">원문 공고에 없는 내용은 위 공식 자료로 확인해 보강했어요.</p>
        </Card></section>
      )}
    </>
  );
}
