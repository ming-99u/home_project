"""SH — 서울주택도시개발공사(SH) 주택임대 공고.

확인일 2026-11-30 (목록 200 · 상세 200 · 첨부 PDF 1,041,861 bytes · 텍스트 34,327자).

* 목록  https://www.i-sh.co.kr/main/lay2/program/S1T294C297/www/brd/m_247/list.do   (주택임대)
        https://www.i-sh.co.kr/main/lay2/program/S1T294C295/www/brd/m_241/list.do   (장기안심·영구임대 등)
        번호·제목·담당부서·등록일·조회수. 제목 링크는 javascript:getDetailView('<seq>') 다.
* 상세  .../brd/m_247/view.do?seq={seq}
        본문에 모집공고일·공급호수·신청자격·접수일·서류심사 발표일이 요약돼 있고,
        첨부는 [공고문] ….pdf 같은 이름으로 붙는다.
* 첨부  GET /main/com/file/innoFD.do?brdId=GS0401&seq={seq}&fileTp=A&fileSeq={0,1,2…}
        Innorix 클라이언트를 거치지 않고 HTTP 로 바로 내려받힌다(Content-Disposition 에 원래 이름).

서울주거포털(housing.seoul.go.kr)의 공공임대 목록은 같은 공고의 모집상태·발표일을 보여 주지만
본문·첨부는 i-sh 로 넘긴다. 수집은 i-sh 한 곳만 본다.
"""

from __future__ import annotations

import datetime as dt
import html as html_lib
import json
import re
import urllib.parse

from .. import http, normalize
from ..models import NormalizedProgram
from .base import (
    Attachment,
    Detail,
    ListEntry,
    _label_all_confirmed,
    _label_found,
    clean_complex_name,
    clean_lines,
    extract_attachments,
    fill_amount,
    is_attachment_name,
    is_recruit_notice,
    target_labels,
)

BASE = "https://www.i-sh.co.kr"
DOWNLOAD = BASE + "/main/com/file/innoFD.do"
BRD_ID = "GS0401"
# 접수처를 가리지 않고 읽을 때 쓰는 기본값 — 공고문에 다른 접수처가 없을 때만 쓴다
DEFAULT_APPLY_METHOD = "SH 인터넷청약시스템 또는 현장 접수"
# 공고문(첨부)에서 온라인 청약을 확인했을 때, 기본값 없이도 돌려줄 문구 — 게시판 본문에서 남은
# '우편 접수'를 덮는다 (2026-12-24 sh:315316)
ONLINE_APPLY_METHOD = "SH 인터넷청약시스템(www.i-sh.co.kr/app) 온라인 접수"
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_POSTAL = re.compile(r"우편\s*(?:으로\s*)?(?:접수|신청)")
# `등기우편 접수만 인정`(서류 제출)은 신청 방법이 아니다 — '등기우편'은 뺀다
_POSTAL_ONLY = re.compile(r"(?<!등기)우편\s*(?:으로\s*)?(?:접수|신청)\s*(?:만|밖에)|우편\s*으로\s*만\s*(?:접수|신청)")
_ONSITE = re.compile(r"현장\s*(?:접수|방문)|방문\s*접수")
_ONLINE = re.compile(
    r"인터넷\s*청약|온라인\s*청약|SH\s*인터넷|청약\s*시스템|모바일\s*앱"
    r"|(?:인터넷|온라인|모바일)\s*(?:또는\s*(?:인터넷|온라인|모바일)\s*)?청약\s*신청"
)


