"use client";

/**
 * 후기·건의 쓰기/고치기 폼 — 자료 상세와 게시판이 같이 쓴다.
 *
 * 분류는 후기·꿀팁과 건의·제보 둘이다. 질문(question)은 2026-11-30 에 없앴고, 그 전에 쓴 글을 고칠 때만 남아 있다.
 * 로그인 확인은 부모(화면)가 한다. 여기서는 보내기만 하고, 검증·권한은 서버가 다시 본다
 * (POST /api/community/posts, PATCH /api/community/posts/[id]).
 */
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { ToggleButton } from "@astryxdesign/core/ToggleButton";
import { useEffect, useState } from "react";
import {
  COMMUNITY_CATEGORIES, LIMITS, OUTCOME_CHOICES,
  type CommunityCategory,
  type WritableCategory,
} from "@/lib/community-rules";
import type { CommunityPost } from "@/lib/community-types";

interface Props {
  /** 자료 상세에서 쓰면 그 자료에 붙는다 */
  programId?: string | null;
  programName?: string | null;
  /** 게시판에서 쓸 때 — 자료를 검색해 고르거나 연결을 해제할 수 있다 (상세에서는 고정) */
  allowProgramChange?: boolean;
  defaultCategory?: WritableCategory;
  /** 수정 모드 — 원래 글을 채워 넣는다 */
  editing?: CommunityPost | null;
  onSaved: (postId: string) => void;
  onCancel?: () => void;
}

interface PickedProgram {
  id: string;
  name: string;
  meta?: string;
}

