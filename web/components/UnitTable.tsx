/**
 * 주택형별 임대조건 표 — 공고문 PDF 를 열지 않아도 되게.
 *
 * 왜 (2026-12-04 이용자 체험 보고서): 상세를 봐도 "보증금 2,400만원 ~ 3,400만원" 같은 범위만 보여서,
 * 정확한 금액을 확인하려면 30~60쪽 공고문을 열어야 했다. 파이프라인이 공고문 표를 글자로 풀어
 * 전용면적·세대수·보증금·월세를 넘겨 주면, 여기서 한눈에 보이는 표로 다시 세운다.
 *
 * 같은 면적이 가군/나군으로 나뉘는 공고가 많아 '구분' 칸을 함께 둔다. 값이 없으면 그 칸은 그리지 않는다.
 * 주택형은 공고문 표에 적힌 대로 둔다 — "26.34㎡" 처럼 전용면적이기도 하고, "26형" 처럼 형 이름만 있기도 하다(2026-12-10).
 */
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import type { UnitRow } from "@/lib/program-guide";

export default function UnitTable({ units, location }: { units: UnitRow[]; location?: string }) {
  if (!units.length && !location) return null;
  const hasComplex = units.some((row) => row.complex);
  const hasGroup = units.some((row) => row.group);
  const hasHouseholds = units.some((row) => row.households);

  return (
    <Card elevation="low" className="p-5" aria-label="주택형별 임대조건">
      <Heading level={3} className="text-base">주택형별 임대조건</Heading>
      {location ? (
        <p className="mt-1 text-[13px] leading-relaxed text-[var(--text-muted)]">
          <span className="font-bold text-[var(--text-subtle)]">단지 위치</span> {location}
        </p>
      ) : null}

      {units.length ? (
        <>
          <div className="table-wrap mt-3">
            <table className="data-table">
              <caption className="sr-only">주택형별 전용면적·세대수·임대보증금·월임대료</caption>
              <thead>
                <tr>
                  {hasComplex ? <th scope="col">단지</th> : null}
                  <th scope="col">주택형</th>
                  {hasGroup ? <th scope="col">구분</th> : null}
                  {hasHouseholds ? <th scope="col" className="num">세대수</th> : null}
                  <th scope="col" className="num">임대보증금</th>
                  <th scope="col" className="num">월임대료</th>
                </tr>
              </thead>
              <tbody>
                {units.map((row) => (
                  <tr key={`${row.complex ?? ""}-${row.area}-${row.group ?? ""}`}>
                    {hasComplex ? <td className="text-[var(--text-subtle)]">{row.complex || "—"}</td> : null}
                    <td className="font-semibold">{row.area}</td>
                    {hasGroup ? <td className="text-[var(--text-subtle)]">{row.group || "—"}</td> : null}
                    {hasHouseholds ? (
                      <td className="num text-[var(--text-muted)]">{row.households ? `${row.households.toLocaleString("ko-KR")}호` : "—"}</td>
                    ) : null}
                    <td className="num">{row.deposit ?? "—"}</td>
                    <td className="num">{row.monthly ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11.5px] leading-relaxed text-[var(--text-subtle)]">
            공고문의 임대조건 표에서 옮긴 값입니다. 계약금·잔금 비율, 갱신 시 할증, 소득 구간별 조건은 공고문 원문을 확인하세요.
            같은 면적이라도 가군·나군(소득 구간)에 따라 금액이 다릅니다.
          </p>
        </>
      ) : (
        <p className="mt-2 text-[12.5px] leading-relaxed text-[var(--text-subtle)]">
          이 공고는 주택형별 금액이 표로 정리되지 않았습니다. 공고문의 임대조건 표를 확인하세요.
        </p>
      )}
    </Card>
  );
}
