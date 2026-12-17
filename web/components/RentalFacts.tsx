/**
 * 공공임대 상세의 '임대조건 · 자격 기준 · 모집 일정' 카드.
 *
 * 파이프라인(refine.py)이 공고문에서 뽑은 값만 보여 준다. 없는 칸은 그리지 않는다.
 * 임대보증금·월임대료는 공고마다 주택형이 여러 개라 범위로 온다 — 정확한 금액은 공고문 표에 있다.
 *
 * 2026-12-15: 금액은 **DB 칸(deposit_min·rent_min)이 먼저**다. 예전에는 해설(guide.rent)의 글자만
 * 읽어, DB 칸이 NULL 인 매입임대(1105·1156·1157)에 해설에 남은 상호전환 **예시** "300만원 / 1만원"이
 * 임대조건처럼 나갔다. 넘겨받는 terms 는 DB 칸 + (예시를 걸러 낸) 해설 값을 합친 것이라,
 * 여기서는 그 숫자만 그린다(lib/rental-terms.ts 의 mergeTerms·termsFromGuideRent).
 */
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Badge } from "@astryxdesign/core/Badge";
import type { ProgramGuide } from "@/lib/program-guide";
import { isPastMoveIn, tidyAmountText } from "@/lib/display-format";
import { noMonthlyRent, termsRange, type RentalTerms } from "@/lib/rental-terms";
import { alignScheduleRows, hasScheduleDate, tidyScheduleValue } from "@/lib/schedule-facts";

const SCHEDULE_LABEL: Record<string, string> = {
  접수: "접수 기간",
  방문접수: "방문 접수",
  현장접수: "현장 접수",
  서류심사발표: "서류심사 대상자 발표",
  서류제출대상자발표: "서류제출 대상자 발표",
  서류제출: "서류 제출",
  당첨자발표: "당첨자 발표",
  계약: "계약 기간",
  입주예정: "입주 예정",
  마감: "접수 마감",
};

/** 일정 값에 날짜가 있는가 — 라벨만 남은 행("당첨자 발표")을 화면에 그리지 않기 위한 기준(2026-12-07) */
export { hasScheduleDate };