def apply_method(text: object, *, default: str = DEFAULT_APPLY_METHOD) -> str:
    """신청 방법 — 공고문 본문에 적힌 접수처를 따른다 (2026-12-16).

    `to_program` 이 "SH 인터넷청약시스템 또는 현장 접수"로 **고정해** 두어, 이메일로만 받는
    공고(sh:314905 백암복지재단 장학관 — "이메일 제출 : baekamfd@naver.com")까지 온라인 접수로
    적혔다. 에이전트·요약을 읽은 신청자가 엉뚱한 곳으로 접수하게 된다.

    default : 근거를 못 찾았을 때 돌려줄 값. 첨부 공고문으로 다시 볼 때는 `""` 를 준다 —
        이미 읽은 값(게시판 본문 근거)을 기본값으로 덮지 않게.
    """
    body = normalize.clean(text)
    if not body:
        return default
    for match in _EMAIL.finditer(body):
        around = body[max(0, match.start() - 40) : match.start()]
        if "이메일" in around or "메일" in around:
            return f"이메일 접수 — {match.group(0)}"
    # 온라인 청약이 원칙인 공고는 `서류제출(우편접수)` 같은 서류 제출 문구를 신청 방법으로 보지 않는다
    # (2026-12-22 sh:315160·315155 — 접수는 SH 인터넷청약시스템인데 '우편 접수'로 나갔다)
    online = bool(_ONLINE.search(body))
    if _POSTAL_ONLY.search(body) or (_POSTAL.search(body) and not online):
        return "우편 접수"
    # '현장 접수'만 있고 온라인 청약 안내가 없는 글 — 인터넷 접수를 권하면 사실과 다르다
    if _ONSITE.search(body) and not online:
        return "현장 접수"
    if online:
        # 첨부 공고문에서 온라인 청약을 확인했으면 빈 값으로 끝내지 않는다 — default="" 로 불리는
        # pipeline._refresh_money 가 게시판 본문에서 넣은 '우편 접수'를 온라인 문구로 덮게 (2026-12-24 sh:315316)
        return default or ONLINE_APPLY_METHOD
    return default


# 공고 대상 계층 낱말 — 표기 순서대로. `1,2인가구` 같은 동의어는 하나로 모아 둔다
TARGET_LABELS = (
    "무주택세대구성원",
    "1~2인가구",
    "대학생",
    "청년",
    "신혼부부",
    "예비신혼부부",
    "한부모가족",
    "고령자",
    "장애인",
    "수급자",
    "차상위",
)

# 게시판 두 곳 — m_247(주택임대) · m_241(장기안심·영구임대)
BOARDS = (
    ("m_247", "/main/lay2/program/S1T294C297/www/brd/m_247/list.do"),
    ("m_241", "/main/lay2/program/S1T294C295/www/brd/m_241/list.do"),
)

_TR = re.compile(r"<tr\b[^>]*>(.*?)</tr>", re.DOTALL | re.IGNORECASE)
_TD = re.compile(r"<td\b[^>]*>(.*?)</td>", re.DOTALL | re.IGNORECASE)
_DETAIL = re.compile(r"getDetailView\('(\d+)'\)")
_ATTACH = re.compile(
    r"<a\b(?P<attrs>[^>]*class=\"[^\"]*btnAttach[^\"]*\"[^>]*)>(?P<body>.*?)</a>", re.DOTALL | re.IGNORECASE
)
_FILE_SEQ = re.compile(r"existFile\('(\d+)'\)")
_TAG = re.compile(r"<[^>]+>")
# 첨부의 진짜 fileSeq 는 화면이 들고 있는 downList 에 있다 — existFile('0')+1 로 짐작하면
# 500 이 난다(2026-12-10 sh-314619: 공고문을 다시 올려 fileSeq 가 3·4 로 밀렸다).
_DOWNLIST = re.compile(r"initParam\.downList\s*=\s*(\[.*?\])\s*;", re.DOTALL)
# 본문 끝 — 이 아래는 게시판 이동 메뉴(이전글/다음글)와 사이트 꼬리말이라 공고 내용이 아니다.
_BODY_END = re.compile(r"이전글\s*/?\s*다음글|이전\s*글\s*다음\s*글")


def _text(value: str) -> str:
    return normalize.clean(html_lib.unescape(_TAG.sub(" ", value or "")))


