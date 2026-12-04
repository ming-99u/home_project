/**
 * 왼쪽 고정 사이드바 광고의 자리 계산.
 *
 * 2026-12-04 이전에는 경로별 본문 폭을 코드에 박아 두고(CONTENT_WIDTH) 여백을 셌다.
 * /guide·/compare 허브가 실제로는 max-w-5xl(1024px)인데 768px 로 적혀 있어 여백을 실제보다
 * 100px 넘게 넓게 봤고, 300px 레일이 본문 왼쪽을 덮었다.
 * 이제 화면 폭을 추측하지 않고 실제 DOM 에서 본문 칸의 왼쪽 끝을 재서 자리를 잡는다 —
 * 창이 넓으면 300, 좁은 노트북이면 160, 자리가 없으면 아예 그리지 않는다.
 */

/** 본문과 레일 사이 최소 간격 */
export const GAP = 20;

/** 레일 폭 후보 — 넓은 것부터. 여백이 되는 첫 폭을 쓴다 (300 = 300×250·300×600 이 들어가는 폭, 160 = 좁은 노트북용) */
export const RAIL_WIDTHS = [300, 160] as const;

/** 이만큼 스크롤한 뒤에야 레일을 보여 준다 — 모든 페이지 공통. 첫 화면은 콘텐츠로 시작한다 */
export const REVEAL_SCROLL_Y = 240;

/** 본문을 한 번에 재는 요소 수 상한 — 긴 글도 본문 칸은 위쪽에 있어 이만큼이면 충분하다 */
export const MEASURE_LIMIT = 300;

export interface RailPlacement {
  width: number;
  left: number;
}

/**
 * 본문 왼쪽 끝(actualLeft)이 주어졌을 때 레일을 놓을 자리.
 * 본문과 최소 GAP 만큼 떨어뜨리고, 어떤 폭도 들어가지 않으면 null — 그리지 않는다.
 */
export function fitRail(actualLeft: number, gap: number = GAP): RailPlacement | null {
  for (const width of RAIL_WIDTHS) {
    if (actualLeft >= width + gap * 2) {
      return { width, left: Math.max(gap, actualLeft - width - gap) };
    }
  }
  return null;
}

/**
 * 잰 사각형들에서 "본문 칸의 왼쪽 끝"을 고른다.
 * 화면 폭을 꽉 채운 띠(전체 폭 배경·섹션)는 배경일 뿐 안쪽에 본문 칸이 따로 있으므로 빼고,
 * 화면 밖으로 나갔거나(가로 스크롤 표) 폭이 0 인 요소도 뺀다.
 */
export function leftmostContentLeft(
  rects: Iterable<{ left: number; width: number }>,
  viewportWidth: number,
): number | null {
  let left: number | null = null;
  for (const r of rects) {
    if (!(r.width > 0)) continue; // 안 보이는 요소
    if (r.width >= viewportWidth - 1) continue; // 화면을 꽉 채운 띠
    if (r.left < 0) continue; // 화면 밖으로 나간 요소
    if (left === null || r.left < left) left = r.left;
  }
  return left;
}
