"use client";

/**
 * 계산기 결과 아래 "지금 모집 중인 공고" — 통과한 유형의 실제 공고 3건(2026-12-03 두 사이트 통일).
 *
 * 계산기는 클라이언트에서 입력이 바뀌므로, 유형별 목록을 서버에서 미리 받아 두고
 * 지금 통과한 유형만 골라 그린다 (입력을 바꾸면 목록도 따라 바뀐다).
 * 공고가 하나도 없으면 칸을 통째로 숨긴다 — 빈 목록이 '결과'처럼 보이지 않게.
 */
import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Selector } from "@astryxdesign/core/Selector";
import Link from "next/link";
import { CATEGORY_COLORS, categoryLabel } from "@/lib/constants";
import { deadlineDisplay } from "@/lib/deadline";
import type { ProgramRecord } from "@/lib/db";
import { plainText } from "@/lib/site";

interface Props {
  groups: Record<string, ProgramRecord[]>;
  /** 우선순위 순서의 유형 (예: 통과한 유형, 고른 유형) */
  categories: string[];
  limit?: number;
  /** 제목 앞에 붙는 말 — 없으면 "지금 모집 중인 공고" */
  headline?: string;
  /** 유형을 직접 고르는 계산기(보증금↔월세)에만 — 고른 유형의 공고를 보여 준다 */
  picker?: {
    value: string;
    options: { value: string; label: string }[];
    onChange: (value: string) => void;
  };
}

export default function CalcRelatedPrograms({ groups, categories, limit = 3, headline, picker }: Props) {
  const seen = new Set<string>();
  const picked: ProgramRecord[] = [];
  for (const category of categories) {
    for (const program of groups[category] ?? []) {
      const slug = program.fields.슬러그;
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      picked.push(program);
      if (picked.length >= limit) break;
    }
    if (picked.length >= limit) break;
  }
  if (picked.length === 0 && !picker) return null;

  const only = categories.length === 1 ? categories[0] : null;
  const title = headline ?? (only ? `지금 모집 중인 ${categoryLabel(only)} 공고` : "지금 모집 중인 공공임대 공고");

  return (
    <Card elevation="low" className="mt-6 p-5">
      <Heading level={2} className="text-base">{title}</Heading>
      {picker && (
        <div className="mt-3">
          <Selector
            label="공급 유형"
            options={picker.options}
            value={picker.value}
            onChange={picker.onChange}
          />
        </div>
      )}
      {picked.length > 0 ? (
        <>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-subtle)]">
            방금 확인한 조건과 같은 유형의 공고예요. 실제 자격·임대조건은 각 공고문에서 다시 확인하세요.
          </p>
          <ul className="mt-3 divide-y divide-[var(--border)]">
        {picked.map((program) => {
          const f = program.fields;
          const slug = f.슬러그 as string;
          const color = CATEGORY_COLORS[f.카테고리] || "#64748b";
          const region = [f.시도, f.시군구].filter(Boolean).join(" ");
          const dl = deadlineDisplay(f.마감일);
          return (
            <li key={slug} className="py-3">
              <Link href={`/post/${encodeURIComponent(slug)}`} className="group block">
                <div className="flex items-center gap-2">
                  <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--text)] group-hover:underline">
                    {f.사업명}
                  </span>
                  {dl.dday && <Badge label={dl.dday} variant="neutral" />}
                </div>
                <p className="mt-1 pl-4 text-[13px] leading-relaxed text-[var(--text-muted)]">
                  {[region, plainText(f.지원금액)].filter(Boolean).join(" · ")}
                </p>
              </Link>
            </li>
          );
        })}
          </ul>
        </>
      ) : (
        <p className="mt-3 text-[13px] leading-relaxed text-[var(--text-subtle)]">
          지금은 이 유형의 모집 공고가 없어요. 새 공고가 올라오면 알려 드릴게요.
        </p>
      )}
      <p className="mt-3 text-[13px]">
        <Link href="/latest" className="text-[var(--accent-dark)] underline underline-offset-2">
          새로 올라온 공고 전체 보기 →
        </Link>
      </p>
    </Card>
  );
}
