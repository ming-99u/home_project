import Link from "next/link";

/**
 * 상세 페이지 맨 아래의 신뢰 박스 — 출처 · 최종 확인일 · 민간 서비스 고지 · 오류 신고.
 *
 * 왜 (2026-12-04): 상세를 다 읽은 사람이 "이 숫자를 어디서 가져왔고 언제 확인했는지, 공식 사이트인지"를
 * 마지막에 한 번에 확인할 수 있어야 한다. 애드센스·검색 품질 모두에서 요구하는 신뢰 신호이기도 하다.
 * 모든 상세 페이지(공고·자금·비교)에 같은 모양으로 둔다.
 */
export default function TrustBox({
  source,
  checkedAt,
  sourceUrl,
  note,
}: {
  /** 정보 제공 기관 — 예: "기업마당(중소벤처기업부)" */
  source: string;
  /** 최종 확인일 YYYY-MM-DD */
  checkedAt?: string | null;
  /** 원문 사이트 주소 (있으면 링크) */
  sourceUrl?: string | null;
  /** 페이지별로 덧붙일 한 줄 */
  note?: string;
}) {
  return (
    <aside
      aria-label="정보 출처와 이용 안내"
      className="mt-10 rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface-subtle)] p-4"
    >
      <dl className="grid gap-2 text-[12.5px] leading-relaxed text-[var(--text-muted)] sm:grid-cols-2">
        <div className="flex gap-2">
          <dt className="shrink-0 font-bold text-[var(--text)]">정보 제공</dt>
          <dd className="min-w-0">
            {sourceUrl ? (
              <a href={sourceUrl} target="_blank" rel="noopener noreferrer nofollow" className="underline underline-offset-2">
                {source} ↗
              </a>
            ) : (
              source
            )}
          </dd>
        </div>
        <div className="flex gap-2">
          <dt className="shrink-0 font-bold text-[var(--text)]">최종 확인</dt>
          <dd className="min-w-0">{checkedAt || "확인일 없음"}</dd>
        </div>
      </dl>
      {note ? <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-subtle)]">{note}</p> : null}
      <p className="mt-2 text-[12px] leading-relaxed text-[var(--text-subtle)]">
        본 사이트는 정부·공공기관의 공식 사이트가 아닌 <strong className="text-[var(--text-muted)]">민간 정보 제공 서비스</strong>입니다.
        금리·한도·지원 여부는 기관 공고와 심사 결과가 기준입니다.
      </p>
      <p className="mt-1.5 text-[12px]">
        <Link href="/contact" className="font-bold text-[var(--accent-dark)] underline underline-offset-2">
          내용이 틀렸나요? 오류 신고하기 →
        </Link>
      </p>
    </aside>
  );
}
