"""Supabase REST 클라이언트 — service_role 키로만 쓴다(공개 anon 키로는 쓰기 불가).

  * POST /rest/v1/rpc/home_upsert_program   — 수집 결과 멱등 적재(하루 신규 상한 포함)
  * POST /rest/v1/rpc/home_apply_refined    — 2차 가공 결과 반영(refined_at 갱신)
  * POST /rest/v1/rpc/home_close_expired    — 마감일 지난 글 내리기
  * POST /rest/v1/rpc/home_supersede_program — 정정공고가 있으면 원 공고 내리기(006)
  * GET  /rest/v1/home_refine_queue         — 가공 대기열
  * GET·PATCH /rest/v1/home_programs        — AI 2차 가공(ai_refine): 상태 읽기·조건부 쓰기

키는 환경변수(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)로만 받고, 오류 메시지에도 넣지 않는다.
"""

from __future__ import annotations

import datetime as dt
import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from . import config

USER_AGENT = "home-data/0.1 (+https://home.mmooaa.com)"


class SupabaseError(RuntimeError):
    pass


class Supabase:
    def __init__(self, url: str, service_key: str, *, timeout: float = 30):
        self.url = url.rstrip("/")
        self._key = service_key
        self.timeout = timeout

    @classmethod
    def from_env(cls) -> Supabase | None:
        url = config.get("SUPABASE_URL") or config.get("NEXT_PUBLIC_SUPABASE_URL")
        key = config.get("SUPABASE_SERVICE_ROLE_KEY")
        if not url or not key:
            return None
        return cls(url, key)

    # ── 저수준 ────────────────────────────────────────────
    def _request(self, method: str, path: str, payload: Any | None = None, *, prefer: str | None = None) -> Any:
        url = f"{self.url}/rest/v1/{path.lstrip('/')}"
        headers = {
            "apikey": self._key,
            "Authorization": f"Bearer {self._key}",
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
        }
        if prefer:
            headers["Prefer"] = prefer
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
        request = urllib.request.Request(url, data=body, headers=headers, method=method)
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                raw = response.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError as error:
            detail = ""
            try:
                detail = error.read().decode("utf-8", errors="replace")[:300]
            except Exception:  # noqa: BLE001
                pass
            raise SupabaseError(f"{method} {self._path(path)} 실패(HTTP {error.code}) {detail}".strip()) from error
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            raise SupabaseError(f"{method} {self._path(path)} 실패({type(error).__name__})") from error
        if not raw:
            return None
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return raw

    @staticmethod
    def _path(path: str) -> str:
        return urllib.parse.urlsplit(path).path

    # ── 쓰기 ──────────────────────────────────────────────
    def upsert_program(self, payload: dict[str, Any], max_new: int = 30) -> str:
        """멱등 적재 — 'inserted' | 'updated' | 'unchanged' | 'skipped'.

        max_new 는 오늘(KST) 새로 넣을 수 있는 최대 건수다. 0 이면 제한 없음.
        이미 있는 글의 갱신은 상한과 상관없이 반영되고, 상한을 넘은 새 글만 'skipped' 가 된다.
        """
        result = self._request(
            "POST", "rpc/home_upsert_program", {"payload": payload, "max_new": int(max_new)}
        )
        return result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)

    def apply_refined(self, payload: dict[str, Any]) -> str:
        """2차 가공 반영 — 'applied' | 'stale' | 'missing'."""
        result = self._request("POST", "rpc/home_apply_refined", {"payload": payload})
        return result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)

    def close_expired(self) -> int:
        """마감일이 지난 공개 글을 status='expired' 로 내린다 — 내린 건수를 돌려준다."""
        result = self._request("POST", "rpc/home_close_expired", {})
        try:
            return int(result) if result is not None else 0
        except (TypeError, ValueError):
            return 0

    def retire_programs(self, ids: list[str]) -> int:
        """지정한 글을 목록에서 내린다(소프트 삭제, status='expired') — 실제로 내려간 건수.

        규칙이 바뀌기 전에 이미 들어간 글을 정리할 때 쓴다(data/retired.json).
        'expired' 는 화면에서 내리는 값이라 목록·검색·사이트맵에서 빠지고 상세만 마감 안내로 남는다.
        되살리려면 status='published' 로 되돌리면 된다.
        """
        safe = [str(i) for i in ids if i and not any(ch in str(i) for ch in '()," ')]
        if not safe:
            return 0
        result = self._request(
            "PATCH",
            f"home_programs?id=in.({','.join(safe)})&status=in.(published,draft)",
            {
                "status": "expired",
                "updated_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"),
            },
            prefer="return=representation",
        )
        return len(result) if isinstance(result, list) else 0

    def upsert_review(self, payload: dict[str, Any]) -> str:
        """청약·입주 후기·팁 1건 적재(005) — 'inserted' | 'updated' | 'unchanged'.

        005_program_reviews.sql 을 실행하지 않은 DB 라면 RPC 가 없어 SupabaseError 가 난다.
        호출부(cli reviews-apply)가 그 오류를 '건너뜀'으로 세고 안내한다.
        """
        result = self._request("POST", "rpc/home_upsert_review", {"payload": payload})
        return result if isinstance(result, str) else json.dumps(result, ensure_ascii=False)

    def supersede_program(self, ids: list[str], by_slug: str, by_name: str) -> int:
        """정정공고로 대체된 글을 내린다 — status='expired' + extra.superseded_by(006).

        상세 페이지가 '정정공고로 대체되었습니다'와 함께 정정판으로 보내도록 slug·이름을 남긴다.
        내려간 건수를 돌려준다. 006 SQL 을 실행하지 않은 DB 라면 SupabaseError 가 난다.
        """
        if not ids:
            return 0
        result = self._request(
            "POST",
            "rpc/home_supersede_program",
            {"p_ids": [str(i) for i in ids], "p_by_slug": by_slug or "", "p_by_name": by_name or ""},
        )
        try:
            return int(result) if result is not None else 0
        except (TypeError, ValueError):
            return 0

    def log_run(self, row: dict[str, Any]) -> None:
        try:
            self._request("POST", "home_collect_runs", row, prefer="return=minimal")
        except SupabaseError:
            pass  # 실행 기록은 없어도 수집을 막지 않는다

    # ── 계산기 기준값 (home_calc_rules) ──────────────────────
    def calc_rule(self, slug: str) -> dict[str, Any] | None:
        """기준값 한 줄 — --merge 로 칸만 덮어쓸 때 지금 값을 먼저 읽는다. 없거나 표가 아직 없으면 None."""
        query = urllib.parse.urlencode({"select": "*", "slug": f"eq.{slug}", "limit": "1"})
        try:
            rows = self._request("GET", f"home_calc_rules?{query}")
        except SupabaseError:
            return None
        return rows[0] if isinstance(rows, list) and rows else None

    def upsert_calc_rule(
        self,
        slug: str,
        payload: dict[str, Any],
        *,
        effective_from: str | None = None,
        verified_at: str | None = None,
        note: str | None = None,
    ) -> None:
        """기준값을 넣거나 덮어쓴다(멱등 — slug 충돌 시 갱신). 004_calc_rules.sql 필요."""
        row: dict[str, Any] = {"slug": slug, "payload": payload}
        if effective_from:
            row["effective_from"] = str(effective_from)
        if verified_at:
            row["verified_at"] = str(verified_at)
        if note:
            row["note"] = note
        self._request(
            "POST",
            "home_calc_rules",
            row,
            prefer="resolution=merge-duplicates,return=minimal",
        )

    # ── 읽기 ──────────────────────────────────────────────
    def amendment_candidates(self, limit: int = 400) -> list[dict[str, Any]]:
        """정정공고 승계 판단에 필요한 칸만 — 공개 중(published·draft)인 글."""
        query = urllib.parse.urlencode(
            {
                "select": "id,slug,name,source,region,district,complex_name,status,posted_at,collected_at,source_id",
                "status": "in.(published,draft)",
                "order": "posted_at.desc.nullslast",
                "limit": str(max(1, limit)),
            }
        )
        rows = self._request("GET", f"home_programs?{query}")
        return rows if isinstance(rows, list) else []

    def pending(self, limit: int = 50) -> list[dict[str, Any]]:
        query = urllib.parse.urlencode({"select": "*", "limit": str(max(1, limit))})
        rows = self._request("GET", f"home_refine_queue?{query}")
        # AI 가 쓴 해설은 규칙 가공이 다시 만들지 않는다 — 원문이 바뀐 글은 AI 대기열(ai_refine.queue)이 맡는다
        return [row for row in rows if (row.get("guide") or {}).get("refined_by") != "ai"] if isinstance(rows, list) else []

    # ── AI 2차 가공(ai_refine) ────────────────────────────
    STATE_SELECT = (
        "id,slug,status,views,apply_end,deadline,content_hash,attachment_hash,attachment_meta,summary,"
        # 임대조건·금액은 요약에만 적혀 있을 때 구조화 칸을 채우는 데 쓴다(2026-12-12 sh:314746)
        "deposit_min,deposit_max,rent_min,rent_max,amount,target,"
        "refined_by:guide->>refined_by,ai_content_hash:guide->>content_hash,ai_attachment_hash:guide->>attachment_hash"
    )

    @staticmethod
    def _id_list(ids: list[str]) -> str:
        # id 는 "소스:공고번호" — 괄호는 인코딩하지 않는다
        return "id=in.(" + ",".join(urllib.parse.quote(value, safe="") for value in ids) + ")"

    def program_states(self, ids: list[str] | None = None, *, cap: int = 5000) -> list[dict[str, Any]]:
        """글의 상태만(큰 칸 없이) — 누가 가공했는지(refined_by)와 그때의 원문 지문, 전문 여부(attachment_meta).

        ids 를 주면 그 글들만, 안 주면 AI 가공 대기(pending)와 보이는 글(published·draft) 전부.
        """
        out: list[dict[str, Any]] = []
        if ids is not None:
            clean = [str(value) for value in ids if value]
            for start in range(0, len(clean), 100):
                query = f"select={self.STATE_SELECT}&{self._id_list(clean[start : start + 100])}"
                rows = self._request("GET", f"home_programs?{query}")
                out.extend(row for row in rows or [] if isinstance(row, dict))
            return out
        while len(out) < cap:
            page = min(1000, cap - len(out))
            query = (
                f"select={self.STATE_SELECT}&status=in.(pending,published,draft)&deleted_at=is.null"
                f"&order=id&limit={page}&offset={len(out)}"
            )
            rows = self._request("GET", f"home_programs?{query}")
            if not isinstance(rows, list):
                break
            out.extend(row for row in rows if isinstance(row, dict))
            if len(rows) < page:
                break
        return out

    def programs_by_ids(self, ids: list[str]) -> list[dict[str, Any]]:
        """글 전체 행 — AI 가 읽을 원문·초안을 실어 보내고, 반영 직전에 다시 확인하는 데 쓴다.

        원문 전문(글마다 최대 60만 자)이 같이 오므로 한 요청에 5건씩만 읽는다.
        """
        out: list[dict[str, Any]] = []
        clean = [str(value) for value in ids if value]
        for start in range(0, len(clean), 5):
            rows = self._request("GET", f"home_programs?select=*&{self._id_list(clean[start : start + 5])}")
            out.extend(row for row in rows or [] if isinstance(row, dict))
        return out

    def patch_program(self, program_id: str, fields: dict[str, Any], *, content_hash: str) -> bool:
        """원문 지문이 그대로일 때만 칸을 고친다(조건부 쓰기) — 그사이 원문이 바뀌었으면 아무것도 안 쓴다."""
        query = urllib.parse.urlencode({"id": f"eq.{program_id}", "content_hash": f"eq.{content_hash}"})
        result = self._request("PATCH", f"home_programs?{query}", fields, prefer="return=representation")
        return bool(isinstance(result, list) and result)

    def refine_rules(self) -> dict[str, Any]:
        """운영자가 `/admin/rules` 에서 고친 지금의 2차 가공 규칙(home_refine_rules) — AI 2차 가공의 지침.

        규칙이 없거나 표를 못 읽으면 빈 값.
        """
        query = urllib.parse.urlencode({"select": "version,body,created_at", "is_current": "is.true", "limit": "1"})
        try:
            rows = self._request("GET", f"home_refine_rules?{query}")
        except SupabaseError:
            return {}
        if isinstance(rows, list) and rows and isinstance(rows[0], dict):
            return rows[0]
        return {}