export default function CommunityComposer({
  programId,
  programName,
  allowProgramChange = false,
  defaultCategory = "review",
  editing,
  onSaved,
  onCancel,
}: Props) {
  const [category, setCategory] = useState<CommunityCategory>(editing?.category ?? defaultCategory);  const [title, setTitle] = useState(editing?.title ?? "");
  const [content, setContent] = useState(editing?.body ?? "");
  const [outcome, setOutcome] = useState(editing?.tips.outcome ?? "");
  const [duration, setDuration] = useState(editing?.tips.duration ?? "");
  const [docs, setDocs] = useState(editing?.tips.docs ?? "");
  const [program, setProgram] = useState<PickedProgram | null>(
    programId ? { id: programId, name: programName ?? "" } : null,
  );
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<PickedProgram[]>([]);
  const [searching, setSearching] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isReview = category === "review";

  // 자료 검색 — 두 글자부터, 250ms 쉬고 한 번만 (타이핑마다 부르지 않는다)
  useEffect(() => {
    const text = query.trim();
    if (!allowProgramChange || program || text.length < 2) {
      setResults([]);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/programs?q=${encodeURIComponent(text)}&pageSize=8`, { signal: ctrl.signal });
        if (!res.ok) {
          setResults([]);
          return;
        }
        const data = (await res.json()) as { records?: { id: string; fields?: Record<string, unknown> }[] };
        setResults(
          (data.records ?? []).map((r) => ({
            id: r.id,
            name: String(r.fields?.사업명 ?? ""),
            meta: [r.fields?.시도, r.fields?.카테고리].filter(Boolean).map(String).join(" · "),
          })),
        );
      } catch {
        /* 중단·실패는 그냥 결과 없음 */
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, program, allowProgramChange]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (title.trim().length < 2) return setError("제목을 2자 이상 적어 주세요");
    if (content.trim().length < 10) return setError("내용을 10자 이상 적어 주세요");
    setBusy(true);
    try {
      const res = await fetch(editing ? `/api/community/posts/${editing.id}` : "/api/community/posts", {
        method: editing ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          category,
          title,
          content,
          tipOutcome: isReview ? outcome : null,
          tipDuration: isReview ? duration : null,
          tipDocs: isReview ? docs : null,
          ...(editing ? {} : { program_id: program?.id ?? null }),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data?.error ?? "저장하지 못했어요. 잠시 뒤 다시 시도해 주세요");
        return;
      }
      onSaved(editing?.id ?? data?.id ?? "");
    } catch {
      setError("저장하지 못했어요. 연결을 확인하고 다시 시도해 주세요");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <Card elevation="low" padding={5}>
        <div className="flex items-center justify-between gap-3">
          <Heading level={3}>
            {editing ? "글 고치기" : "후기·건의 남기기"}
          </Heading>
          {program?.name && !editing && (
            <Text size="sm" color="secondary" maxLines={1}>{program.name}</Text>
          )}
        </div>

        {/* 자료 연결 — 게시판에서만 바꿀 수 있다. 고르지 않으면 일반 후기·건의로 올라간다 */}
        {allowProgramChange && !editing && (
          <Card variant="muted" padding={3} className="mt-4">
            <Text as="p" display="block" size="sm" weight="semibold">
              자료 연결 <Text size="sm" weight="normal" color="secondary">— 선택. 하지 않으면 일반 후기·건의로 올라가요</Text>
            </Text>
            {program ? (
              <div className="mt-2 flex items-center gap-2">
                <span className="min-w-0 flex-1">
                  <Text size="sm" weight="semibold" color="accent" maxLines={1}>
                    {program.name || "선택한 자료"}
                  </Text>
                </span>
                <Button label="연결 해제" variant="ghost" size="sm" onClick={() => { setProgram(null); setQuery(""); }} />
              </div>
            ) : (
              <div className="mt-2">
                <TextInput
                  label="자료 검색"
                  isLabelHidden
                  value={query}
                  onChange={setQuery}
                  placeholder="사업명으로 찾기 — 예: 청년 월세"
                  width="100%"
                />
                {query.trim().length >= 2 && (
                  <ul className="mt-2 max-h-64 overflow-y-auto rounded-xl border border-[var(--border)] bg-white">
                    {searching && <li className="px-3 py-2 text-[14px] text-[var(--text-subtle)]">찾는 중…</li>}
                    {!searching && results.length === 0 && (
                      <li className="px-3 py-2 text-[14px] text-[var(--text-subtle)]">검색 결과가 없어요. 이름을 짧게 적어 보세요.</li>
                    )}
                    {results.map((r) => (
                      <li key={r.id} className="border-t border-[var(--border)] first:border-t-0">
                        <button
                          type="button"
                          onClick={() => { setProgram(r); setQuery(""); }}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-[var(--surface-subtle)]"
                        >
                          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[var(--text)]">{r.name}</span>
                          {r.meta && <span className="shrink-0 text-[13px] text-[var(--text-subtle)]">{r.meta}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </Card>
        )}

        <div className="mt-3 flex flex-wrap gap-1.5">
          {COMMUNITY_CATEGORIES.map((c) => (
            <ToggleButton
              key={c.value}
              label={c.label}
              isPressed={category === c.value}
              onPressedChange={() => setCategory(c.value)}
            />
          ))}
        </div>
        <div className="mt-1.5">
          <Text as="p" display="block" size="sm" color="secondary">
            {COMMUNITY_CATEGORIES.find((c) => c.value === category)?.hint ?? ""}
          </Text>
        </div>

        {/* 건의·제보는 비공개 — 남의 글에 안 보인다는 것을 쓰기 전에 알려 준다 */}
        {category === "suggestion" && (
          <div className="mt-3">
            <Banner
              status="info"
              title="건의·제보 글은 작성한 본인과 관리자만 볼 수 있어요."
              description="다른 회원에게는 보이지 않아요. 계정·개인 사정을 적어도 괜찮아요."
            />
          </div>
        )}

        <div className="mt-4">
          <TextInput
            label="제목"
            value={title}
            onChange={(v) => setTitle(v.slice(0, LIMITS.title))}
            placeholder={isReview ? "예: 서울 청년월세 지원, 3주 만에 입금됐어요" : "잘못된 정보·바라는 점을 한 줄로"}
            width="100%"
          />
        </div>

        <div className="mt-3">
          <TextArea
            label="내용"
            rows={5}
            value={content}
            htmlMaxLength={LIMITS.content}
            onChange={setContent}
            placeholder={
              isReview
                ? "언제 신청했고, 무엇이 걸렸고, 어떻게 해결했는지 적어 주세요. 조건·일정은 공고문과 다를 수 있어요."
                : "어느 공고의 무엇이 어떻게 다른지, 상황(지역·사업명)과 함께 적어 주세요."
            }
            width="100%"
          />
        </div>
        <div className="mt-1 text-right">
          <Text size="sm" color="secondary">{content.length}/{LIMITS.content}</Text>
        </div>

        {isReview && (
          <Card variant="muted" padding={3} className="mt-2">
            <Text as="p" display="block" size="sm" weight="semibold">실전 꿀팁 <Text size="sm" weight="normal" color="secondary">— 비워도 돼요</Text></Text>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {OUTCOME_CHOICES.map((o) => (
                <ToggleButton
                  key={o}
                  label={o}
                  size="sm"
                  isPressed={outcome === o}
                  onPressedChange={() => setOutcome(outcome === o ? "" : o)}
                />
              ))}
            </div>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              <TextInput
                label="소요기간"
                isLabelHidden
                value={duration}
                onChange={(v) => setDuration(v.slice(0, LIMITS.tip))}
                placeholder="소요기간 — 예: 신청부터 지급까지 3주"
                width="100%"
              />
              <TextInput
                label="막혔던 서류·팁"
                isLabelHidden
                value={docs}
                onChange={(v) => setDocs(v.slice(0, LIMITS.tip))}
                placeholder="막혔던 서류·팁 — 예: 재직증명서 최근 1개월"
                width="100%"
              />
            </div>
          </Card>
        )}

        {error && (
          <div className="mt-3">
            <Banner status="error" title={error} role="alert" />
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button label={busy ? "저장 중…" : editing ? "수정 저장" : "등록하기"} variant="primary" type="submit" isDisabled={busy} />
          {onCancel && (
            <Button label="취소" variant="secondary" onClick={onCancel} />
          )}
          <span className="ml-auto">
            <Text size="sm" color="secondary">작성자 이름은 모두 익명으로 표시돼요</Text>
          </span>
        </div>
      </Card>
    </form>
  );
}
