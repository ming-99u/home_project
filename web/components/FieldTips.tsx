import { Badge } from "@astryxdesign/core/Badge";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import Link from "next/link";
import { FIELD_TIPS_NOTE, reviewTopicLabel, stripThirdPerson, tipExcerpt, type FieldTip } from "@/lib/reviews";

/**
 * 공고 상세의 "청약·입주 현장 후기".
 *
 * 파이프라인이 공개 글을 읽고 다시 쓴 팁을 보여 준다. 회원이 쓴 후기(CommunityProgramReviews)와
 * 다른 칸이라 따로 둔다 — 회원 글에는 댓글·작성이 붙지만 이 칸은 읽기만 한다.
 */
export default function FieldTips({ tips, topic }: { tips: FieldTip[]; topic?: string }) {
  // 3인칭 이름이 남은 문장은 빼고 그린다 — 문장이 하나도 안 남는 팁은 카드도 만들지 않는다(2026-12-07)
  const shown = tips
    .map((tip) => ({ ...tip, body: stripThirdPerson(tip.body) }))
    .filter((tip) => tip.body.trim().length > 0);
  if (!shown.length) return null;
  return (
    <section id="field-tips" aria-labelledby="field-tips-heading">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Heading level={2} id="field-tips-heading">청약·입주 현장 후기</Heading>
        <Badge variant="info" label={`${shown.length}건`} />
      </div>
      <div className="space-y-3">
        {shown.map((tip) => (
          <Card key={tip.id} elevation="low" padding={5}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="neutral" label={reviewTopicLabel(tip.topic || topic)} />
              <Text as="span" size="sm" color="secondary">{tip.headline}</Text>
            </div>
            <Text as="p" display="block" className="mt-2 text-[15px] leading-[1.8] text-[var(--text)]">{tip.body}</Text>
          </Card>
        ))}
      </div>
      <Text as="p" display="block" size="sm" color="secondary" className="mt-2">{FIELD_TIPS_NOTE}</Text>
      <div className="mt-2">
        <Link href="/community" className="text-[13px] font-semibold text-[var(--accent-dark)] underline-offset-2 hover:underline">
          청약 팁·경험 게시판에서 더 보기 →
        </Link>
      </div>
    </section>
  );
}

/** 게시판용 한 줄 카드 — 공고로 가는 링크가 붙는다 */
export function FieldTipCard({ tip }: { tip: FieldTip }) {
  const href = tip.program_slug ? `/post/${encodeURIComponent(tip.program_slug)}` : null;
  return (
    <Card elevation="low" padding={4}>
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="neutral" label={reviewTopicLabel(tip.topic)} />
        {tip.program_name && (
          <Text as="span" size="sm" color="secondary" className="min-w-0 truncate">
            {href ? (
              <Link href={href} className="underline-offset-2 hover:underline">{tip.program_name}</Link>
            ) : (
              tip.program_name
            )}
          </Text>
        )}
      </div>
      <Text as="p" display="block" size="sm" weight="semibold" className="mt-2">{tip.headline}</Text>
      <Text as="p" display="block" size="sm" color="secondary" className="mt-1">{tipExcerpt(tip.body, 110)}</Text>
    </Card>
  );
}