class ShSource:
    code = "sh"
    agency = "SH"
    label = "SH 주택임대 공고"
    default_category = "국민임대"

    def __init__(self, *, timeout: float = 40) -> None:
        self.timeout = timeout
        # 게시판이 첫 응답에 심는 세션 쿠키(JEUSSID·WMONID 등)를 들고 다시 부른다 — 한 번 막힌
        # 게시판이 쿠키를 받은 뒤에는 정상 목록을 주는 경우가 있다(2026-12-13)
        self._opener, self._jar = http.cookie_opener()
        # 수집 중 알아낸 사정 — 파이프라인이 `[{code}] …` 로 찍는다("목록 0건"만 남기지 않는다)
        self.notes: list[str] = []

    def _board_html(self, board: str, path: str) -> str:
        """게시판 목록 HTML — 차단 페이지로 보내지면 쿠키를 들고 한 번 더 시도하고, 실패는 사유와 함께 남긴다."""
        url = BASE + path
        headers = {"Referer": BASE + "/main/index.do"}
        last = "응답 없음"
        for _ in range(2):
            try:
                status, final, html = http.get_text_checked(
                    url, timeout=self.timeout, retries=0, headers=headers, opener=self._opener
                )
            except http.ApiError as error:
                last = str(error)
                continue
            final_path = urllib.parse.urlsplit(final).path
            if final_path != urllib.parse.urlsplit(url).path:
                # 307 → /error/error.html. 본문을 목록으로 읽으면 "0건"이 되므로 사유를 남긴다
                last = f"HTTP {status} → {final} (차단 페이지로 보내짐)"
                continue
            if not _TR.search(html):
                last = f"HTTP {status} · 행 없음 (본문 {len(html):,}자)"
                continue
            return html
        self.notes.append(f"{board} 목록 실패 — {last}")
        return ""

    # ── 목록 ────────────────────────────────────────────────
    def list(self, *, size: int = 50) -> list[ListEntry]:
        entries: dict[str, ListEntry] = {}
        self.notes = []
        for board, path in BOARDS:
            html = self._board_html(board, path)
            if not html:
                continue
            for row in _TR.findall(html):
                match = _DETAIL.search(row)
                if not match:
                    continue
                seq = match.group(1)
                tds = [_text(td) for td in _TD.findall(row)]
                if len(tds) < 4:
                    continue
                title = re.sub(r"^NEW\s+", "", tds[1]).strip()
                if not title or not is_recruit_notice(title):
                    continue
                dates = [normalize.ymd(td) for td in tds if normalize.ymd(td)]
                views = next((int(td.replace(",", "")) for td in reversed(tds) if td.replace(",", "").isdigit()), 0)
                entries.setdefault(
                    seq,
                    ListEntry(
                        source_id=seq,
                        title=title,
                        url=f"{BASE}{path.replace('list.do', 'view.do')}?seq={seq}",
                        posted_at=dates[0] if dates else None,
                        views=views,
                        region_raw="서울특별시",
                        extra={"board": board},
                    ),
                )
        return list(entries.values())[:size]

    # ── 상세 ────────────────────────────────────────────────
    def detail(self, entry: ListEntry) -> Detail:
        html = http.get_text(entry.url, timeout=self.timeout)
        body = normalize.html_to_text(html)
        # 공고 내용은 `이전글/다음글` 앞까지만 — 다른 공고의 발표일이 일정·요약에 섞이지 않게(2026-12-10)
        notice = _body_slice(body, entry.title)
        attachments = self._files(html, entry.source_id)
        return Detail(
            title=entry.title,
            posted_at=entry.posted_at,
            body_text=notice,
            attachments=attachments,
            supply=_supply(notice),
            schedule=_schedule(notice),
            # 문의처는 게시판 하단(이전글 아래)에 있어 잘라 낸 본문 밖이다 — 원문 전체에서 찾는다
            contact=_contact(body),
            referer=entry.url,
        )

    @staticmethod
    def _files(html: str, seq: str) -> list[Attachment]:
        listed = _downlist_files(html)
        # downList 가 있으면 그 파일 번호를 그대로 쓴다 — 화면 순서와 서버 번호가 어긋날 수 있어
        # (재업로드·삭제 뒤) 이름으로 짝지어 두고, 짝이 안 맞으면 existFile 순서로 떨어진다.
        if listed:
            return listed
        out: list[Attachment] = []
        for match in _ATTACH.finditer(html):
            name = _text(match.group("body"))
            index = _FILE_SEQ.search(match.group("attrs"))
            if not name or not index or not is_attachment_name(name):
                continue
            # 화면의 existFile('0') 은 0부터 세지만 서버의 fileSeq 는 1부터다 (0을 보내면 HTTP 500)
            file_seq = str(int(index.group(1)) + 1)
            url = f"{DOWNLOAD}?{urllib.parse.urlencode({'brdId': BRD_ID, 'seq': seq, 'fileTp': 'A', 'fileSeq': file_seq})}"
            out.append(Attachment(name=name, url=url))
        return out

    # ── 표준 모델로 ─────────────────────────────────────────
    def to_program(self, entry: ListEntry, detail: Detail) -> NormalizedProgram:
        text = detail.body_text + "\n" + _collect_text(detail)
        region, district = normalize.normalize_region(entry.region_raw, fallback="서울")
        start, end = _apply_period(text, reference=entry.posted_at)
        # 접수 기간에서 읽은 끝(end)이 있으면 그게 마감일이다 — 본문의 다른 '~까지' 문장
        # (예: "당첨자 발표 14일 전인 2027.07.02.까지 수정 가능")을 마감일로 잡지 않게 (2026-12-22 sh:315155)
        deadline = entry.deadline or end or normalize.parse_deadline(text)
        category = normalize.classify(entry.title, text, default=self.default_category)
        deposit, rent = normalize.rent_money(text)
        amount = fill_amount(deposit, rent)
        summary = _summary(text, entry.title) or normalize.card_summary(
            amount=amount, target=_target_text(text, entry.title), end=end or deadline, category=category
        )
        return NormalizedProgram(
            source=self.code,
            source_id=entry.source_id,
            name=entry.title,
            url=entry.url,
            category=category,
            subcategory="",
            region=region,
            district=district,
            provider="SH",
            agency=self.agency,
            complex_name=_complex_name(entry.title),
            contact=detail.contact or "SH 맞춤주택공급부 1600-3456",
            target=_target_text(text, entry.title),
            amount=amount,
            summary=summary,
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
            extra={"supply": detail.supply, "schedule": detail.schedule},
        )


