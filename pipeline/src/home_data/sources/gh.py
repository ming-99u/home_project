"""GH — 경기주택도시공사(GH) 임대주택 청약공고.

확인일 2026-11-30 (목록 200 · 상세 200 · 첨부 HWP 1,154,048 bytes · 텍스트 60,001자).
2026-12-29 — 매입임대 게시판 `sr7155` 를 함께 읽는다(창업특화주택 추가모집 pbancNo 949).

* 목록  https://apply.gh.or.kr/sb/sr/sr7150/selectPbancRentHouseList.do (임대주택)
        https://apply.gh.or.kr/sb/sr/sr7155/selectPbancRentHouseList.do (매입임대)
        표(board_tbl) 한 줄에 유형·공고명·지역·첨부(아이콘)·게시일·마감일·상태·경쟁률·조회수.
        공고명 링크의 data-pbancNo·data-pbancKndCd·data-bizTyNm 로 상세를 연다.
        pbancNo 는 두 게시판이 함께 쓰는 번호라 서로 겹치지 않는다(2026-12-29 sr7150 263건 ·
        sr7155 13건 대조, 겹침 0). id 는 그대로 `gh:{pbancNo}`.
** 상세  .../sb/sr/{sr7150|sr7155}/selectPbancDetailView.do?pbancNo={}&pbancKndCd={}&bizTyNm={}
        (바로 그 주소로 GET 해도 200 — 브라우저에서 열 수 있는 공개 주소다)
        sr7150: 공급정보(소재지·전용면적·모집호수·난방·입주예정월), 공급일정(온라인·현장접수·
        서류제출·당첨자발표·계약), 접수처(주소·전화)가 본문에 그대로 있다.
        sr7155: 공급정보·공급일정 표 없이 `청약공고 상세정보`(공고명·공고일·첨부)와 `접수처 정보`
        (전화번호·접수처 운영기간 = 접수 기간), `안내사항`만 있다. 세부 일정·금액은 첨부 공고문에 있다.
* 첨부  https://apply-cdn.gh.or.kr/sr/{sr7150|sr7155}/selectFileDown.do?pbancNo={}&atchFileSn={}&atchFileDtlSn={}&mode=1
        HWP5 로 내려오고 hwp5.py 가 표까지 읽는다.
"""

from __future__ import annotations

import datetime as dt
import html as html_lib
import re
import urllib.parse

from .. import http, normalize
from ..models import NormalizedProgram
from .base import (
    Attachment,
    Detail,
    ListEntry,
    clean_complex_name,
    clean_lines,
    extract_attachments,
    fill_amount,
    is_attachment_name,
    is_result_notice,
    target_labels,
)

BASE = "https://apply.gh.or.kr"
# 수집 게시판 — 임대주택(sr7150) + 매입임대(sr7155). sr7170(임대상가)·기타 게시판은 비주거라 뺀다.
BOARDS: tuple[tuple[str, str], ...] = (
    ("sr7150", "/sb/sr/sr7150/selectPbancRentHouseList.do"),
    ("sr7155", "/sb/sr/sr7155/selectPbancRentHouseList.do"),
)
DEFAULT_BOARD = BOARDS[0][0]
LIST_PATH = BOARDS[0][1]
DETAIL_PATH = f"/sb/sr/{DEFAULT_BOARD}/selectPbancDetailView.do"

_TR = re.compile(r"<tr\b[^>]*>(.*?)</tr>", re.DOTALL | re.IGNORECASE)
_TD = re.compile(r"<td\b[^>]*>(.*?)</td>", re.DOTALL | re.IGNORECASE)
_LINK = re.compile(r"<a\b(?P<attrs>[^>]*data-pbancNo=\"\d+\"[^>]*)>(?P<body>.*?)</a>", re.DOTALL | re.IGNORECASE)
_DATA = re.compile(r"data-(pbancNo|pbancKndCd|bizTyNm|previewYn)=\"([^\"]*)\"")
_FILE = re.compile(
    r"<a\b[^>]*href=\"(?P<url>https://apply-cdn\.gh\.or\.kr/sr/sr7\d+/selectFileDown\.do[^\"]*)\"[^>]*>(?P<body>.*?)</a>",
    re.DOTALL | re.IGNORECASE,
)
# 첨부 줄 — `수원 창업특화주택 입주자 모집 공고문(2026.12.24. 공고).hwp (2344448 Byte)`
_ATTACHMENT_LINE = re.compile(r"\.(?:hwpx?|pdf|xlsx?|docx?)\s*\(\d[\d,]*\s*Byte\)", re.IGNORECASE)
_TAG = re.compile(r"<[^>]+>")


