/**
 * 자주 막히는 함정 · 탈락 사유 TOP 3.
 *
 * 1순위는 home_programs.pitfalls (2차 가공이 채운 칸), 없으면 guide.mistakes 를 같은 모양으로 보여 준다
 * (lib/detail-blocks.ts 의 fallback). 둘 다 없으면 이 블록 자체를 그리지 않는다 — 빈 칸보다 없는 편이 낫다.
 */
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import type { Pitfall } from "@/lib/detail-blocks";

export default function PitfallsBlock({
  pitfalls,
  source,
  color,
}: {
  pitfalls: Pitfall[];
  source: "db" | "guide" | "mixed" | "none";
  color: string;
}) {
  if (!pitfalls.length) return null;
  return (
    <section aria-labelledby="pitfalls"><Card elevation="low" padding={6}>
      <Heading level={2} id="pitfalls" className="mb-1">
        <span aria-hidden="true" className="mr-2 inline-block h-4 w-0.5 rounded-full align-middle" style={{ backgroundColor: color }} />
        자주 막히는 함정 · 탈락 사유 TOP {pitfalls.length}
      </Heading>
      <p className="mb-3 text-[13px] text-[var(--text-subtle)]">
        {source === "db"
          ? "공고 조건을 잘못 읽어 떨어지는 경우를 먼저 모았어요."
          : source === "mixed"
            ? "공고 조건을 잘못 읽어 떨어지는 경우와, 원문에서 확인한 조건을 함께 모았어요."
            : "공고 원문에서 확인한, 놓치면 지원받기 어려운 조건이에요."}
      </p>
      <ol className="space-y-2.5">
        {pitfalls.map((p, i) => (
          <li key={`${p.title}-${i}`}>
            <Banner status="warning" icon={<Badge variant="warning" label={i + 1} />} title={p.title} description={p.detail || undefined} />
          </li>
        ))}
      </ol>
    </Card></section>
  );
}