def _downlist_files(html: str) -> list[Attachment]:
    """상세 페이지의 `initParam.downList` → 첨부 목록 (진짜 fileSeq 포함).

    서버는 fileSeq 가 틀리면 HTTP 500 을 준다. 화면의 existFile('0') 은 0부터 세는 화면 번호일 뿐
    서버 번호와 같지 않다 — 공고문을 다시 올리면 3·4 처럼 밀린다(2026-12-10 sh-314619).
    """
    match = _DOWNLIST.search(html)
    if not match:
        return []
    try:
        rows = json.loads(match.group(1))
    except json.JSONDecodeError:
        return []
    out: list[Attachment] = []
    for row in rows if isinstance(rows, list) else []:
        if not isinstance(row, dict):
            continue
        name = _text(str(row.get("oriFileNm") or ""))
        file_seq = str(row.get("fileSeq") or "").strip()
        if not name or not file_seq or not is_attachment_name(name):
            continue
        params = {
            "brdId": str(row.get("brdId") or BRD_ID),
            "seq": str(row.get("seq") or ""),
            "fileTp": str(row.get("fileTp") or "A"),
            "fileSeq": file_seq,
        }
        if not params["seq"]:
            continue
        out.append(Attachment(name=name, url=f"{DOWNLOAD}?{urllib.parse.urlencode(params)}"))
    return out


# ── 순위별 접수 일정 (SH 장기전세) ─────────────────────────────────────
#   2026-12-22 sh:315155(제52차 장기전세): 본문은 `○ [1순위] 2027. 1. 14.(목) 10:00 ~ 2027. 1. 15.(금) 17:00`
#   꼴이고, 공고문은 표지에 `1순위 접수기간 ’27.01.14.(목) ~01.15.(금) / 2순위 접수기간 ’27.01.18.(월) /
#   3·4순위 접수기간 ’27.01.19.(화)` 처럼 연도에 따옴표(’27)를 붙여 적는다. 기존 규칙은 4자리 연도만
#   읽고 '접수' 라벨을 요구해 둘 다 놓쳤고, 마감일이 "당첨자 발표 14일 전" 수정 문장의 2027-07-02 로 잡혔다.
_RANK_MARK = re.compile(
    r"\[\s*\d(?:\s*[·,.\-]\s*\d)?\s*순위\s*\]"
    r"|\d(?:\s*[·,.\-]\s*\d)?\s*순위\s*접수\s*기간"
)
_RANK_DATE = re.compile(r"(?:[’'‘]\s*)?(20\d{2}|\d{2})\s*[.]\s*(\d{1,2})\s*[.]\s*(\d{1,2})\.?")
_RANK_RANGE = re.compile(
    r"(?:[’'‘]\s*)?(20\d{2}|\d{2})\s*[.]\s*(\d{1,2})\s*[.]\s*(\d{1,2})\.?"
    r"\s*(?:\([^)]{0,8}\))?\s*(?:\d{1,2}\s*:\s*\d{2})?\s*[~∼]\s*"
    r"(?:[’'‘]\s*)?(?:(\d{2,4})\s*[.]\s*)?(\d{1,2})\s*[.]\s*(\d{1,2})"
)