def _text(value: str) -> str:
    return normalize.clean(html_lib.unescape(_TAG.sub(" ", value or "")))


def _parse_rows(html: str, board: str) -> list[ListEntry]:
    """게시판 목록 HTML(board_tbl)의 한 줄 → ListEntry. board 는 상세·첨부 경로에 쓴다."""
    entries: list[ListEntry] = []
    for row in _TR.findall(html):
        link = _LINK.search(row)
        if not link:
            continue
        data = dict(_DATA.findall(link.group("attrs")))
        pbanc_no = data.get("pbancNo", "")
        if not pbanc_no:
            continue
        tds = [_text(td) for td in _TD.findall(row)]
        title = _text(link.group("body"))
        # 상가 분양·개찰결과·채용 같은 비주거 공고는 상세를 받지 않고 목록에서 거른다
        # ("모집" 없는 정상 공고가 있을 수 있어 모집공고 모양까지는 따지지 않는다)
        # 당첨자 발표·명단·매각 글도 신청할 공고가 아니다 (2026-12-08 점검)
        if not title or normalize.is_non_residential(title) or is_result_notice(title):
            continue
        dates = [normalize.ymd(td) for td in tds if normalize.ymd(td)]
        status = next((td for td in tds if td in ("공고중", "접수마감", "마감", "접수중")), "")
        views = next((int(td.replace(",", "")) for td in reversed(tds) if td.replace(",", "").isdigit()), 0)
        data["board"] = board
        entries.append(
            ListEntry(
                source_id=pbanc_no,
                title=title,
                url=GhSource.detail_url(pbanc_no, data),
                posted_at=dates[0] if dates else None,
                deadline=dates[1] if len(dates) > 1 else None,
                region_raw=tds[3] if len(tds) > 3 else "",
                category_raw=tds[1] if len(tds) > 1 else "",
                status_raw=status,
                views=views,
                extra={"pbancKndCd": data.get("pbancKndCd", "01"), "bizTyNm": data.get("bizTyNm", ""), "board": board},
            )
        )
    return entries


