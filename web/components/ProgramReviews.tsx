/**
 * 직접 신청해 본 사람들 이야기 — 수집한 후기를 우리 말로 정리한 경험 정보.
 *
 * 공식 사실(금액·자격)과 섞이지 않게 게시물 아래쪽 별도 섹션에 두고, 개인 경험이라는 점을 분명히 적는다.
 * 화면에는 작성자를 "익명"으로만 적고, 어느 사이트에서 왔는지(사이트 이름·원문 링크)도 드러내지 않는다.
 */
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { recentReviews, type ProgramReview } from "@/lib/program-guide";
import { josa } from "@/lib/seo";

/**
 * 글 위쪽(휴대폰)·오른쪽 카드(넓은 화면)에 두는 후기 미리보기 — 누르면 아래 후기 섹션으로 간다.
 *
 * 예전에는 첫 후기 문장을 그대로 3줄 보여 줬는데, 같은 문장이 바로 아래 후기 카드에서 또 나와
 * 한 글에서 두 번 읽히고 자동 생성 티가 났다. 미리보기에서는 문장을 빼고 무엇이 있는지만 알린다.
 */
export function ReviewTeaser({ reviews: all }: { reviews: ProgramReview[] }) {
  const reviews = recentReviews(all);
  if (!reviews.length) return null;
  return (
    <a href="#reviews" className="block">
      <Card variant="muted" padding={4}>
        <VStack gap={1}>
          <Text size="sm" weight="semibold">
            직접 신청해 본 사람들 이야기 <Text size="sm" weight="semibold" color="accent">{reviews.length}건</Text>
          </Text>
          <Text size="sm" color="secondary">걸린 기간, 막혔던 서류처럼 실제로 겪은 것만 짧게 정리했어요.</Text>
          <Text size="sm" weight="medium" color="accent">후기 모두 보기 ↓</Text>
        </VStack>
      </Card>
    </a>
  );
}

export default function ProgramReviews({ reviews: all, name }: { reviews: ProgramReview[]; name: string }) {
  const reviews = recentReviews(all);
  if (!reviews.length) return null;
  return (
    <section aria-labelledby="reviews">
      <Card variant="muted" padding={6}>
        <Heading level={2} id="reviews">직접 신청해 본 사람들 이야기</Heading>
        <Text as="p" display="block" size="sm" color="secondary">{josa(name, "을", "를")} 신청해 본 분들이 남긴 경험과 준비 팁이에요.</Text>
        <ul className="mt-4 space-y-3">
          {reviews.map((r) => (
            <li key={r.url}>
              <Card padding={4}>
                <VStack gap={2}>
                  <Text as="p" display="block" size="sm">{r.summary}</Text>
                  <Text as="p" display="block" size="sm" color="secondary">익명 · {r.date.replace("-", ".")}</Text>
                </VStack>
              </Card>
            </li>
          ))}
        </ul>
        <div className="mt-3">
          <Text as="p" display="block" size="sm" color="secondary">
            개인 경험이라 지역·시기·상황에 따라 다를 수 있어요. 정확한 금액과 자격은 위의 공식 정보를 확인해 주세요.
          </Text>
        </div>
      </Card>
    </section>
  );
}