def _rank_year(token: str) -> int | None:
    year = int(token) if len(token) == 4 else 2000 + int(token)
    return year if normalize.plausible_year(year) else None


def _rank_segment_period(segment: str) -> tuple[dt.date, dt.date] | None:
    """순위 하나의 접수 기간 조각(‘1순위’ 다음 ~ 다음 순위 앞) → (시작, 끝)."""
    text = re.sub(r"\s+", " ", segment or "").strip()
    first = _RANK_DATE.search(text)
    if not first:
        return None
    ranged = _RANK_RANGE.search(text)
    try:
        if ranged and ranged.start() == first.start():
            start_year = _rank_year(ranged.group(1))
            if start_year is None:
                return None
            start = dt.date(start_year, int(ranged.group(2)), int(ranged.group(3)))
            end_year = _rank_year(ranged.group(4)) if ranged.group(4) else start_year
            if end_year is None:
                return None
            end = dt.date(end_year, int(ranged.group(5)), int(ranged.group(6)))
            if not ranged.group(4) and end < start:
                end = dt.date(end_year + 1, int(ranged.group(5)), int(ranged.group(6)))
            return start, end
        year = _rank_year(first.group(1))
        if year is None:
            return None
        day = dt.date(year, int(first.group(2)), int(first.group(3)))
        return day, day
    except ValueError:
        return None


def _rank_apply_period(text: str) -> tuple[str | None, str | None]:
    """`1순위/2순위/3·4순위` 접수 패턴에서 가장 이른 시작·가장 늦은 끝을 뽑는다.

    한 묶음(마커 간격 500자 안)의 순위 날짜가 시간 순으로 늘어서고 한 달 안에 모여 있을 때만 쓴다 —
    세로로 풀린 표에서 날짜가 다른 칸에 붙어 순서가 어긋난 묶음은 버린다.
    """
    body = str(text or "")
    marks = list(_RANK_MARK.finditer(body))
    if len(marks) < 2:
        return None, None
    groups: list[list[re.Match[str]]] = []
    for mark in marks:
        if groups and mark.start() - groups[-1][-1].start() < 500:
            groups[-1].append(mark)
        else:
            groups.append([mark])
    for group in groups:
        if len(group) < 2:
            continue
        periods: list[tuple[dt.date, dt.date]] = []
        for index, mark in enumerate(group):
            end_pos = group[index + 1].start() if index + 1 < len(group) else min(len(body), mark.end() + 120)
            found = _rank_segment_period(body[mark.end() : end_pos])
            if found is None:
                break
            periods.append(found)
        else:
            starts = [period[0] for period in periods]
            ends = [period[1] for period in periods]
            if any(starts[i] > starts[i + 1] for i in range(len(starts) - 1)):
                continue
            if (max(ends) - min(starts)).days > 21:
                continue
            return min(starts).isoformat(), max(ends).isoformat()
    return None, None


def _apply_period(text: str, *, reference: str | None = None) -> tuple[str | None, str | None]:
    """SH 공고의 접수 기간 — 본문 → 순위별 접수 일정 → 모집일정 표 → 모집일정 블록 순으로 찾는다.

    2026-12-15 sh:314674: 공고문이 일정을 `26.12.14 26.12.14~26.12.15 26.12.16 ~ 개별안내`
    처럼 두 자리 연도로, 머리글과 다른 줄에 적어 접수 기간이 비었다(카드 '기간 확인',
    마감돼도 자동 종료 안 됨). `normalize.recruit_period_from_table` 이 두 자리 연도·
    모집일정 블록까지 읽는다.
    """
    start, end = normalize.parse_period(text)
    if end:
        return start, end
    start, end = _rank_apply_period(text)
    if end:
        return start, end
    return normalize.recruit_period_from_table(text, reference=reference or None)