class GhSource:
    code = "gh"
    agency = "GH"
    label = "GH 임대주택 청약공고"
    default_category = "국민임대"

    # 상세 한 건은 20초·재시도 1회까지 — 2027-01-02: GH 상세 7건 중 6건이 URLError 로 40초×3회(~2분)씩
    #   기다려 수집이 25분 걸렸다(전일 10분). 공고문은 첨부에 있고 상세는 공급일정·첨부 목록용이라 짧게 끊는다.
    DETAIL_TIMEOUT = 20.0
    DETAIL_RETRIES = 1
    # 연속으로 이만큼 실패하면 그 수집에서는 남은 GH 상세를 더 두드리지 않는다 — 6건×2분 대기를 막는다
    DETAIL_MAX_CONSECUTIVE_FAILURES = 2

    def __init__(self, *, timeout: float = 40) -> None:
        self.timeout = timeout
        # 수집 중 알아낸 사정 — 파이프라인이 `[gh] …` 로 찍는다(2026-12-13). 러너에서 503·307 로
        # 막히면 로그에 "목록 실패: URLError" 만 남아 원인을 알 수 없었다.
        self.notes: list[str] = []
        self._detail_failures = 0
        self.detail_suspended = False

    # ── 목록 ────────────────────────────────────────────────
    def list(self, *, size: int = 50) -> list[ListEntry]:
        self.notes = []
        entries: list[ListEntry] = []
        seen: set[str] = set()
        errors: list[http.ApiError] = []
        for board, path in BOARDS:
            try:
                # 2026-12-25 — 1회 재시도로는 일시 URLError(503·307 포함)에 GH 가 0건이 됐다. 백오프(1.5^n)로 3회.
                status, final, html = http.get_text_checked(BASE + path, timeout=self.timeout, retries=3)
            except http.ApiError as error:
                errors.append(error)
                self.notes.append(f"목록 요청 실패({board}) — {error}")
                continue  # 한 게시판이 막혀도 다른 게시판은 계속 읽는다
            if urllib.parse.urlsplit(final).path != path:
                self.notes.append(f"목록이 {final} 로 보내짐 (HTTP {status}, {board})")
            for entry in _parse_rows(html, board):
                if entry.source_id in seen:  # 두 게시판에 같은 번호가 올라오면 한 번만
                    continue
                seen.add(entry.source_id)
                entries.append(entry)
        if not entries and errors:
            raise errors[-1]
        # 두 게시판을 합친 뒤 게시일 최신순 — sr7155 949(12-24)가 sr7150 931(12-11)보다 앞선다
        entries.sort(key=lambda entry: entry.posted_at or "", reverse=True)
        return entries[:size]

    @staticmethod
    def detail_url(pbanc_no: str, data: dict[str, str]) -> str:
        board = data.get("board") or DEFAULT_BOARD
        query = urllib.parse.urlencode(
            {
                "pbancNo": pbanc_no,
                "pbancKndCd": data.get("pbancKndCd", "01"),
                "bizTyNm": data.get("bizTyNm", ""),
                "previewYn": data.get("previewYn", "N"),
            }
        )
        return f"{BASE}/sb/sr/{board}/selectPbancDetailView.do?{query}"

    # ── 상세 ────────────────────────────────────────────────
    def detail(self, entry: ListEntry) -> Detail:
        if self.detail_suspended:
            # 연속 실패 뒤 — 남은 상세를 기다리지 않고 바로 거른다(파이프라인은 실패로 기록하고 다음 글로 간다)
            raise http.ApiError(f"GH 상세 연속 실패({self._detail_failures}건) — 이번 수집에서는 건너뜁니다: {entry.source_id}")
        try:
            html = http.get_text(
                entry.url,
                timeout=min(float(self.timeout), self.DETAIL_TIMEOUT),
                retries=self.DETAIL_RETRIES,
            )
        except http.ApiError as error:
            self._detail_failures += 1
            if self._detail_failures >= self.DETAIL_MAX_CONSECUTIVE_FAILURES and not self.detail_suspended:
                self.detail_suspended = True
                self.notes.append(
                    f"상세 {self._detail_failures}건 연속 실패 — 남은 GH 상세는 이번 수집에서 건너뜁니다({error})"
                )
            raise
        self._detail_failures = 0
        body = normalize.html_to_text(html)
        attachments: list[Attachment] = []
        for match in _FILE.finditer(html):
            name = _text(match.group("body"))
            name = re.sub(r"\s*\(\d[\d,]*\s*Byte\)\s*$", "", name).strip()
            if not name or not is_attachment_name(name):
                continue
            url = html_lib.unescape(match.group("url"))
            attachments.append(Attachment(name=name, url=url))
        return Detail(
            title=entry.title,
            posted_at=entry.posted_at,
            body_text=_body_slice(body),
            attachments=attachments,
            supply=_supply(body),
            schedule=_schedule(body),
            contact=_contact(body),
            referer=entry.url,
        )

    # ── 표준 모델로 ─────────────────────────────────────────
    def to_program(self, entry: ListEntry, detail: Detail) -> NormalizedProgram:
        text = detail.body_text + "\n" + _collect_text(detail)
        region, district = normalize.normalize_region(entry.region_raw, fallback="경기")
        start, end = normalize.parse_period(text)
        if reception_only_layout(detail.body_text):
            # 2026-12-30 gh:949 — 매입임대 상세(sr7155)의 `접수처 운영기간`(2026.12.24~2027.01.28)은
            #   접수처가 문을 여는 기간이라 신청 시작일이 아니다. 그 값이 접수 시작일로 나가 같은 화면의
            #   한눈에 보기(공고문 `신청접수 2027.1.4.~1.28.`)와 어긋났다.
            #   공고문의 신청접수 기간은 첨부를 읽은 뒤 pipeline._refresh_period 가 채운다(없으면 빈 값).
            start = None
        deadline = entry.deadline or normalize.parse_deadline(text) or end
        # 목록이 이미 '접수마감'이라고 적었으면 끝을 마감일로 고정한다 (LH 와 같은 이유)
        if entry.status_raw in ("접수마감", "마감") and deadline:
            end = deadline
        deposit, rent = normalize.rent_money(text)
        contact = detail.contact or "GH 대표전화 1588-0466"
        operator = operator_name(entry.title)
        if operator and contact.startswith("GH "):
            # 운영기관이 입주자 선정·계약을 맡아 하는 공고 — 번호 주인은 운영기관이다(gh:949 "GH 070-…")
            contact = f"{operator} {contact[3:]}"
        return NormalizedProgram(
            source=self.code,
            source_id=entry.source_id,
            name=entry.title,
            url=entry.url,
            category=normalize.classify(entry.title, text, default=entry.category_raw or self.default_category),
            subcategory=entry.category_raw,
            region=region,
            district=district,
            provider="GH",
            agency=self.agency,
            complex_name=detail.supply.get("단지", "") or _complex_name(entry.title),
            contact=contact,
            target=_target_text(text, entry.title),
            amount=fill_amount(deposit, rent),
            summary=_summary(text, entry.title),
            apply_method=apply_method(text),
            apply_start=start,
            apply_end=end or deadline,
            deadline=deadline,
            status=normalize.recruit_status(start, end or deadline),
            views=entry.views,
            posted_at=entry.posted_at,
            attachments=[{"name": a.name, "url": a.url} for a in detail.attachments],
            deposit_min=deposit[0],
            deposit_max=deposit[1],
            rent_min=rent[0],
            rent_max=rent[1],
            extra={"supply": detail.supply, "schedule": detail.schedule, "status_label": entry.status_raw},
        )


