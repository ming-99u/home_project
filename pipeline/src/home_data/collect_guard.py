"""하루 한 번만 수집한다 — 오늘(KST) 이미 정상 수집한 소스는 건너뛴다 (2026-12-06).

왜 필요한가
  복지모아(gov_project)는 Supabase `sync_state.last_success` 로 '오늘 이미 수집했는지'를 본다(PR #135).
  이 사이트는 **수집 단계에 DB 키가 없다** — 워크플로가 수집 스텝에 Supabase 키를 넘기지 않고,
  워크플로 파일은 앱 권한(Workflows) 문제로 여기서 고치지 않는다. 그래서 수집 이력은
  `data/collect-state.json` 한 파일로 남긴다(`--state` 로 자리를 바꿀 수 있다).

한 가지 알아 둘 것 — 공공임대모아의 워크플로에는 아직 `actions/cache` 가 없다.
  그래서 이 상태 파일은 **같은 작업 폴더에서 다시 도는 실행**(데스크톱·로컬, 같은 러너 안의 재실행)에서만
  이어진다. GitHub Actions 실행 사이에도 이어지게 하려면 워크플로에 이 폴더를 보존하는 스텝 한 줄이
  필요하다(워크플로는 사용자가 고친다 — 아래 '보존' 참고). 상태가 없으면 그냥 수집한다(막는 쪽으로 실패하지 않는다).

보존(워크플로에 넣을 스텝 — 사용자 몫):
    - uses: actions/cache@v4
      with:
        path: pipeline/data/collect-state.json
        key: home-collect-state-${{ github.run_id }}
        restore-keys: |
          home-collect-state-

지키는 것
  1) 저장 시각은 UTC 로 적으므로 **KST 날짜**로 비교한다 (06:30 KST = 21:30 UTC 전날)
  2) 실패만 한 소스(`last_error`)는 막지 않는다 — 다시 받아야 한다
  3) `--force` 로 부르면 상태와 상관없이 수집한다
  4) 상태 파일이 없거나 깨졌으면 그냥 수집한다
"""

from __future__ import annotations

import datetime as dt
import json
from pathlib import Path
from typing import Any

# pipeline 이 이 모듈을 import 한다(pipeline.collect 가 가드를 쓴다) — 여기서 pipeline 을 다시 import 하면
# 순환 import 가 되므로, 날짜 기준(KST)은 pipeline 과 같은 값으로 이 파일에 둔다.
KST = dt.timezone(dt.timedelta(hours=9))

STATE_FILE = "collect-state.json"
VERSION = 1


def today_kst() -> dt.date:
    """오늘(KST) — Actions 러너(UTC)에서도 사이트가 보는 날과 같게."""
    return dt.datetime.now(KST).date()


def state_path(base_dir: str | Path | None = None, explicit: str | Path | None = None) -> Path:
    """상태 파일 자리 — 기본은 `data/collect-state.json`(스냅샷 옆)."""
    if explicit:
        return Path(explicit)
    return Path(base_dir or "data") / STATE_FILE


def load(path: str | Path) -> dict[str, Any]:
    """상태를 읽는다 — 없거나 깨졌으면 빈 상태(= 막지 않고 수집)."""
    try:
        payload = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"version": VERSION, "sources": {}}
    sources = payload.get("sources") if isinstance(payload, dict) else None
    if not isinstance(sources, dict):
        return {"version": VERSION, "sources": {}}
    return {"version": VERSION, "sources": {str(name): entry for name, entry in sources.items() if isinstance(entry, dict)}}


def save(path: str | Path, state: dict[str, Any]) -> bool:
    """상태를 남긴다 — 실패해도 수집은 이미 끝났으니 예외를 올리지 않는다(다음 실행이 그냥 다시 받는다)."""
    try:
        target = Path(path)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except OSError:
        return False
    return True


def kst_date(value: Any) -> dt.date | None:
    """저장된 시각(UTC ISO 등)을 **KST 날짜**로. 날짜만 적힌 값·빈 값도 받는다."""
    if not value:
        return None
    text = str(value).strip()
    try:
        moment = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        try:
            return dt.date.fromisoformat(text[:10])
        except ValueError:
            return None
    if moment.tzinfo is None:  # 시간대가 없는 값은 UTC 로 적힌 것으로 본다
        moment = moment.replace(tzinfo=dt.UTC)
    return moment.astimezone(KST).date()


def already_collected_today(state: dict[str, Any], source: str, today: dt.date | None = None) -> bool:
    """이 소스를 오늘(KST) 이미 정상 수집했나 — `last_success` 로 본다.

    실패만 하고 끝난 소스는 `last_success` 가 올라가지 않으므로 이 가드에 걸리지 않고 다시 수집된다.
    """
    entry = (state.get("sources") or {}).get(source) or {}
    return kst_date(entry.get("last_success")) == (today or today_kst())


def mark(
    state: dict[str, Any],
    source: str,
    *,
    ok: bool,
    at: dt.datetime | None = None,
    error: str | None = None,
    count: int | None = None,
) -> dict[str, Any]:
    """한 소스의 수집 결과를 상태에 적는다 — 저장 시각은 UTC(동기화 기록과 같은 모양)."""
    moment = at or dt.datetime.now(dt.UTC)
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=dt.UTC)
    moment = moment.astimezone(dt.UTC)
    entry = dict((state.get("sources") or {}).get(source) or {})
    if ok:
        entry["last_success"] = moment.isoformat(timespec="seconds")
        entry["last_error"] = None
        if count is not None:
            entry["last_count"] = int(count)
    else:
        entry["last_error"] = str(error or "실패")[:300]
        entry["last_attempt"] = moment.isoformat(timespec="seconds")
    state.setdefault("sources", {})[source] = entry
    return state