export default function RentalFacts({
  guide,
  terms,
  color,
  agency,
  complex,
  referenceDate,
  applyStart,
  applyEnd,
}: {
  guide: ProgramGuide | null | undefined;
  /** 임대보증금·월임대료 범위(원) — DB 칸 먼저, 없으면 해설 값(예시 제외). lib/rental-terms 의 mergeTerms */
  terms?: RentalTerms | null;
  color?: string;
  /** 공사 코드 (LH/SH/GH) */
  agency?: string;
  complex?: string;
  /** 공고 기준일(접수 마감·확인일) — 옛 입주예정일을 걸러내는 기준 연도 */
  referenceDate?: string | null;
  /** 접수 시작일(home_programs.apply_start) — 표의 접수 기간을 이 날짜에 맞춘다 (2026-12-12) */
  applyStart?: string | null;
  /** 접수 마감일(home_programs.apply_end) */
  applyEnd?: string | null;
}) {
  if (!guide) return null;
  const { rent, qualification, schedule } = guide;
  const depositText = termsRange(terms?.depositMin, terms?.depositMax);
  const monthlyText = termsRange(terms?.rentMin, terms?.rentMax);
  // 같은 화면의 '얼마' 칸은 "월세는 없습니다"라고 하는데 '임대조건'만 `공고문 확인`으로 비던 모순
  // (2026-12-17 gh:930·931·lh:…1224) — 해설이 월세 없음을 말하면 그렇게 적는다.
  const monthlyAbsent = !monthlyText && noMonthlyRent(guide);
  const hasRent = !!(depositText || monthlyText || rent?.conversion);
  const hasQual = !!(qualification && (qualification.income || qualification.asset || qualification.vehicle));
  // 옛 예시·사업준공일이 '입주예정'으로 들어온 값은 보여 주지 않는다 (2026-12-04 이용자 체험 보고서)
  // 날짜 없이 라벨만 남은 행도 숨긴다 — "당첨자 발표"만 두 줄 보이면 일정을 확인한 것처럼 보인다(2026-12-07)
  // 값 앞의 표 머리글(`당첨자발표일 : `)과 자리표시 날짜(`9999.01.01`)도 여기서 걷어 낸다(2026-12-08)
  const scheduleRows = schedule
    ? alignScheduleRows(
        Object.entries(schedule)
          .map(([key, value]) => [key, tidyScheduleValue(String(value ?? ""))] as const)
          .filter(
            ([key, value]) =>
              !!value &&
              hasScheduleDate(String(value)) &&
              !(key === "입주예정" && isPastMoveIn(String(value), referenceDate))
          ),
        applyStart,
        applyEnd,
        // 접수 시작일이 DB 에 없을 때 쓰는 대체값 — 한눈에 보기 '언제'(2026-12-12)
        guide.quick?.when,
      )
    : [];
  if (!hasRent && !hasQual && scheduleRows.length === 0) return null;
  // 금액이 비어도 자리와 안내를 남긴다 — '한눈에 보기'에서 얼마가 통째로 빠지던 문제
  const rentRows = [
    { label: "임대보증금", value: depositText ? tidyAmountText(depositText) : "공고문 확인" },
    {
      label: "월임대료",
      value: monthlyText ? tidyAmountText(monthlyText) : monthlyAbsent ? "없음 (보증금만)" : "공고문 확인",
    },
  ];

  return (
    <section aria-label="임대조건과 자격" className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Heading level={2} className="text-lg">임대조건 · 자격 · 일정</Heading>
        {agency && <Badge label={agency} />}
        {complex && <span className="text-sm text-[var(--text-subtle)]">{complex}</span>}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {(hasRent || hasQual || scheduleRows.length > 0) && (
          <Card elevation="low" className="p-5">
            <Heading level={3} className="text-base">임대조건</Heading>
            <dl className="mt-3 space-y-2 text-sm">
              {rentRows.map((row) => (
                <div key={row.label} className="flex gap-3">
                  <dt className="w-20 shrink-0 text-[var(--text-subtle)]">{row.label}</dt>
                  <dd
                    className={`min-w-0 font-semibold ${row.value === "공고문 확인" ? "text-[var(--text-subtle)]" : ""}`}
                    style={row.value === "공고문 확인" || !color ? undefined : { color }}
                  >
                    {row.value}
                  </dd>
                </div>
              ))}
              {rent?.conversion && (
                <div className="flex gap-3">
                  <dt className="w-20 shrink-0 text-[var(--text-subtle)]">전환</dt>
                  <dd className="min-w-0 leading-relaxed">{rent.conversion}</dd>
                </div>
              )}
            </dl>
            <p className="mt-3 text-xs text-[var(--text-subtle)]">
              {monthlyAbsent
                ? "이 공고는 월세 없이 보증금만 냅니다(장기전세). 주택형마다 보증금이 다르니 공고문의 임대조건 표를 보세요."
                : "주택형마다 보증금·월세가 달라요. 정확한 금액과 전환 한도는 공고문의 임대조건 표를 보세요."}
            </p>
          </Card>
        )}

        {hasQual && (
          <Card elevation="low" className="p-5">
            <Heading level={3} className="text-base">소득·자산 기준</Heading>
            <dl className="mt-3 space-y-2 text-sm">
              {qualification?.income && (
                <div className="flex gap-3">
                  <dt className="w-16 shrink-0 text-[var(--text-subtle)]">소득</dt>
                  <dd className="min-w-0 leading-relaxed">{qualification.income}</dd>
                </div>
              )}
              {qualification?.asset && (
                <div className="flex gap-3">
                  <dt className="w-16 shrink-0 text-[var(--text-subtle)]">자산</dt>
                  <dd className="min-w-0 leading-relaxed">{tidyAmountText(qualification.asset)}</dd>
                </div>
              )}
              {qualification?.vehicle && (
                <div className="flex gap-3">
                  <dt className="w-16 shrink-0 text-[var(--text-subtle)]">자동차</dt>
                  <dd className="min-w-0 leading-relaxed">{tidyAmountText(qualification.vehicle)}</dd>
                </div>
              )}
            </dl>
            <p className="mt-3 text-xs text-[var(--text-subtle)]">
              공고일 기준이며, 소득·자산은 당첨 뒤 사회보장정보시스템으로 확인해요.
            </p>
          </Card>
        )}
      </div>

      {scheduleRows.length > 0 && (
        <Card elevation="low" className="p-5">
          <Heading level={3} className="text-base">모집 일정</Heading>
          <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {scheduleRows.map(([key, value]) => (
              <div key={key} className="flex gap-3">
                <dt className="w-28 shrink-0 text-[var(--text-subtle)]">{SCHEDULE_LABEL[key] ?? key}</dt>
                <dd className="min-w-0">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-[var(--text-subtle)]">공고문에 적힌 일정이에요. 공사 사정으로 바뀔 수 있어요.</p>
        </Card>
      )}
    </section>
  );
}