# 공고문(첨부)의 신청접수 기간 — `신청접수 | 2027.1.4.\n~2027.1.28.`(공급일정 표) 또는
#   `입주신청(접수) 기간 : 2027.1.4.~1.28.`(문장). 끝 날짜는 연도를 생략하기도 한다.
_DATE_TOKEN = r"(?:(?:20)?\d{2,4}\s*[.년]\s*)?\d{1,2}\s*[.월]\s*\d{1,2}\s*\.?"
_NOTICE_APPLY_ROW = re.compile(
    r"신청\s*접수\s*\|[^\n]{0,20}?(" + _DATE_TOKEN + r")\s*\n?\s*[~∼\-–]\s*(" + _DATE_TOKEN + r")"
)
_NOTICE_APPLY_LINE = re.compile(
    r"(?:입주\s*)?신청\s*(?:[\(\[]?\s*접수\s*[\)\]]?)?\s*기간\s*[:：]?\s*(" + _DATE_TOKEN + r")"
    r"\s*[~∼\-–]\s*(" + _DATE_TOKEN + r")"
)
_SHORT_DATE = re.compile(r"^(\d{1,2})\s*[.월]\s*(\d{1,2})")


def _period_date(token: str, *, year: str | None = None) -> str | None:
    """`2027.1.4.` · `1.28.` → `2027-01-04` · `2027-01-28`. 연도가 없으면 year 의 해를 쓴다."""
    value = re.sub(r"\s+", "", token or "")
    full = normalize.ymd(value)
    if full:
        return full
    short = _SHORT_DATE.match(value)
    if short and year:
        return normalize.ymd(f"{year}.{short.group(1)}.{short.group(2)}")
    return None


def notice_apply_period(text: object) -> tuple[str, str] | None:
    """공고문에 적힌 **신청접수 기간** → ('2027-01-04', '2027-01-28').

    2026-12-30 gh:949 — 상세 화면의 `접수처 운영기간`(2026.12.24~2027.01.28)은 신청 기간이 아니고,
    공고문의 공급일정 표가 `신청접수 2027.1.4.~2027.1.28.` 이다. 끝 날짜의 연도가 생략돼 있으면
    시작일의 해를 쓰고, 해를 넘기는 기간이면 다음 해로 읽는다.
    """
    body = str(text or "")
    for pattern in (_NOTICE_APPLY_ROW, _NOTICE_APPLY_LINE):
        match = pattern.search(body)
        if not match:
            continue
        start = _period_date(match.group(1))
        if not start:
            continue
        end = _period_date(match.group(2), year=start[:4])
        if end and end < start:
            # `12.28.~1.4.` 처럼 해를 넘기는 기간
            end = _period_date(match.group(2), year=str(int(start[:4]) + 1)) or end
        if end:
            return start, end
    return None


