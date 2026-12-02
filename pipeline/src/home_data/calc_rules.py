"""계산기 기준값 — web/data/calc-rules.json 을 Supabase home_calc_rules 에 반영한다.

왜 파이프라인에 두나
  * 기준값(전환 이율·도시근로자 월평균소득표·자산·자동차 한도)은 해마다, 그리고 공고마다 바뀐다.
    웹은 그 표를 DB 에서 읽으므로, DB 만 갱신하면 배포 없이 화면이 새 기준으로 계산한다.
  * 사람이 SQL 을 쓰지 않아도 되게, 피클(GitHub Actions)이든 클로드 데스크톱이든 같은 명령으로 갱신한다:
        python -m home_data rules --dry-run     # 무엇이 들어갈지만 본다
        python -m home_data rules               # DB 에 반영(멱등)
  * 원본은 저장소의 `web/data/calc-rules.json` 한 곳이다. 웹 기본값도 같은 파일을 읽으므로
    DB 가 비어 있어도 화면은 이 값으로 계산한다.

값을 고치는 법
  1) web/data/calc-rules.json 의 숫자를 고친다(공고문·고시 근거를 verifiedAt 옆에 남긴다).
  2) `python -m home_data rules` 로 DB 에 넣는다.
  3) 웹은 5분(ISR) 안에 새 값으로 계산한다.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

from .supabase import Supabase, SupabaseError

# 저장소 루트 기준 원본 파일 — pipeline/src/home_data/calc_rules.py → 루트는 parents[3]
DEFAULT_PATH = Path(__file__).resolve().parents[3] / "web" / "data" / "calc-rules.json"

# home_calc_rules 에 들어갈 수 있는 slug = 계산기 주소(/calculator/<slug>)
SLUGS: tuple[str, ...] = ("deposit", "eligibility")

# payload 에서 DB 로 보내지 않는 칸(설 명문) — "_comment" · "$comment"
SKIP_KEYS = ("_comment", "$comment")


class CalcRulesError(RuntimeError):
    """기준값 파일이 없거나 모양이 틀렸다."""


def load_rules(path: str | Path | None = None) -> dict[str, dict[str, Any]]:
    """기준값 파일을 읽어 slug 별 payload 로 돌려준다(검증 포함)."""
    target = Path(path) if path else DEFAULT_PATH
    try:
        raw = json.loads(target.read_text(encoding="utf-8"))
    except FileNotFoundError as error:
        raise CalcRulesError(f"기준값 파일이 없습니다: {target}") from error
    except json.JSONDecodeError as error:
        raise CalcRulesError(f"기준값 파일이 JSON 이 아닙니다({target}): {error}") from error
    return validate(raw, source=str(target))


def validate(raw: Any, *, source: str = "calc-rules.json") -> dict[str, dict[str, Any]]:
    """필수 칸과 타입을 확인한다 — 잘못된 값이 DB 로 들어가 화면 계산이 깨지는 일을 막는다."""
    if not isinstance(raw, dict):
        raise CalcRulesError(f"{source}: 최상위가 객체가 아닙니다")
    out: dict[str, dict[str, Any]] = {}
    for slug in SLUGS:
        body = raw.get(slug)
        if not isinstance(body, dict):
            raise CalcRulesError(f"{source}: '{slug}' 규칙이 없습니다")
        out[slug] = clean(body)

    deposit = out["deposit"]
    for key in ("defaultRateToMonthly", "defaultRateToDeposit"):
        value = deposit.get(key)
        if not isinstance(value, (int, float)) or isinstance(value, bool) or value < 0:
            raise CalcRulesError(f"{source}: deposit.{key} 는 0 이상의 숫자여야 합니다")
    for key in ("year",):
        if not isinstance(deposit.get(key), int):
            raise CalcRulesError(f"{source}: deposit.{key} 는 정수여야 합니다")

    eligibility = out["eligibility"]
    if not isinstance(eligibility.get("year"), int):
        raise CalcRulesError(f"{source}: eligibility.year 는 정수여야 합니다")
    table = eligibility.get("urbanWorkerIncome")
    if not isinstance(table, dict):
        raise CalcRulesError(f"{source}: eligibility.urbanWorkerIncome 는 객체여야 합니다")
    for n in range(1, 7):
        value = table.get(str(n), table.get(n))
        if not isinstance(value, (int, float)) or isinstance(value, bool) or value <= 0:
            raise CalcRulesError(f"{source}: eligibility.urbanWorkerIncome['{n}'] 가 없거나 숫자가 아닙니다")
    extra = eligibility.get("extraPersonIncome")
    if not isinstance(extra, (int, float)) or isinstance(extra, bool) or extra < 0:
        raise CalcRulesError(f"{source}: eligibility.extraPersonIncome 는 0 이상의 숫자여야 합니다")
    rules = eligibility.get("rules")
    if not isinstance(rules, list) or not rules:
        raise CalcRulesError(f"{source}: eligibility.rules 가 비었습니다")
    for rule in rules:
        if not isinstance(rule, dict) or not rule.get("id"):
            raise CalcRulesError(f"{source}: eligibility.rules 의 항목에는 id 가 있어야 합니다")
        if not isinstance(rule.get("label"), str) or not rule["label"]:
            raise CalcRulesError(f"{source}: eligibility.rules[{rule.get('id')}].label 이 없습니다")
        for key in ("assetLimit", "vehicleLimit"):
            value = rule.get(key)
            if not isinstance(value, (int, float)) or isinstance(value, bool) or value < 0:
                raise CalcRulesError(f"{source}: eligibility.rules[{rule['id']}].{key} 는 0 이상의 숫자여야 합니다")
    return out


def clean(body: dict[str, Any]) -> dict[str, Any]:
    """설 명문 키(_comment·$comment)를 걷어낸 payload — DB 에는 계산에 쓰는 칸만 넣는다."""
    return {key: value for key, value in body.items() if key not in SKIP_KEYS}


def merge_payload(base: Any, patch: Any) -> Any:
    """DB 에 있는 payload 위에 새 값을 칸 단위로 덮어쓴다(--merge).

    * 객체는 키 단위로 합친다.
    * 배열은 항목에 `id` 가 있으면 id 로 짝을 찾아 그 항목만 합친다(순서가 달라도 된다).
    * 그 밖의 값은 새 값으로 바꾼다.
    """
    if isinstance(base, dict) and isinstance(patch, dict):
        out = copy.deepcopy(base)
        for key, value in patch.items():
            out[key] = merge_payload(out[key], value) if key in out else copy.deepcopy(value)
        return out
    if isinstance(base, list) and isinstance(patch, list):
        base_ids = [item.get("id") if isinstance(item, dict) else None for item in base]
        if base_ids and all(base_ids):
            out = copy.deepcopy(base)
            by_id = {item.get("id"): item for item in out if isinstance(item, dict)}
            for item in patch:
                if isinstance(item, dict) and item.get("id") in by_id:
                    by_id[item["id"]].update(
                        {key: value for key, value in item.items() if key != "id"}
                    )
            return out
        return copy.deepcopy(patch)
    return copy.deepcopy(patch)


def sync_rules(
    db: Supabase | None,
    rules: dict[str, dict[str, Any]],
    *,
    merge: bool = False,
    dry_run: bool = False,
) -> list[dict[str, Any]]:
    """slug 별 payload 를 home_calc_rules 에 upsert 한다. 돌려주는 값: 무엇을 했는지 목록."""
    done: list[dict[str, Any]] = []
    for slug, payload in rules.items():
        body = clean(payload)
        existed = False
        if merge and db is not None:
            row = db.calc_rule(slug)
            if row and isinstance(row.get("payload"), dict):
                body = merge_payload(row["payload"], body)
                existed = True
        entry = {
            "slug": slug,
            "year": body.get("year"),
            "keys": sorted(body.keys()),
            "merged": existed,
            "wrote": False,
        }
        if not dry_run:
            if db is None:
                raise SupabaseError("SUPABASE_URL·SUPABASE_SERVICE_ROLE_KEY 가 필요합니다(DB 에 넣으려면)")
            db.upsert_calc_rule(
                slug,
                body,
                effective_from=body.get("effectiveFrom"),
                verified_at=body.get("verifiedAt"),
                note=str(body.get("asOf") or "") or None,
            )
            entry["wrote"] = True
        done.append(entry)
    return done
