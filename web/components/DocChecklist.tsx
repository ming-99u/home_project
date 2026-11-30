"use client";

/**
 * 서류 준비 체크리스트 — 항목을 눌러 완료 표시하고 진행률(2/4 준비됨)을 본다.
 *
 * 체크 상태는 브라우저 localStorage 에 글(slug)별로만 저장한다 — 새로고침해도 유지되고,
 * 서버에는 아무것도 보내지 않는다(누가 무엇을 준비했는지 수집하지 않는다).
 * 항목 이름으로 저장하므로 서류 목록이 늘거나 순서가 바뀌어도 체크가 엉뚱한 줄에 붙지 않는다.
 */
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Heading } from "@astryxdesign/core/Heading";
import { useEffect, useMemo, useState } from "react";
import { track } from "@/lib/track";

const keyFor = (slug: string) => `bokji-docs:v1:${slug}`;

export default function DocChecklist({ docs, slug }: { docs: string[]; slug: string }) {
  const [checked, setChecked] = useState<string[]>([]);
  const [ready, setReady] = useState(false);

  // 서버 렌더 결과와 어긋나지 않게 저장값은 마운트 뒤에 읽는다
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(keyFor(slug));
      const saved = raw ? (JSON.parse(raw) as unknown) : [];
      if (Array.isArray(saved)) setChecked(saved.filter((d): d is string => typeof d === "string"));
    } catch {
      /* 사생활 보호 모드·저장 공간 부족이면 체크 없이 시작한다 */
    }
    setReady(true);
  }, [slug]);

  const save = (next: string[]) => {
    setChecked(next);
    try {
      window.localStorage.setItem(keyFor(slug), JSON.stringify(next));
    } catch {
      /* 저장이 막혀도 이번 화면에서는 체크된 채로 둔다 */
    }
  };

  const done = useMemo(() => docs.filter((d) => checked.includes(d)).length, [docs, checked]);
  const pct = docs.length ? Math.round((done / docs.length) * 100) : 0;

  const toggle = (doc: string, nextDone: number) => {
    const next = checked.includes(doc) ? checked.filter((d) => d !== doc) : [...checked, doc];
    save(next);
    if (nextDone === docs.length) track("doc_checklist_done", { slug });
  };

  return (
    <section aria-labelledby="doccheck"><Card elevation="low" padding={6}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <Heading level={2} id="doccheck">
          서류 준비 체크리스트
        </Heading>
        <p className="text-[13.5px] font-semibold text-[var(--accent-dark)]" aria-live="polite">
          {done}/{docs.length} 준비됨
        </p>
      </div>
      <p className="mt-1 text-[13px] text-[var(--text-subtle)]">
        챙긴 서류를 눌러 표시해 두세요. 이 브라우저에만 저장돼요.
      </p>

      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--surface-subtle)]" aria-hidden="true">
        <div className="h-full rounded-full bg-[var(--accent)] transition-all" style={{ width: `${pct}%` }} />
      </div>

      <ul className="mt-3 divide-y divide-[var(--border)]">
        {docs.map((doc) => {
          const on = checked.includes(doc);
          return (
            <li key={doc} className="py-2.5">
              <CheckboxInput label={doc} value={on} onChange={() => toggle(doc, on ? done - 1 : done + 1)} width="100%" />
            </li>
          );
        })}
      </ul>

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--text-subtle)]">
        <span>{done === docs.length ? "모두 준비했어요. 신청 기간을 확인하세요." : `남은 서류 ${docs.length - done}개`}</span>
        {ready && done > 0 && (
          <Button variant="ghost" label="체크 지우기" onClick={() => save([])} />
        )}
      </div>
    </Card></section>
  );
}