def reception_only_layout(text: str) -> bool:
    """공급일정·공급정보 표 없이 `접수처 정보` 만 있는 상세 — 매입임대(sr7155) 화면 (2026-12-29)."""
    body = text or ""
    return "공급정보" not in body and "접수처 정보" in body


def _body_slice(text: str) -> str:
    end = text.find("개인정보처리방침")
    start = text.find("공급정보")
    if start >= 0:
        return normalize.clean(text[start: end if end > start else start + 8000])[:8000]
    # 매입임대 상세(sr7155) — 공급정보·공급일정 표 없이 `청약공고 상세정보`(공고명·공고일·첨부·
    # 접수처 정보) 와 `안내사항` 만 있다. 메뉴·푸터를 걷어내려고 그 표 머리글부터 자른다.
    start = text.find("청약공고 상세정보")
    if start < 0:
        return text[:8000]
    return normalize.clean_lines_text(text[start: end if end > start else start + 8000], limit=8000)


# 공급정보 표에서 값 없이 다음 줄로 넘어간 라벨 — 그 라벨 이름이 값으로 들어오면 버린다
_LABEL_ONLY = re.compile(r"^(?:지구명|소재지|전용면적(?:\(m²\))?|모집호수|난방방식|입주예정월)$")
# 접수처 정보 표의 소재지 칸이 비어 있을 때 대신 보이는 버튼 글자
_RECEPTION_BLANK = frozenset({"지도보기", "-", "~", "전화번호", "접수처 운영기간", "안내사항"})


def _reception_address(text: str) -> str:
    """sr7155 `접수처 정보` 표의 소재지 — 그 칸이 비면 `지도보기` 버튼 글자가 들어온다."""
    match = re.search(r"(?m)^\s*소재지\s*$\s*\n?\s*([^\n]{1,80})", text)
    if not match:
        return ""
    value = normalize.clean(match.group(1))
    if not value or value in _RECEPTION_BLANK or _LABEL_ONLY.match(value):
        return ""
    return value


def _supply(text: str) -> dict[str, str]:
    # 매입임대 상세(sr7155) — sr7150 처럼 `공급정보` 표(지구명·전용면적…)가 없고 `접수처 정보` 표만 있다.
    # 예전 규칙을 그대로 태우면 캡션 문장(`접수처 소재지, 전화번호, 접수처 운영기간 안내`)이 소재지로 들어간다.
    if "공급정보" not in text and "접수처 정보" in text:
        address = _reception_address(text)
        return {"소재지": address} if address else {}
    out: dict[str, str] = {}
    match = re.search(r"지구명\s*([^\n]{2,40})", text)
    if match:
        out["단지"] = normalize.clean(match.group(1))
    for label, key in (("소재지", "소재지"), ("전용면적(m²)", "전용면적"), ("모집호수", "모집호수"),
                       ("난방방식", "난방"), ("입주예정월", "입주예정")):
        match = re.search(re.escape(label) + r"\s*(?:\([^)]*\))?\s*([^\n]{1,40})", text)
        if match:
            value = normalize.clean(match.group(1))
            # 값이 비어 있으면 다음 줄의 **다른 라벨**이 값으로 들어온다 — gh:930 은 난방이 "입주예정월" 이었다
            if _LABEL_ONLY.match(value):
                continue
            # 이미 지난 입주예정월은 싣지 않는다 — gh:930 은 `2026.04`(당첨자 발표는 2027.04.23)로 나갔다
            if key == "입주예정" and not normalize.plausible_move_in(value):
                continue
            out[key] = value
    return out