def _body_slice(text: str, title: str) -> str:
    # 본문은 제목 다음부터 시작한다 — 제목이 두 번 나오면 두 번째부터
    first = text.find(title)
    start = text.find(title, first + 1) if first >= 0 else 0
    if start < 0:
        start = max(first, 0)
    piece = text[start: start + 8000]
    # '이전글/다음글' 아래는 다른 공고의 제목·발표일이다 — 모집 일정에 섞이면
    # 다른 공고 문장이 이 공고의 일정으로 읽힌다(2026-12-10 sh-314619).
    end = _BODY_END.search(piece)
    if end:
        piece = piece[: end.start()]
    return normalize.clean_lines_text(piece)


def _supply(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    match = re.search(r"공급호수\s*[:：]\s*([0-9,]+)\s*호", text)
    if match:
        out["모집호수"] = f"{match.group(1)}호"
    match = re.search(r"모집공고일\s*[:：]\s*([^\n]{6,30})", text)
    if match:
        out["공고일"] = normalize.clean(match.group(1))
    return out


def _schedule(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    patterns = (
        (r"인터넷\s*접수\s*[:：]?\s*([^\n]{6,60})", "접수"),
        (r"방문\s*접수\s*[:：]?\s*([^\n]{6,60})", "방문접수"),
        (r"서류심사\s*대상자\s*발표\s*[:：]?\s*([^\n]{6,60})", "서류심사발표"),
        (r"서류제출\s*기간\s*[:：]?\s*([^\n]{6,60})", "서류제출"),
        (r"당첨자\s*발표\s*[:：]?\s*([^\n]{6,60})", "당첨자발표"),
    )
    for pattern, key in patterns:
        match = re.search(pattern, text)
        if match:
            # 다른 일정 라벨이 값으로 들어온 줄(`서류심사 대상자 발표 : …`)은 일정이 아니다 (2026-12-12)
            if normalize.looks_like_schedule_label(match.group(1)):
                continue
            # 날짜가 없는 값(표 머리글 다음 줄의 다른 라벨)은 일정이 아니다 (2026-12-07)
            value = normalize.schedule_value(match.group(1))
            if value:
                out[key] = value
    return out


def _contact(text: str) -> str:
    match = re.search(r"(0\d{1,2}[-)\s]\d{3,4}[-\s]?\d{4})", text)
    if match:
        return f"SH {match.group(1)}"
    return ""


# 신청자격 문단을 끊는 다음 항목 표시 — `※ 상계장암지구는 …`, `○ 민법상 미성년자 …`
_SH_SCOPE_BREAK = re.compile(r"\n\s*(?:※|○|■|□|▪|▶|➜)")


def _eligibility_scope(text: str, *, window: int = 400) -> str:
    """SH 공고문의 신청자격 문단 — `신청자격`·`입주자격` 뒤 `입주자 모집 공고일 …` 문장의 창.

    2026-12-22:
      · sh:315160(미리내집) — 자격 문단의 `(예비)신혼부부`가 첫 머리글 창 밖(목차·머리말
        '입주대상자 확정을 목적으로…')에 있어 '무주택세대구성원'만 붙었다.
      · sh:315155(제52차 장기전세) — 우선공급 가점표의 '우선공급계층'을 '공급계층' 머리글로
        읽어 가점 항목인 수급자·차상위가 지원대상에 붙었다.

    창은 다음 항목 표시(※·○·■ …)가 시작되는 곳에서 멈춘다 — 미성년자 예외 안내
    (`③ … 한부모가족`) 같은 뒤 문단까지 대상 계층으로 삼지 않게.
    """
    parts: list[str] = []
    for match in re.finditer(r"(?:신청\s*자격|입주\s*자격)", text):
        head = text[match.start() : match.start() + 120]
        if not re.search(r"입주자\s*모집\s*공고일", head):
            continue
        segment = text[match.start() : match.start() + window]
        stop = _SH_SCOPE_BREAK.search(segment, 20)
        if stop:
            segment = segment[: stop.start()]
        parts.append(segment)
    return " ".join(parts)


def _target_text(text: str, title: str = "") -> str:
    """지원 대상 — 제목이 말한 유형 + 공고문 '입주대상자·신청자격' 칸 근처에서만 (2026-12-15).

    예전에는 본문 첫 6000자에 있는 계층 낱말을 모두 붙였다. SH 상세 페이지는 본문 앞이
    **사이트 전체 메뉴**라, `sh:314674`(청년 특화형 매입임대)에 메뉴의 "장애인 생산품"이,
    `sh:314144` 에 "무주택세대·1~2인가구·장애인·수급자"가 함께 붙었다.

    2026-12-22: 자격 문단(`신청자격 … 입주자 모집 공고일 …`)을 먼저 찾으면 그 창에서만 계층을
    읽는다 — 문단 밖 가점표·우선공급 표의 계층은 대상이 아니다. 자격 문단을 못 찾은 글은
    기존 `target_labels` 규칙 그대로 본다.
    """
    body = str(text or "")
    scope = _eligibility_scope(body)
    if scope:
        named = {label for label in TARGET_LABELS if label in str(title or "")}
        found = {label for label in TARGET_LABELS if _label_found(label, scope)}
        if _label_all_confirmed(TARGET_LABELS, body):
            found.add("무주택세대구성원")
        return ", ".join(label for label in TARGET_LABELS if label in named or label in found)
    return target_labels(text, labels=TARGET_LABELS, title=title)


def target_from_attachment(text: object, title: str = "") -> str:
    """공고문(첨부)의 자격 칸에서 읽은 대상 — 수집 뒤 첨부를 읽었을 때 다시 부른다."""
    return _target_text(str(text or ""), title)


def _complex_name(title: str) -> str:
    # 예전 정규식은 연도·회차 접두(`2026년 3차 `)를 반쪽만 먹고 백트래킹해 "차 행복주택"을 캡처했다
    # (2026-12-24 sh:315316). 이제 앞머리를 통째로 캡처한 뒤 연도·회차를 떼어 낸다.
    match = re.match(
        r"^(.{2,30}?(?:안심주택|행복주택|국민임대|영구임대|매입임대|전세임대|장기전세))", str(title or "")
    )
    return clean_complex_name(match.group(1)) if match else ""


# SH 게시판 본문 맨 앞에 늘 붙는 번호 달린 사이트 공통 유의사항 — 공고 내용이 아니라 요약 후보가 아니다.
#   1.토지지원리츠 사회주택은 서울주택도시개발공사가 직접 공급하는 주택이 아닙니다. …
#   6.본 게시글은 27. 1. 28. 일까지 게시될 예정입니다.
#   (2026-12-28 sh:315392·315262 — 첫 불릿이 요약·본문(content_html)으로 나갔다)
#   날짜(`2026.12.28.`)는 번호가 아니므로 점 다음이 숫자가 아닐 때만 불릿으로 본다.
_NUMBERED_NOTICE = re.compile(r"^\s*\d{1,2}\s*[.．]\s*(?=\D)")


def _summary(text: str, title: str) -> str:
    for line in clean_lines(text):
        if normalize.looks_like_script(line):
            continue
        # 면책·서비스 안내 문장은 요약이 아니다 (2026-12-10)
        if normalize.is_boilerplate_summary(line) or normalize.is_filename_line(line):
            continue
        # 번호 붙은 유의사항 불릿(`1.토지지원리츠 … 아닙니다.`)은 건너뛴다 (2026-12-28)
        if _NUMBERED_NOTICE.match(line):
            continue
        if 20 <= len(line) <= 160 and line != title and any(word in line for word in ("모집", "공급", "신청")):
            return line
    return ""


def _collect_text(detail: Detail) -> str:
    return "\n".join(f"{k} : {v}" for k, v in {**detail.supply, **detail.schedule}.items())


def build(*, timeout: float = 40, with_text: bool = True, limit: int | None = None) -> list[NormalizedProgram]:
    source = ShSource(timeout=timeout)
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
                # 공고문이 본문보다 정확하다 — 금액·기간·대상을 한 번 더 맞춘다
                deposit, rent = normalize.rent_money(text)
                if deposit[0]:
                    program.deposit_min, program.deposit_max = deposit
                if rent[0]:
                    program.rent_min, program.rent_max = rent
                program.amount = fill_amount(
                    (program.deposit_min, program.deposit_max), (program.rent_min, program.rent_max)
                )
                if not (program.apply_start and program.apply_end):
                    start, end = _apply_period(text, reference=program.apply_end or program.deadline or program.posted_at)
                    program.apply_start = program.apply_start or start
                    program.apply_end = program.apply_end or end
                    program.deadline = program.deadline or end
                target = target_from_attachment(text, program.name)
                if target:
                    program.target = target
        out.append(program)
    return out
