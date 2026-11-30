"""소스가 아직 살아 있는지 실제로 확인한다 — 목록 → 상세 → 첨부 → 텍스트 추출.

    PYTHONPATH=src python tools/verify_sources.py                 # 세 소스, 각 1건
    PYTHONPATH=src python tools/verify_sources.py --source gh --limit 2

하나라도 실패하면 exit 1 — 사이트 구조가 바뀐 것을 빨리 알아채기 위한 도구다.
"""

from __future__ import annotations

import argparse
import sys

from home_data import normalize
from home_data.sources import SOURCES, adapter
from home_data.sources.base import extract_attachments, fill_amount


def verify(code: str, *, limit: int, timeout: float) -> bool:
    print(f"\n=== {code} ===", flush=True)
    source = adapter(code, timeout=timeout)
    try:
        entries = source.list()
    except Exception as error:  # noqa: BLE001
        print(f"  목록 실패: {type(error).__name__}: {error}")
        return False
    print(f"  목록 {len(entries)}건")
    if not entries:
        print("  목록이 비었습니다 — 구조 변경 의심")
        return False

    ok = True
    for entry in entries[:limit]:
        print(f"  · {entry.source_id} {entry.title[:50]} ({entry.posted_at})")
        try:
            detail = source.detail(entry)
        except Exception as error:  # noqa: BLE001
            print(f"    상세 실패: {type(error).__name__}: {error}")
            ok = False
            continue
        program = source.to_program(entry, detail)
        print(f"    유형 {program.category} · 지역 {program.region} {program.district} · 일정 {program.apply_start}~{program.apply_end}")
        print(f"    첨부 {len(detail.attachments)}건: " + ", ".join(a.name[:36] for a in detail.attachments[:3]))
        text, meta = extract_attachments(detail.attachments, timeout=timeout)
        deposit, rent = normalize.rent_money(text) if text else ((None, None), (None, None))
        amount = fill_amount(deposit, rent) if text else program.amount
        print(f"    금액 {amount or '(공고문에서 못 찾음)'}")
        chars = len(text)
        print(f"    본문 {chars:,}자 " + " ".join(f"[{m.get('ok')} {m.get('method') or m.get('error', '')}]" for m in meta[:2]))
        if chars < 200:
            print("    본문이 너무 짧습니다 — 첨부 형식 변경 의심")
            ok = False
    return ok


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="공공임대 소스 검증")
    parser.add_argument("--source", default="all", help="lh,sh,gh 또는 all")
    parser.add_argument("--limit", type=int, default=1, help="소스마다 확인할 공고 수")
    parser.add_argument("--timeout", type=float, default=40)
    args = parser.parse_args(argv)

    codes = list(SOURCES) if args.source == "all" else [c.strip() for c in args.source.split(",") if c.strip()]
    results = {code: verify(code, limit=args.limit, timeout=args.timeout) for code in codes}
    print("\n=== 결과 ===")
    for code, ok in results.items():
        print(f"  {code:6} {'성공' if ok else '실패'}")
    return 0 if all(results.values()) else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