def _schedule(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    patterns = (
        (r"온라인접수기간\s*[:：]\s*([^\n]{6,60})", "접수"),
        (r"현장접수기간\s*[:：]\s*([^\n]{6,60})", "현장접수"),
        (r"서류제출대상자\s*발표일\s*[:：]\s*([^\n]{6,60})", "서류제출대상자발표"),
        (r"서류제출기간\s*[:：]\s*([^\n]{6,60})", "서류제출"),
        (r"당첨자발표일\s*[:：]\s*([^\n]{6,60})", "당첨자발표"),
        (r"계약기간\s*[:：]\s*([^\n]{6,60})", "계약"),
    )
    for pattern, key in patterns:
        match = re.search(pattern, text)
        if match:
            # 다른 일정 라벨이 값으로 들어온 줄(`서류제출대상자 발표일 : …`)은 일정이 아니다 (2026-12-12)
            if normalize.looks_like_schedule_label(match.group(1)):
                continue
            # 날짜가 없는 값(표 머리글 다음 줄의 다른 라벨)은 일정이 아니다 (2026-12-07)
            value = normalize.schedule_value(match.group(1))
            if value:
                out[key] = value
    # GH 표는 서류제출기간 시작일을 발표일로 적는다 — gh:930 `12.28 10:00~` (발표 12.28 17:00, 실제 12.29~)
    if "서류제출" in out and "서류제출대상자발표" in out:
        out["서류제출"] = normalize.after_announcement(out["서류제출"], out["서류제출대상자발표"])
    # 매입임대 상세(sr7155) — 공급일정 표가 없어 `접수처 정보` 의 운영기간을 접수 기간으로 읽는다.
    # pbancNo 949: 접수처 운영기간 2026.12.24~2027.01.28. 표 머리글 줄은 줄 전체가 캡션이라 걸리지 않는다.
    if "접수" not in out:
        match = re.search(r"(?m)^\s*접수처\s*운영기간\s*[:：]?\s*$\s*\n?\s*([^\n]{4,60})", text)
        if match:
            value = normalize.schedule_value(match.group(1))
            if value:
                out["접수"] = value
    return out


# 현장접수 사전예약 기간 — "▪ 현장접수 예약기간 : ‘26.12.16.(수) ~ 12.17.(목) 10:00~17:00"
_ONSITE_RESERVATION = re.compile(r"현장(?:방문|청약)?\s*접수\s*예약\s*기간\s*[:：]?\s*([^\n]{6,60})")
_DATE_PART = re.compile(r"(\d{2,4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})")
_SHORT_DATE_PART = re.compile(r"(?<!\d)(\d{1,2})\s*[.\-/]\s*(\d{1,2})(?!\d)")


def _reservation_period(value: str) -> tuple[str, str] | None:
    """'‘26.12.16.(수) ~ 12.17.(목) 10:00~17:00' → ('2026-12-16', '2026-12-17')."""
    first = _DATE_PART.search(value or "")
    if not first:
        return None
    year = int(first.group(1))
    if year < 100:
        year += 2000
    try:
        start = dt.date(year, int(first.group(2)), int(first.group(3)))
    except ValueError:
        return None
    end = start
    tail = value[first.end() :]
    tilde = re.search(r"[~∼]", tail)
    if tilde:
        rest = tail[tilde.end() :]
        full = _DATE_PART.search(rest)
        short = _SHORT_DATE_PART.search(rest)
        if full and (not short or full.start() <= short.start()):
            end_year = int(full.group(1))
            if end_year < 100:
                end_year += 2000
            try:
                end = dt.date(end_year, int(full.group(2)), int(full.group(3)))
            except ValueError:
                end = start
        elif short:
            try:
                end = dt.date(year, int(short.group(1)), int(short.group(2)))
            except ValueError:
                end = start
    return start.isoformat(), end.isoformat()


def onsite_reservation_period(text: object) -> tuple[str, str] | None:
    """공고문에 적힌 현장접수 사전예약 기간 — GH 상세 표의 `현장접수기간` 은 일반 접수 기간을 적는다."""
    match = _ONSITE_RESERVATION.search(normalize.clean(text))
    if not match:
        return None
    return _reservation_period(match.group(1))


def reconcile_schedule_with_notice(notice: object, schedule: dict[str, str]) -> dict[str, str]:
    """공고문의 현장접수 예약기간에 맞춰 상세 표의 현장접수 일정을 바로잡는다 (2026-12-21 gh:930).

    GH 상세 화면의 `현장접수기간 : 2026.12.21 10:00 ~ 2026.12.24 16:00` 은 실제 현장 접수가 아니라
    일반 접수 기간을 그대로 적은 값이다. 공고문은 현장접수를 고령자·장애인 사전 예약자에 한하며
    예약기간은 따로(`‘26.12.16.~12.17.`) 받는다고 적는다.
    """
    if not isinstance(schedule, dict) or not schedule:
        return schedule
    period = onsite_reservation_period(notice)
    if not period:
        return schedule
    start, end = period
    current = str(schedule.get("현장접수") or "")
    if start in normalize.all_dates(current) or end in normalize.all_dates(current):
        return schedule
    fixed = dict(schedule)
    fixed["현장접수"] = f"{start.replace('-', '.')} ~ {end.replace('-', '.')} (사전예약)"
    return fixed


def _contact(text: str) -> str:
    phone = re.search(r"전화번호\s*[:：]?\s*([0-9]{2,4}-[0-9]{3,4}-[0-9]{4})", text)
    if phone:
        return f"GH {phone.group(1)}"
    return ""


# 공고 대상 계층 낱말 — 표기 순서대로
GH_TARGET_LABELS = (
    "대학생", "청년", "창업자", "예비창업자", "창업기업 근로자", "창업지원 관계자",
    "신혼부부", "한부모가족", "고령자", "장애인", "주거급여수급자",
    "무주택세대구성원", "일반",
)

# 신청 방법 기본값 — 공고문에 PC 전용·현장 사전예약 안내가 없을 때만 쓴다
DEFAULT_APPLY_METHOD = "GH청약센터 온라인 접수 또는 현장 접수"

# 운영기관 자체 접수 — GH 가 집을 대고 운영기관(사회적 경제주체)이 입주자를 받는 특화형 매입임대
#   (2026-12-30 gh:949 경기도형 창업특화주택, 운영기관 나눔과미래). GH청약센터가 아니라 운영기관
#   홈페이지의 입주신청서 폼(forms.gle)·서류 업로드(app.e-zip.net)로 받는다.
_OPERATOR_FORM = re.compile(r"https?://(?:forms\.gle|docs\.google\.com/forms)/[^\s|\]\[<>\"']+")
_OPERATOR_UPLOAD = re.compile(r"https?://app\.e-zip\.net/[^\s|\]\[<>\"']+")
_OPERATOR_EMAIL = re.compile(r"이메일\s*접수")
_OPERATOR_NAME = re.compile(r"운영기관\s*[:：]\s*([^\s()\[\]{},]{2,20})")
OPERATOR_APPLY_METHOD = "운영기관 온라인 접수(입주신청서 폼 + 서류 업로드)"


def operator_name(*texts: object) -> str:
    """운영기관 이름 — 제목 `… 모집 공고(운영기관 : 나눔과미래)` 에서 읽는다."""
    for value in texts:
        match = _OPERATOR_NAME.search(str(value or ""))
        if match:
            return match.group(1).strip()
    return ""


def apply_links(text: object) -> dict[str, str]:
    """운영기관 접수 링크 — `입주신청서 폼`·`서류 업로드`. apply_method 문구와 따로 보관한다."""
    body = str(text or "")
    links: dict[str, str] = {}
    form = _OPERATOR_FORM.search(body)
    if form:
        links["입주신청서 폼"] = form.group(0).rstrip(".,)")
    upload = _OPERATOR_UPLOAD.search(body)
    if upload:
        links["서류 업로드"] = upload.group(0).rstrip(".,)")
    return links


def _operator_reception(body: str) -> bool:
    """운영기관이 직접 받는 공고인가 — 본문에 `운영기관` 과 폼·업로드·이메일 접수 중 하나."""
    if "운영기관" not in body:
        return False
    return bool(_OPERATOR_FORM.search(body) or _OPERATOR_UPLOAD.search(body) or _OPERATOR_EMAIL.search(body))


def _target_text(text: str, title: str = "") -> str:
    """지원 대상 — 제목이 말한 유형 + 공고문 '입주자격·공급대상' 칸 근처에서만 (2026-12-21).

    예전에는 본문 첫 8000자의 계층 낱말을 모두 붙여, gh:930(힐스테이트 구리역 장기전세 일반공급)에
    현장접수 편의 대상인 '고령자'가 대상 계층으로 새어 들어갔다("고령자, 무주택세대구성원").
    LH·SH 와 같은 `target_labels` 규칙으로 제목·자격 칸에서 확인된 계층만 남긴다.
    """
    return target_labels(text, labels=GH_TARGET_LABELS, title=title)


def target_from_attachment(text: object, title: str = "") -> str:
    """공고문(첨부)의 자격 칸에서 읽은 대상 — 상세 페이지의 편의 대상 안내로 붙은 값을 바로잡는다."""
    return _target_text(str(text or ""), title)


def apply_method(text: object, *, default: str = DEFAULT_APPLY_METHOD) -> str:
    """신청 방법 — GH 공고문의 접수 안내를 따른다 (2026-12-21 gh:930).

    GH 공고문은 "GH주택청약센터를 통한 인터넷 청약 신청을 원칙으로 합니다 (※모바일청약 불가)"처럼
    **PC 전용 인터넷 접수**임을 밝히고, 현장 접수는 만 65세 이상 고령자·장애인 등 **사전 예약자**에
    한한다. 기본값("온라인 접수 또는 현장 접수")은 모바일·당일 현장 방문도 된다는 오해를 남긴다.

    2026-12-30 gh:949 — 운영기관이 직접 받는 공고는 GH청약센터 접수 자체가 아니다. 본문에 운영기관과
    입주신청서 폼(forms.gle)·서류 업로드(app.e-zip.net)가 확인되면 그 접수 방법을 적는다.
    """
    body = normalize.clean(text)
    if not body:
        return default
    if _operator_reception(body):
        links = apply_links(body)
        if "입주신청서 폼" in links and "서류 업로드" in links:
            return OPERATOR_APPLY_METHOD
        if "입주신청서 폼" in links:
            return "운영기관 온라인 접수(입주신청서 폼)"
        if "서류 업로드" in links:
            return "운영기관 온라인 접수(서류 업로드)"
        return "운영기관 이메일 접수"
    pc_only = "모바일" in body and "불가" in body and ("GH주택청약센터" in body or "인터넷 청약" in body or "인터넷청약" in body)
    reserved = bool(re.search(r"예약자에\s*한(?:하여|해)|사전\s*(?:예약|예약자)|전화\s*예약", body)) and "현장" in body
    if pc_only and reserved:
        return "GH주택청약센터 PC 접수(현장은 사전예약)"
    if pc_only:
        return "GH주택청약센터 PC 접수"
    return default


def _complex_name(title: str) -> str:
    # 연도·회차 접두(`2026년 3차 `)는 단지명이 아니다 — 단지명만 남기고, 유형 이름뿐이면 빈 값 (2026-12-24)
    match = re.match(
        r"^(.{2,30}?(?:행복주택|국민임대|영구임대|매입임대|전세임대|안심주택))", str(title or "")
    )
    return clean_complex_name(match.group(1)) if match else ""


def _summary(text: str, title: str) -> str:
    for line in clean_lines(text):
        if normalize.looks_like_script(line):
            continue
        # sr7155 상세는 첨부 파일 이름이 줄로 오른다 — 요약이 `…공고문.hwp (2344448 Byte)` 가 되지 않게
        if _ATTACHMENT_LINE.search(line):
            continue
        if 20 <= len(line) <= 160 and line != title and any(word in line for word in ("모집", "공급", "신청")):
            return line
    return title


def _collect_text(detail: Detail) -> str:
    return "\n".join(f"{k} : {v}" for k, v in {**detail.supply, **detail.schedule}.items())


def build(*, timeout: float = 40, with_text: bool = True, limit: int | None = None) -> list[NormalizedProgram]:
    source = GhSource(timeout=timeout)
    out: list[NormalizedProgram] = []
    for entry in source.list()[: limit or None]:
        try:
            detail = source.detail(entry)
        except http.ApiError:
            continue
        program = source.to_program(entry, detail)
        if with_text:
            text, meta = extract_attachments(detail.attachments, timeout=timeout, referer=detail.referer or None)
            program.attachment_text = text
            program.attachment_meta = meta
            if text:
                deposit, rent = normalize.rent_money(text)
                if deposit[0]:
                    program.deposit_min, program.deposit_max = deposit
                if rent[0]:
                    program.rent_min, program.rent_max = rent
                program.amount = fill_amount(
                    (program.deposit_min, program.deposit_max), (program.rent_min, program.rent_max)
                )
        out.append(program)
    return out
