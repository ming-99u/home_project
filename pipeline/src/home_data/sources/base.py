"""수집 어댑터가 공통으로 쓰는 값·도우미.

각 공사 사이트는 목록·상세·첨부의 모양이 달라도, 파이프라인에는 같은 모양으로 넘긴다:

    ListEntry  목록 한 줄 (번호·제목·게시일·마감일·지역·유형·상태·상세 주소)
    Attachment 첨부 (이름·내려받을 주소)
    Detail     상세 한 건 (본문 텍스트·첨부·공급정보·일정·문의처)

첨부 본문에서 텍스트를 뽑는 일은 `home_data.attachments`(HWP/HWPX/HWPML/PDF)가 맡는다 —
gov_project·biz_project·edu_project 와 같은 파일이다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

from .. import attachments, normalize
from ..models import MAX_ATTACHMENT_CHARS

# 자리표시 파일명 — 실제 서식이 아니라 안내 문구만 있는 첨부
PLACEHOLDER_NAMES = {
    "첨부파일", "첨부파일없음", "첨부없음", "해당없음", "없음", "서식", "붙임", "별첨", "파일없음",
}
ALLOWED_EXT = (".hwp", ".hwpx", ".hml", ".hwpx", ".pdf", ".docx", ".xlsx", ".pptx", ".zip", ".alz", ".txt")
SKIP_EXT = (".jpg", ".jpeg", ".png", ".gif", ".bmp", ".tif", ".tiff", ".svg", ".mp4", ".mp3")


@dataclass
class ListEntry:
    source_id: str
    title: str
    url: str = ""
    posted_at: str | None = None
    deadline: str | None = None
    region_raw: str = ""
    category_raw: str = ""
    status_raw: str = ""
    views: int = 0
    extra: dict[str, Any] = field(default_factory=dict)


@dataclass
class Attachment:
    name: str
    url: str


@dataclass
class Detail:
    title: str = ""
    posted_at: str | None = None
    body_text: str = ""
    attachments: list[Attachment] = field(default_factory=list)
    supply: dict[str, str] = field(default_factory=dict)      # 소재지·전용면적·세대수·난방·입주예정월
    schedule: dict[str, str] = field(default_factory=dict)    # 접수·서류제출·당첨자발표·계약
    contact: str = ""
    extra: dict[str, Any] = field(default_factory=dict)
    # 참부 내려받기에 붙일 Referer — 공사 사이트가 상세 페이지를 거치지 않은 요청을 막는 곳이 있다
    referer: str = ""


def is_attachment_name(name: str) -> bool:
    lower = (name or "").strip().lower()
    if not lower:
        return False
    if lower in PLACEHOLDER_NAMES:
        return False
    if any(lower.endswith(ext) for ext in SKIP_EXT):
        return False
    if re.fullmatch(r"[.\-_()\[\]\s]*", lower):
        return False
    return True


def is_supported_attachment(name: str) -> bool:
    lower = (name or "").lower()
    return any(lower.endswith(ext) for ext in ALLOWED_EXT)


# 전문으로 읽는 첨부 수 상한 — 운영 DB 의 공고는 첨부가 최대 12개였다(2026-12-08)
MAX_FILES = 12
# 규칙 초안(refine.py)이 읽는 분량 — 전문 저장 전과 똑같이 앞 3개 파일 · 파일당 60,000자.
# 초안의 숫자 칸(보증금·월세·주택형 표)은 그대로 공개되므로, 읽는 분량이 달라지면 화면 값이 달라진다.
RULE_FILES = 3
RULE_FILE_CHARS = 60_000

# 단지명을 제목에서 뽑을 때 떼는 앞머리 — `2026년 3차 ` · `제52차 ` 같은 연도·회차.
#   예전 SH 정규식은 이 접두를 반쪽만 먹고 백트래킹해 "차 행복주택"을 캡처했다 (2026-12-24 sh:315316).
_COMPLEX_ROUND_PREFIX = re.compile(r"^(?:\d{4}\s*[-년]\s*)?(?:제?\s*\d+\s*차\s*)?")
# 회차 접두를 떼고 남은 이름이 이런 임대 유형 이름뿐이면 단지명이 아니다 — 단지명 없음(빈 값).
BARE_RENTAL_TYPES = frozenset(
    {"안심주택", "행복주택", "국민임대", "영구임대", "매입임대", "전세임대", "장기전세", "청년안심주택"}
)


def clean_complex_name(raw: str) -> str:
    """제목에서 캡처한 앞부분에서 연도·회차 접두를 떼고, 유형 이름만 남으면 빈 값으로 돌려준다."""
    name = _COMPLEX_ROUND_PREFIX.sub("", normalize.clean(raw or "")).strip()
    return "" if not name or name.replace(" ", "") in BARE_RENTAL_TYPES else name


def pick_text_attachments(items: list[Attachment], *, limit: int | None = None) -> list[Attachment]:
    """본문을 뽑을 첨부 고르기 — 공고문(HWP/PDF)을 먼저, 안내문·서식은 뒤로."""
    usable = [a for a in items if is_attachment_name(a.name) and is_supported_attachment(a.name)]
    usable.sort(key=lambda a: 0 if ("공고" in a.name or "모집" in a.name) else 1)
    return usable[:limit]


def _document_key(name: str) -> str:
    """확장자를 뗀 파일 이름 — 같은 문서를 hwp·pdf 로 같이 올린 첨부를 알아보는 열쇠."""
    return re.sub(r"\s+", "", (name or "").rsplit(".", 1)[0]).lower()


# 글꼴이 깨진 HWP — 사용자 정의 영역(PUA)·치환 문자만 남는다
_BROKEN_CHARS = re.compile("[\ue000-\uf8ff\ufffd]")
# 배포용 HWP 를 잘못 읽으면 공고 제목 한 줄(160자 안팎)만 나온다 — PDF 로 다시 볼 기준
POOR_TEXT_CHARS = 400


def text_is_poor(text: str) -> bool:
    """글꼴이 깨졌거나 너무 적게 뽑힌 본문인지 — 같은 문서의 PDF 로 보완할지 정한다.

    왜 (2026-12-12 점검 gh-864)
      GH 공고는 같은 이름의 hwp·pdf 를 같이 올리고, 파이프라인은 먼저 읽힌 hwp 가 **한 글자라도**
      나오면 pdf 를 건너뛰었다. '배포용 HWP'는 글꼴이 없으면 일부(160자)만 뽑혀도 ok 로 통과해,
      보증금·월세 칸이 빈 채 공개됐다. 같은 문서의 PDF 를 읽을 수 있으면 그쪽이 원본이다.
    """
    body = (text or "").strip()
    if not body:
        return True
    if len(_BROKEN_CHARS.findall(body)) / len(body) > 0.02:
        return True
    # 공고문이라면 이보다는 많다 — 제목·안내 한 줄만 뽑힌 배포용 HWP
    return len(re.findall(r"[가-힣0-9]", body)) < 120


def _text_score(text: str) -> int:
    """읽을 만한 글자 수 — 한글·영숫자를 세고 깨진 글자는 감점한다."""
    body = text or ""
    readable = len(re.findall(r"[가-힣0-9A-Za-z]", body))
    return readable - 20 * len(_BROKEN_CHARS.findall(body))


def _clearly_better(candidate: str, current: str) -> bool:
    """다른 형식이 **확실히** 더 잘 읽혔는지 — 비슷하면 먼저 읽힌 파일을 그대로 둔다.

    조금 나은 정도로 갈아타면 매일 수집이 형식을 오가며 본문·해시가 흔들린다(upsert 가 'changed' 로 본다).
    """
    score, base = _text_score(candidate), _text_score(current)
    return score >= max(base + 200, base * 2)


def _sibling_document(item: Attachment, ordered: list[Attachment]) -> Attachment | None:
    """이름이 같고 확장자만 다른 첨부 — 보완용 **PDF 를 먼저** 본다."""
    key = _document_key(item.name)
    siblings = [
        other
        for other in ordered
        if other.name != item.name and _document_key(other.name) == key and is_supported_attachment(other.name)
    ]
    if not siblings:
        return None
    siblings.sort(key=lambda other: 0 if other.name.lower().endswith(".pdf") else 1)
    return siblings[0]


def read_attachments(
    items: list[Attachment], *, timeout: float = 40, referer: str | None = None
) -> tuple[str, list[dict[str, Any]], str]:
    """첨부를 내려받아 본문을 자르지 않고 뽑는다 → (전문, meta, 규칙 초안이 읽을 글자).

    · 읽을 수 있는 첨부는 전부(MAX_FILES 까지) 읽는다. 이름이 같고 확장자만 다른 파일은 먼저 읽힌 하나만 전문에 싣는다.
    · meta 의 각 항목에 full=true — 옛 한도(파일 3개·4만 자)가 아니라 이 방식으로 읽었다는 표시.
      못 읽은 파일도 ok=false·warning 과 함께 남긴다. 상한(파일당·합계)에 걸리면 truncated=true.
    · 규칙 초안이 읽을 글자는 전문 저장 전의 결과와 같다(RULE_FILES·RULE_FILE_CHARS) — 그때 읽던 파일은 지금도 다 읽는다.
    """
    texts: list[str] = []
    rule_texts: list[str] = []
    meta: list[dict[str, Any]] = []
    stored: set[str] = set()
    total = 0
    ordered = pick_text_attachments(items)
    # 같은 문서의 다른 형식으로 미리 읽어 둔 결과 — 다음 차례에 또 내려받지 않고 그대로 쓴다
    prefetched: dict[str, tuple[attachments.Downloaded, attachments.Extraction]] = {}
    # 글꼴이 깨진 hwp 대신 쓴 pdf — 다음 차례에서 건너뛴다
    tried: set[str] = set()
    # 한 번 비교한 문서 — 반대 방향으로 또 내려받지 않는다
    compared: set[str] = set()
    for index, item in enumerate(ordered):
        if item.name in tried:
            continue
        key = _document_key(item.name)
        store = key not in stored and len(meta) < MAX_FILES
        if store and total >= MAX_ATTACHMENT_CHARS:
            meta[-1]["truncated"] = True  # 합계 상한 — 뒤 파일은 싣지 못했다
            store = False
        if not store and index >= RULE_FILES:
            continue
        record: dict[str, Any] = {"name": item.name, "url": item.url, "full": True}
        try:
            if item.name in prefetched:
                downloaded, extraction = prefetched.pop(item.name)
            else:
                downloaded = attachments.fetch_attachment(item.url, timeout=timeout, referer=referer)
                extraction = attachments.extract_text(downloaded.name or item.name, downloaded.data)
            record.update(extraction.to_meta())
            record["method"] = extraction.method
            if extraction.warnings:
                record["warnings"] = extraction.warnings[:3]
            if extraction.truncated:
                record["truncated"] = True
            # 글꼴이 깨진 배포용 HWP — 같은 문서의 PDF 가 있으면 그쪽으로 읽는다(2026-12-12)
            if extraction.ok and text_is_poor(extraction.text) and key not in compared:
                compared.add(key)
                sibling = _sibling_document(item, ordered)
                if sibling is not None and sibling.name not in tried:
                    try:
                        if sibling.name in prefetched:
                            other, other_extraction = prefetched[sibling.name]
                        else:
                            other = attachments.fetch_attachment(sibling.url, timeout=timeout, referer=referer)
                            other_extraction = attachments.extract_text(other.name or sibling.name, other.data)
                            prefetched[sibling.name] = (other, other_extraction)
                    except attachments.AttachmentError as error:
                        record.setdefault("warnings", []).append(
                            f"같은 문서의 다른 형식({sibling.name})을 받지 못했습니다: {str(error)[:80]}"
                        )
                        other_extraction = None
                    if (
                        other_extraction is not None
                        and other_extraction.ok
                        and _clearly_better(other_extraction.text, extraction.text)
                    ):
                        record["replaced_by"] = sibling.name
                        record.setdefault("warnings", []).append(
                            f"{item.name} 글자가 부실해 같은 문서의 {sibling.name} 로 읽었습니다."
                        )
                        downloaded, extraction = other, other_extraction
                        prefetched.pop(sibling.name, None)
                        tried.add(sibling.name)
                        record.update(extraction.to_meta())
                        record["method"] = extraction.method
                        if extraction.truncated:
                            record["truncated"] = True
            if extraction.ok:
                title = downloaded.name or item.name
                text = extraction.text
                if index < RULE_FILES:
                    cut = text if len(text) <= RULE_FILE_CHARS else text[:RULE_FILE_CHARS].rstrip() + "…"
                    rule_texts.append(f"[{title}]\n{cut}")
                if store:
                    if total + len(text) > MAX_ATTACHMENT_CHARS:
                        text = text[: MAX_ATTACHMENT_CHARS - total]
                        record.update(chars=len(text), truncated=True)
                    texts.append(f"[{title}]\n{text}")
                    total += len(text)
                    stored.add(key)
            else:
                record["warning"] = (extraction.warnings or ["본문을 읽지 못했습니다."])[0]
        except attachments.AttachmentError as error:
            record.update({"ok": False, "error": str(error)[:200], "warning": str(error)[:200]})
        if store:
            meta.append(record)
    return "\n\n".join(texts), meta, "\n\n".join(rule_texts)


def extract_attachments(
    items: list[Attachment], *, timeout: float = 40, referer: str | None = None
) -> tuple[str, list[dict[str, Any]]]:
    """첨부를 내려받아 본문 전문을 뽑는다. 실패한 첨부는 meta 에 이유를 남기고 계속 간다."""
    text, meta, _ = read_attachments(items, timeout=timeout, referer=referer)
    return text, meta


def krw_text(value: int | None) -> str:
    """39000000 → '3,900만원' (카드·요약에 쓰는 짧은 표기).

    만원 단위로 **버리지 않는다** — 나머지가 있으면 `11만 9,000원` · `37만 2,300원` 처럼
    만 아래는 원 단위까지 남긴다 (2026-12-24 sh:315316 '월 11만원~90만원' 절사).
    만원 미만은 `9,680원`, 나머지가 없으면 기존처럼 `3,900만원`.
    """
    if not value:
        return ""
    if value >= 100_000_000:
        eok, rest = divmod(value, 100_000_000)
        man, won = divmod(rest, 10_000)
        if man and won:
            return f"{eok}억 {man:,}만 {won:,}원"
        if man:
            return f"{eok}억 {man:,}만원"
        if won:
            return f"{eok}억 {won:,}원"
        return f"{eok}억원"
    man, won = divmod(value, 10_000)
    if man and won:
        return f"{man:,}만 {won:,}원"
    if man:
        return f"{man:,}만원"
    return f"{value:,}원"


def fill_amount(deposit: tuple[int | None, int | None], rent: tuple[int | None, int | None]) -> str:
    """'보증금 3,900만원 · 월 15만원' — 값이 없으면 빈 문자열(화면에서 숨긴다)."""
    # 매입·전세임대 공고문의 상호전환 **예시**(보증금 300만원 · 월 1만원)는 임대조건 표기가 아니다.
    #   이 금액이 `amount` 로 굳으면 카드·요약 한 줄·본문 첫 줄로 그대로 나간다 (2026-12-15 lh:…1086).
    if normalize.is_transition_example_rent(deposit, rent):
        return ""
    parts: list[str] = []
    d_lo, d_hi = deposit
    if d_lo and d_hi:
        parts.append("보증금 " + (krw_text(d_lo) if d_lo == d_hi else f"{krw_text(d_lo)}~{krw_text(d_hi)}"))
    r_lo, r_hi = rent
    if r_lo and r_hi:
        # krw_text 가 이미 '원'을 붙인다 (37만원) — 여기서 또 붙이지 않는다
        parts.append("월 " + (krw_text(r_lo) if r_lo == r_hi else f"{krw_text(r_lo)}~{krw_text(r_hi)}"))
    return " · ".join(parts)


def clean_lines(text: str) -> list[str]:
    return [line.strip() for line in (text or "").splitlines() if line.strip()]


def between(text: str, start: str, end: str) -> str:
    """start 다음부터 end 앞까지 — 없으면 빈 문자열."""
    i = text.find(start)
    if i < 0:
        return ""
    i += len(start)
    j = text.find(end, i)
    return text[i:] if j < 0 else text[i:j]


# 제목에 있으면 모집 공고가 아니라 결과·안내 글 — 게시판에 같이 올라온다.
#   SH 실제 사례(2026-12-04): "[당첨자발표] 2026년 다자녀 매입임대주택 예비자 공급 계약대상자 발표",
#   "제5차 장기전세주택2(2025.07.28.공고) 예비 5차 입주대상자 발표"(2025년 글인데 2026-12 신청 기간으로 보였다),
#   "장기안심주택 2027년 5월 재계약 대상자 입주자격 심사서류 제출 안내"
_NOTICE_ONLY: tuple[str, ...] = (
    "당첨자", "당첨 결과", "결과 발표", "발표", "계약 안내", "계약안내", "재계약",
    "심사서류", "서류 제출 안내", "서류제출 안내", "입주대상자 명부",
)
# 모집이 아니라 결과·처분 글 — LH·GH 는 이 거르기를 하지 않아 "당첨자 발표"·"매각" 글이
# 목록에 그대로 들어왔고, 상세에는 보증금·자격 없이 발표문만 올랐다(2026-12-08 점검).
_RESULT_WORDS: tuple[str, ...] = _NOTICE_ONLY + ("당첨자발표", "당첨자 발표", "명단", "명부", "매각", "처분")
# "분양" 은 임대가 아닌 글('상가 분양'·'공동주택 분양공고')의 표시다.
# "분양전환"(10년 공공임대)은 임대 유형이라 남긴다.
_SALE_WORD = re.compile(r"분양(?!\s*전환)")


# 결과 낱말이 '발표 일정·계획'을 알리는 꼴인지 — 지금 모집하는 글은 이것도 함께 적는다.
#   "2026년 입주자 모집공고 및 당첨자 발표 일정 안내" → 모집 공고(남긴다)
#   "○○ 모집공고(8.24.) 예비 1차 당첨자 발표"      → 결과 글(거른다)
_RESULT_SCHEDULE = re.compile(r"(?:당첨자|결과|발표)[^\n]{0,10}(?:일정|계획|예정|\d{1,2}\s*[.월])")


def is_result_notice(title: str) -> bool:
    """모집 공고가 아니라 결과 발표·명단·매각 글인지 — 상세를 받기 전에 목록에서 거른다.

    2026-12-09: '모집' 이 있으면 무조건 모집 공고로 봤더니, 이미 끝난 모집의 발표문
    ("… 예비입주자 모집공고(8.24.) 예비 1차 당첨자 발표")이 매일 다시 들어와
    sh:314511·sh:314431 이 날마다 errors 를 만들었다. 결과 낱말을 먼저 본다 —
    다만 "모집공고 및 당첨자 발표 일정 안내" 처럼 발표 일정만 함께 알리는 글은 남긴다.
    """
    text = (title or "").strip()
    if not text:
        return False
    if any(word in text for word in _RESULT_WORDS):
        if "모집" not in text:
            return True
        return not _RESULT_SCHEDULE.search(text)
    return bool(_SALE_WORD.search(text))


def is_recruit_notice(title: str) -> bool:
    """모집공고인지 — 게시판에는 공사 공지(공기질 측정, 채용, 시스템 점검)도 섞여 있다.

    모집과 무관한 공지를 상세에 올리면 보증금·자격 칸이 비고, 검색 결과만 늘어난다.
    상가 분양·개찰결과·채용·면접심사처럼 주거와 무관한 공고는 normalize.is_non_residential 이 거른다.
    당첨자 발표·계약 안내·재계약 안내처럼 '모집'이 아닌 글도 내보내지 않는다 —
    신청 기간이 비어 있거나 엉뚱한 날짜(서류 제출 기간 등)가 신청 기간으로 보인다.
    """
    text = (title or "").strip()
    if not text:
        return False
    if normalize.is_non_residential(text):
        return False
    if is_result_notice(text):
        return False
    if "모집" in text or "입주자" in text or "공급" in text:
        return True
    if "공고" in text and not any(word in text for word in ("채용", "점검", "공지")):
        return True
    return False


def region_pair(raw: object) -> tuple[str, str]:
    return normalize.normalize_region(raw)


# ── 지원 대상(계층) 읽기 ─────────────────────────────────
# 공고문에서 대상 계층을 찾는 기준 자리 — 이 말 근처에서만 계층 이름을 줍는다
TARGET_HEADERS = ("입주대상자", "공급대상자", "공급대상", "입주자격", "신청자격", "모집대상", "대상자격")

# 자격이 실제로 열거되는 자리 — "…다음 중 하나에 해당하는 사람에게 공급됩니다", "공급계층 | 신청자격",
# "■ 입주자격". 공고문은 제목·머리말에도 '입주자격'을 쓰므로, 머리말 첫 자리만 보면 열거를 놓친다
# (2026-12-17 lh:…1219 는 지원대상이 통째로 비었고, lh:…1210 은 '고령자'만 달았다).
TARGET_ENUM_MARKS = ("공급됩니다", "공급계층", "■ 입주자격", "입주자격 및 입주자")

# 계층 이름이 공고문에서 다른 꼴로 적히는 경우 — 글자 그대로 찾으면 놓치는 표기만 적는다
_TARGET_PATTERNS: dict[str, str] = {
    "청년창업인": r"(?:청년\s*)?창업인",               # "(예비)창업인", "청년 창업인"
    "주거급여수급자": r"주거\s*급여[^\n]{0,40}?수급",  # "「주거급여법」…에 따른 수급권자"
    "무주택세대구성원": r"무주택\s*세대\s*구성원",
    "한부모가족": r"한부모",
    # 2026-12-30 gh:949 — 가점서류 표의 `장애인등록증`·민감정보 안내의 `장애인 해당여부`·`장애인 등`·`장애인 관련`
    #   가 대상 계층으로 잡혀, 창업특화주택(청년) 공고가 "장애인" 공고로 나갔다(`/open` '장애인' 칩에 2장).
    #   `_GENERAL` 이 `일반등록` 을 빼는 것과 같은 방식으로, 자격이 아닌 꼴(서류·연금·복지·편의…)을 뺀다.
    #   `장애인등록을 한 자`가 자격인 공고는 있어도(`등(?!록)`) 그대로 잡힌다.
    "장애인": (
        r"장애인(?!\s*(?:등록증|증명서|연금|수당|복지|생산품|주차|편의|해당|여부|유형|정도|등(?!록)|관련))"
    ),
    # 창업 계층 — 2026-12-30 gh:949(경기도형 창업특화주택). 예비 창업자는 따로 센다.
    "창업자": r"(?<!예비\s)창업자(?!금)",
    "예비창업자": r"예비\s*창업자",
    "창업기업 근로자": r"창업\s*기업\s*근로자",
    "창업지원 관계자": r"창업\s*지원\s*관계자",
}


# "일반" 은 흔한 낱말이라 '일반적인·일반조건·일반입주자격·일반공급대상·일반 (대학생…)' 같은
# 수식어 꼴까지 계층 이름으로 잡혔다(2026-12-18 lh:…1200·1220·1215). 자격 표에 계층으로 적힌
# '일반입주자'·'일반공급' 같은 표기만 남긴다.
_GENERAL = re.compile(
    r"일반(?!적|조건|입주자격|공급대상|우편|사항|등록|용지|자산|세대|컴퓨터)(?!\s*\()"
)
# `거주청년`(서식 머리글)은 자격이 아니다 — sh:315082 `서울시 | 거주청년 | 확인서류` 가 대상으로 새면서
# 서울시 거주 무주택 세대구성원 공고가 "청년 전용"으로 나갔다(2026-12-19)
_YOUTH = re.compile(r"(?<!거주)청년")


def _label_found(label: str, text: str) -> bool:
    """계층 이름이 이 글로막에 있는가 — 표기가 다른 이름만 정규식으로 본다."""
    if not text:
        return False
    if label == "일반":
        return _GENERAL.search(text) is not None
    if label == "청년":
        # `서울시 거주청년` 같은 서식 머리글은 자격이 아니다 — "거주" 바로 뒤의 청년은 청년 전용 공고가 아니다 (2026-12-19 sh:315082)
        return _YOUTH.search(text) is not None
    pattern = _TARGET_PATTERNS.get(label)
    if pattern:
        return re.search(pattern, text) is not None
    return label in text


def target_labels(
    text: object,
    *,
    labels: tuple[str, ...],
    title: str = "",
    headers: tuple[str, ...] = TARGET_HEADERS,
    window: int = 900,
) -> str:
    """지원 대상 계층 — 제목이 말한 유형 + 공고문 **자격·대상 칸 근처**에서만 찾은 계층.

    2026-12-15: `lh:…1105`(고령자 매입임대)·`1086`(일반 매입임대)에 "청년, 한부모가족, 고령자,
    일반, 무주택세대구성원"이 한꺼번에 붙었다. 상세 페이지 첫 부분에 **유형 안내**(청년·신혼·
    고령자·일반 매입임대)가 있고, 본문 첫 8000자 안에 나오는 계층 낱말을 다 주워 담은 탓이다.
    SH 는 더 심해 사이트 메뉴의 "장애인 생산품"까지 대상으로 붙었다(`sh:314674`).

    그래서 (1) 제목이 유형을 말하면 그 계층을 먼저 두고, (2) 나머지는 '입주자격·공급대상' 같은
    머리글 뒤 한 토막에서 확인된 것만 남긴다. 확인된 자리가 없는 글은 제목만으로 판단한다.

    2026-12-17: 머리글 첫 자리(공고문 머리말의 '입주자격')만 보면 실제 자격 열거를 놓쳐
    `lh:…1219` 는 대상이 비고 `lh:…1210`·`1199`·`1202` 는 일부 계층이 빠졌다. 자격을 열거하는
    자리("…다음 중 하나에 해당하는 사람에게 공급됩니다"·"공급계층"·"■ 입주자격")도 함께 본다.

    2026-12-19: `sh:315082`(옥류서원) — 공고문이 대상은 "서울시에서 학업·취업 등으로 거주하고 있는
    무주택 세대 구성원"이라고 적었는데, 자격 칸이 '심사 과정' 문장('입주자격요건 충족 여부')에 걸려
    그 뒤 서식 머리글 `거주청년` 이 대상으로 올라갔다(청년 전용으로 오해). `무주택 세대구성원` 은
    그 자체로 자격 표기라 문서 어디에 적혔든 인정한다 — 다른 계층 낱말처럼 수식어로 변하지 않는다.
    """
    body = str(text or "")
    scope = ""
    # 창 끝에서 낱말이 잘리면 안 된다 — `일반조건` 이 `일반` 으로만 잘려 뒤의 `조건` 이 창 밖으로
    #   나가면서 계층 이름으로 잡혔다(lh:…1228, 2026-12-20). 끝에 여유를 둔다.
    # 2026-12-30: 머리글을 **문서에서 가장 먼저 나오는 자리**로 고른다. 예전에는 TARGET_HEADERS 순서로
    #   처음 찾힌 이름을 썼는데, gh:949 는 동의서 뒤의 `입주대상자`(문서 끝 민감정보 안내)가 먼저 잡혀
    #   자격 칸(3. 입주자격)을 건너뛰고 개인정보 안내문의 `장애인 해당여부` 를 대상으로 올렸다.
    #   자격 칸에는 `입주자격`·`신청자격`·`입주대상자` 가 잇달아 나오므로(lh:…1200 은 845·857·941),
    #   첫 머리글에서 window 안에 들어오는 다른 머리글은 같은 자격 칸으로 보고 창을 이어 붙인다.
    starts = sorted(index for index in (body.find(header) for header in headers) if index >= 0)
    if starts:
        end = starts[0] + window + 16
        for index in starts[1:]:
            if index > end:
                break
            end = max(end, index + window + 16)
        scope = body[starts[0] : end]
    # 자격 열거 자리 — 머리글 첫 자리가 머리말에 걸렸을 때를 메운다
    enumerated = ""
    for mark in TARGET_ENUM_MARKS:
        index = body.find(mark)
        if index >= 0:
            enumerated += body[index : index + window + 16]
    named = {label for label in labels if label in str(title or "")}
    found = {label for label in labels if _label_found(label, scope) or _label_found(label, enumerated)}
    # 무주택세대구성원 — 자격 표기 자체라 문서 어디에 적혔든 "대상"이다 (2026-12-19 sh:315082)
    if _label_all_confirmed(labels, body):
        found.add("무주택세대구성원")
    return ", ".join(label for label in labels if label in named or label in found)


# 문서 어디에 적혔든 자격으로 인정하는 계층 — 수식어로는 쓰이지 않는 표기만
_ANYWHERE_LABELS: tuple[str, ...] = ("무주택세대구성원",)


def _label_all_confirmed(labels: tuple[str, ...], body: str) -> bool:
    """문서 어디에 적혔든 인정하는 자격 표기(무주택세대구성원)가 본문에 있는가."""
    if not body:
        return False
    return any(label in labels and _label_found(label, body) for label in _ANYWHERE_LABELS)
