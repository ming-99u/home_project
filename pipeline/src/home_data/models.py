"""수집 결과 하나의 표준 모양 — 공사가 달라도 같은 필드로 맞춘다.

web(lib/db.ts → programs 테이블)이 읽는 컬럼과 이름을 맞춘다. 필드를 바꾸면 양쪽을 함께 고친다.

공공임대 공고만의 필드:

* ``agency``      — 공사 코드 (LH / SH / GH)
* ``complex_name``— 단지명 (예: 서울가좌 행복주택)
* ``deposit_min`` / ``deposit_max`` — 임대보증금 범위(원)
* ``rent_min`` / ``rent_max``       — 월임대료 범위(원)
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import asdict, dataclass, field
from typing import Any

# 첨부 본문에서 뽑은 텍스트의 저장 길이 한도 — 스냅샷·DB 가 커지지 않게
#
# 2026-12-04 12,000자 → 40,000자 (2026-12-05)
#   실제 공고문은 5만~12만자이고, 정작 임차인이 먼저 보는 '임대보증금·월임대료' 표는 문서 뒤쪽
#   (주택형별 공급내역·임대조건)에 있다. 12,000자에서 잘라 저장하니 보증금·월세가 빈 공고가 7/34(20%)였다.
#   40,000자면 표가 들어오는 대부분의 공고를 덮고, 한 회차 스냅샷도 30건 안팎이라 크기가 문제되지 않는다.
MAX_ATTACHMENT_CHARS = 40_000


@dataclass
class NormalizedProgram:
    """공고 하나. `source` + `source_id` 가 기본키다(사이트 코드 + 공고 번호)."""

    source: str
    source_id: str
    name: str
    url: str = ""
    category: str = ""
    subcategory: str = ""
    region: str = "전국"
    district: str = ""
    provider: str = ""
    agency: str = ""
    complex_name: str = ""
    contact: str = ""
    target: str = ""
    amount: str = ""
    summary: str = ""
    apply_method: str = ""
    apply_start: str | None = None
    apply_end: str | None = None
    deadline: str | None = None
    status: str = "published"
    views: int = 0
    posted_at: str | None = None
    author: str = ""
    hashtags: list[str] = field(default_factory=list)
    attachments: list[dict[str, str]] = field(default_factory=list)
    # 첨부에서 뽑은 본문 텍스트와 추출 정보(형식·방법·글자수·주의)
    attachment_text: str = ""
    attachment_meta: list[dict[str, Any]] = field(default_factory=list)
    deposit_min: int | None = None
    deposit_max: int | None = None
    rent_min: int | None = None
    rent_max: int | None = None
    updated_at: str | None = None
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def id(self) -> str:
        return f"{self.source}:{self.source_id}"

    def to_dict(self) -> dict[str, Any]:
        data = asdict(self)
        data["id"] = self.id
        data["content_hash"] = self.content_hash()
        data["attachment_hash"] = self.attachment_hash()
        if len(data.get("attachment_text") or "") > MAX_ATTACHMENT_CHARS:
            data["attachment_text"] = data["attachment_text"][:MAX_ATTACHMENT_CHARS].rstrip() + "…"
        return data

    def attachment_hash(self) -> str:
        """첨부 본문 해시 — 첨부가 바뀌면 2차 가공을 다시 돌리라는 신호."""
        text = (self.attachment_text or "").strip()
        return hashlib.sha256(text.encode("utf-8")).hexdigest()[:32] if text else ""

    def content_hash(self) -> str:
        """같은 공고를 다시 받아도 같은 값 — 멱등 적재의 기준(제목·기간·요약·주소)."""
        payload = json.dumps(
            [self.name, self.apply_start, self.apply_end, self.deadline, self.summary, self.url],
            ensure_ascii=False,
            sort_keys=True,
        )
        return hashlib.sha256(payload.encode("utf-8")).hexdigest()[:32]
