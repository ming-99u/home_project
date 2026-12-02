/**
 * 전년 대비 바뀐 기준 (최신화 포인트).
 *
 * home_programs.year_changes (migration 022) 를 2차 가공이 채운다 — 금액·소득 기준·기간·대상이 해마다 바뀌는
 * 사업에서 "작년 기준으로 알고 있으면 떨어지는" 지점을 표로 보여 준다. 값이 없으면 블록을 그리지 않는다.
 */
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import type { YearChange } from "@/lib/detail-blocks";

export default function YearChangesBlock({ changes, color }: { changes: YearChange[]; color: string }) {
  if (!changes.length) return null;
  const hasPairs = changes.some((c) => c.before || c.after);
  return (
    <section aria-labelledby="year-changes"><Card variant="blue" padding={6}>
      <Heading level={2} id="year-changes" className="mb-1">
        <span aria-hidden="true" className="mr-2 inline-block h-4 w-0.5 rounded-full align-middle" style={{ backgroundColor: color }} />
        전년 대비 바뀐 기준
      </Heading>
      <p className="mb-3 text-[13px] text-[var(--text-subtle)]">
        지난해 기준으로 알고 있으면 조건에서 어긋날 수 있어요. 신청 전에 지금 기준을 확인하세요.
      </p>

      {hasPairs ? (
        <div className="overflow-x-auto">
          <Table className="w-full text-[14px]">
            <TableHeader>
              <TableRow className="text-left text-[var(--text-muted)]">
                <TableHeaderCell className="py-1.5 pr-3 font-semibold">항목</TableHeaderCell>
                <TableHeaderCell className="py-1.5 pr-3 font-semibold">이전</TableHeaderCell>
                <TableHeaderCell className="py-1.5 font-semibold">지금</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {changes.map((c, i) => (
                <TableRow key={`${c.item}-${i}`} className="border-t border-[var(--accent-border)] align-top">
                  <TableCell className="py-2 pr-3 text-[var(--text)]">
                    {c.item}
                    {c.note && <span className="mt-0.5 block text-[12.5px] text-[var(--text-subtle)]">{c.note}</span>}
                  </TableCell>
                  <TableCell className="py-2 pr-3 text-[var(--text-muted)]">{c.before || "—"}</TableCell>
                  <TableCell className="py-2 font-semibold text-[var(--accent-dark)]">{c.after || "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      ) : (
        <ul className="space-y-2 text-sm leading-relaxed text-[var(--text-muted)]">
          {changes.map((c, i) => (
            <li key={`${c.item}-${i}`}>
              · <span className="font-medium text-[var(--text)]">{c.item}</span>
              {c.note ? ` ${c.note}` : ""}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-[13px] text-[var(--text-subtle)]">바뀐 기준은 공고 원문과 담당 기관 안내로 확인해 주세요.</p>
    </Card></section>
  );
}
