/**
 * 공급 유형 아이콘 — 이모지 대신 단색 라인 아이콘.
 * 이모지는 OS·브라우저마다 모양이 달라 통일감을 깨뜨린다.
 */
const PATHS: Record<string, string> = {
  전체: "M4 6h16M4 12h16M4 18h16",
  // 집 + 반짝임 — 행복주택
  행복주택: "M3 11l9-7 9 7M5 10v10h14V10M10 20v-6h4v6M18 4v3M20 5.5h-4",
  // 아파트 — 국민임대
  국민임대: "M4 21V5h10v16M14 10h6v11M7 8h1M10 8h1M7 12h1M10 12h1M7 16h1M10 16h1M17 13h1M17 17h1M2 21h20",
  // 열쇠 — 영구임대
  영구임대: "M14 7a4 4 0 10-3.5 6L4 19.5V21h3v-2h2v-2h2l1.5-1.5A4 4 0 0014 7zM15.5 6.5h.01",
  // 집 두 채 교환 — 매입·전세임대
  "매입·전세임대": "M3 10l6-5 6 5v9H9v-5H6v5H3zM15 13h6M18 10l3 3-3 3",
  // 건물 + 시계 — 장기전세·안심주택
  "장기전세·안심주택": "M4 21V6l8-3 8 3v15M9 21v-5h6v5M12 8v3l2 1M2 21h20",
  // 하트 집 — 신혼희망타운
  신혼희망타운: "M12 20s-7-4.4-7-9a4 4 0 017-2.6A4 4 0 0119 11c0 4.6-7 9-7 9z",
};

export default function CategoryIcon({
  name,
  className = "w-3.5 h-3.5",
}: {
  name: string;
  className?: string;
}) {
  const d = PATHS[name] ?? PATHS["행복주택"];
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}
