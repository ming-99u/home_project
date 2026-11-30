/**
 * 바뀐 내용 — 공고 원문이 바뀐 날짜와 칸. 정보가 언제 기준인지 보여 줘 신뢰를 높인다.
 */
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import type { ProgramChange } from "@/lib/db";
import { plainText } from "@/lib/site";

const LABEL: Record<string, string> = {
  amount: "지원 내용",
  target: "지원 대상·기준",
  deadline: "신청 기간",
  apply_method: "신청 방법",
};

const clip = (s: string | null) => {
  const t = plainText(s);
  return t.length > 180 ? `${t.slice(0, 180)}…` : t || "(없음)";
};

export default function ProgramChanges({ changes }: { changes: ProgramChange[] }) {
  if (!changes.length) return null;
  return (
    <section aria-labelledby="changes"><Card elevation="low" padding={6}>
      <Heading level={2} id="changes" className="mb-3">공고에서 바뀐 내용</Heading>
      <ul className="space-y-2.5">
        {changes.map((c, i) => (
          <li key={i} className="text-sm"><Card variant="muted" padding={3}>
            <p className="font-medium text-[var(--text)]">
              {c.changed_at.slice(0, 10)} · {LABEL[c.field] ?? c.field}
            </p>
            <Collapsible defaultIsOpen={false} trigger="바뀐 내용 보기">
              <p className="mt-1.5 text-[14px] text-[var(--text-subtle)] line-through">{clip(c.before)}</p>
              <p className="mt-1 text-[14px] text-[var(--text)]">{clip(c.after)}</p>
            </Collapsible>
          </Card></li>
        ))}
      </ul>
      <p className="mt-2 text-xs text-[var(--text-subtle)]">공고문이 바뀌면 자동으로 기록해요. 아래 설명은 바뀐 공고문 기준으로 다시 정리해요.</p>
    </Card></section>
  );
}
