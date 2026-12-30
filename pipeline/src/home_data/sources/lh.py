"""LH — LH청약플러스 임대주택 공고문.

확인일 2026-11-30 (목록 200 · 상세 200 · 첨부 JSON · PDF 625KB 텍스트 50,266자).

* 목록  https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancList.do?mi=1026
        서버가 그린 표(번호·유형·공고명·지역·첨부·게시일·마감일·상태·조회수).
        공고명 링크의 data-id1(panId)·data-id2(ccrCnntSysDsCd)·data-id3(uppAisTpCd)·data-id4(aisTpCd)를 쓴다.
* 상세  .../selectWrtancInfo.do?panId={panId}&ccrCnntSysDsCd={03}&uppAisTpCd={06}&aisTpCd={10}&mi=1026
        공급정보(소재지·전용면적·세대수·난방·입주예정월), 공급일정(접수·서류접수·당첨자발표·계약),
        접수처(전화 1600-1004)가 본문에 그대로 있다.
* 첨부  POST .../wrtFileDownl.do (uppAisTpCd1·aisTpCd1·ccrCnntSysDsCd1·lsSst1·panId1)
        → JSON 배열(cmnAhflSn·cmnAhflNm·slPanAhflDsCdNm)
        파일  GET /lhapply/lhFile.do?fileid={cmnAhflSn}

공공데이터포털의 분양임대공고문 API(15058530)는 목록(유형·지역·상태·상세URL)만 준다 —
첨부가 없어 본문을 뽑을 수 없다. 그래서 실제 수집은 청약플러스 화면을 쓰고,
공공데이터포털 API 교차 확인(`lh_api`)은 계획만 있고 아직 구현되지 않았다.
"""

from __future__ import annotations

import datetime as dt
import html as html_lib
import json
import re
import time
import urllib.parse

from .. import http, normalize
from ..models import NormalizedProgram
from .base import (
    Attachment,
    Detail,
    ListEntry,
    clean_complex_name,
    extract_attachments,
    fill_amount,
    is_attachment_name,
    is_result_notice,
    target_labels,
)

BASE = "https://apply.lh.or.kr"
LIST_PATH = "/lhapply/apply/wt/wrtanc/selectWrtancList.do"
INFO_PATH = "/lhapply/apply/wt/wrtanc/selectWrtancInfo.do"
FILES_PATH = "/lhapply/wt/wrtanc/wrtFileDownl.do"  # 목록·상세와 달리 /apply 가 없다
FILE_PATH = "/lhapply/lhFile.do"
API_URL = "https://apis.data.go.kr/B552555/lhLeaseNoticeInfo1/lhLeaseNoticeInfo1"

_TR = re.compile(r"<tr\b[^>]*>(.*?)</tr>", re.DOTALL | re.IGNORECASE)
_TD = re.compile(r"<td\b[^>]*>(.*?)</td>", re.DOTALL | re.IGNORECASE)
_LINK = re.compile(r"<a\b(?P<attrs>[^>]*class=\"[^\"]*wrtancInfoBtn[^\"]*\"[^>]*)>(?P<body>.*?)</a>", re.DOTALL | re.IGNORECASE)
_DATA = re.compile(r"data-id(\d)=\"([^\"]*)\"")
_EM = re.compile(r"<em\b[^>]*>.*?</em>", re.DOTALL | re.IGNORECASE)
_DATE_TD = re.compile(r"20\d{2}\s*[.\-/]\s*\d{1,2}\s*[.\-/]\s*\d{1,2}\.?")
_TAG = re.compile(r"<[^>]+>")


def _text(value: str) -> str:
    return normalize.clean(html_lib.unescape(_TAG.sub(" ", _EM.sub(" ", value or ""))))


class LhSource:
    code = "lh"
    agency = "LH"
    label = "LH청약플러스 임대주택 공고"
    # LH 는 같은 IP 의 반복 요청을 잠시 막는다("반복된 요청으로 차단되었습니다").
    # 요청 사이를 띄우고, 막히면 더 기다렸다 다시 보낸다.
    min_interval = 2.0
    block_wait = 20.0
    attempts = 3

    def __init__(self, *, timeout: float = 40, min_interval: float | None = None) -> None:
        self.timeout = timeout
        if min_interval is not None:
            self.min_interval = min_interval
        self._last_call = 0.0

    def _wait(self) -> None:
        gap = time.monotonic() - self._last_call
        if gap < self.min_interval:
            time.sleep(self.min_interval - gap)
        self._last_call = time.monotonic()

    # ── 목록 ────────────────────────────────────────────────
    def list(self, *, size: int = 50, page: int = 1) -> list[ListEntry]:
        url = BASE + LIST_PATH
        params = {
            "mi": "1026", "uppAisTpCd": "06", "srchUppAisTpCd": "061339",
            "currPage": page, "listCo": size, "srchY": "N",
        }
        self._wait()
        html = http.get_text(url, params, timeout=self.timeout)
        entries: list[ListEntry] = []
        for row in _TR.findall(html):
            link = _LINK.search(row)
            if not link:
                continue
            data = dict(_DATA.findall(link.group("attrs")))
            pan_id = data.get("1", "")
            if not pan_id:
                continue
            tds = [_text(td) for td in _TD.findall(row)]
            title = _text(link.group("body"))
            # 상가 분양·개찰결과·채용 같은 비주거 공고는 상세를 받지 않고 목록에서 거른다.
            # (모집공고 모양까지 따지지 않는다 — "충북혁신클러스터 통합공공임대(일자리연계형 지원주택)"
            #  처럼 "모집" 없는 정상 공고가 있어서다. 주거 표시가 있으면 그대로 둔다)
            # 당첨자 발표·명단·매각처럼 신청할 글이 아닌 공고도 여기서 뺀다 (2026-12-08 점검)
            if not title or normalize.is_non_residential(title) or is_result_notice(title):
                continue
            # 날짜 칸만 (제목 안의 '(2026.11.30)' 을 게시일로 착각하지 않게)
            dates = [normalize.ymd(td) for td in tds if _DATE_TD.fullmatch(td)]
            status = next((td for td in tds if td in ("공고중", "접수중", "정정공고중", "접수마감", "마감")), "")
            views = next((int(td.replace(",", "")) for td in reversed(tds) if td.replace(",", "").isdigit()), 0)
            entries.append(
                ListEntry(
                    source_id=pan_id,
                    title=title,
                    url=self.detail_url(pan_id, data),
                    posted_at=dates[0] if dates else None,
                    deadline=dates[1] if len(dates) > 1 else None,
                    region_raw=tds[3] if len(tds) > 3 else "",
                    category_raw=tds[1] if len(tds) > 1 else "",
                    status_raw=status,
                    views=views,
                    extra={
                        "ccrCnntSysDsCd": data.get("2", "03"),
                        "uppAisTpCd": data.get("3", "06"),
                        "aisTpCd": data.get("4", ""),
                    },
                )
            )
        return entries

    @staticmethod
    def detail_url(pan_id: str, data: dict[str, str]) -> str:
        query = urllib.parse.urlencode(
            {
                "panId": pan_id,
                "ccrCnntSysDsCd": data.get("2", "03"),
                "uppAisTpCd": data.get("3", "06"),
                "aisTpCd": data.get("4", ""),
                "mi": "1026",
            }
        )
        return f"{BASE}{INFO_PATH}?{query}"

    # ── 상세 ────────────────────────────────────────────────
    def detail(self, entry: ListEntry) -> Detail:
        self._wait()
        html = http.get_text(entry.url, timeout=self.timeout)
        body = normalize.html_to_text(html)
        supply = _supply(body)
        schedule = _schedule(body)
        contact = _contact(body)
        attachments = self._files(entry)
        return Detail(
            title=entry.title,
            posted_at=entry.posted_at,
            body_text=_body_slice(body),
            attachments=attachments,
            supply=supply,
            schedule=schedule,
            contact=contact,
            extra={"type_label": _field(body, "유형")},
            referer=entry.url,
        )

    def _files(self, entry: ListEntry) -> list[Attachment]:
        data = {
            "uppAisTpCd1": entry.extra.get("uppAisTpCd", "06"),
            "aisTpCd1": entry.extra.get("aisTpCd", ""),
            "ccrCnntSysDsCd1": entry.extra.get("ccrCnntSysDsCd", "03"),
            "lsSst1": "",
            "panId1": entry.source_id,
        }
        # 첨부 목록은 POST 폼으로만 준다 (get_text 는 GET 전용이라 _post 를 따로 둔다)
        payload = ""
        for attempt in range(self.attempts):
            self._wait()
            payload = _post(BASE + FILES_PATH, data, timeout=self.timeout)
            if payload.strip().startswith("[") or payload.strip().startswith("{"):
                break
            # 오류 페이지(차단·일시 장애) — 잠시 기다렸다 다시
            time.sleep(self.block_wait * (attempt + 1))
        try:
            rows = json.loads(payload)
        except json.JSONDecodeError:
            return []
        out: list[Attachment] = []
        for row in rows if isinstance(rows, list) else []:
            name = str(row.get("cmnAhflNm") or "").strip()
            sn = row.get("cmnAhflSn")
            if not name or not sn or not is_attachment_name(name):
                continue
            out.append(Attachment(name=name, url=f"{BASE}{FILE_PATH}?fileid={sn}"))
        return out

    # ── 표준 모델로 ─────────────────────────────────────────
    def to_program(self, entry: ListEntry, detail: Detail) -> NormalizedProgram:
        text = detail.body_text + "\n" + _collect_text(detail)
        region, district = _region(entry, detail)
        category = normalize.classify(entry.title, text, default=entry.category_raw)
        start, end = normalize.parse_period(text)
        deadline = entry.deadline or normalize.parse_deadline(text) or end
        # 목록이 이미 '접수마감'이라고 적었으면 끝을 마감일로 고정한다 — 본문에서 더 늦은 날짜
        # (서류 제출 기간 등)를 잡아 마감된 공고가 신청 가능으로 보이는 일을 막는다
        if entry.status_raw in ("접수마감", "마감") and deadline:
            end = deadline
        deposit, rent = normalize.rent_money(text)
        contact = detail.contact or "LH콜센터 1600-1004"
        # 상세 표의 `계약기간` 이 임대차 기간이면 일정에서 빼낸다(2026-12-30 lh:…1232) — 모집 일정으로
        # 보이면 50년 공공임대가 "1년 계약"으로 읽힌다. 값은 버리지 않고 extra.supply 에 남긴다.
        schedule = dict(detail.schedule)
        supply = dict(detail.supply)
        lease_period = schedule.pop("임대차계약기간", "")
        if lease_period:
            supply["임대차계약기간"] = lease_period
        programs_text = _target_text(text, entry.title)
        amount = fill_amount(deposit, rent)
        summary = _summary(text, entry.title) or normalize.card_summary(
            amount=amount, target=programs_text, end=end or deadline, category=category
        )
        return NormalizedProgram(
            source=self.code,
            source_id=entry.source_id,
            name=entry.title,
            url=entry.url,
            category=category,
            subcategory=entry.category_raw,
            region=region,
            district=district,
            provider="LH",
            agency=self.agency,
            complex_name=detail.supply.get("단지", "") or _complex_name(entry.title),
            contact=contact,
            target=programs_text,
            amount=amount,
            summary=summary,
            # 공고문(첨부)까지 본 값은 pipeline._refresh_money 가 한 번 더 맞춘다
            apply_method=apply_method(detail.body_text),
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
            extra={"supply": supply, "schedule": schedule, "status_label": entry.status_raw},
        )


# LH 는 AJAX 요청만 받는다(X-Requested-With). 같은 요청이라도 어떤 헤더 묶음에서는
# 오류 페이지를 돌려주는 경우가 있어, 브라우저에 가까운 묶음부터 차례로 시도한다.
_POST_PROFILES = (
    {"User-Agent": "Mozilla/5.0", "Accept": "*/*", "X-Requested-With": "XMLHttpRequest"},
    {**http.DEFAULT_HEADERS, "X-Requested-With": "XMLHttpRequest"},
    {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
     "Accept": "application/json, text/javascript, */*; q=0.01", "X-Requested-With": "XMLHttpRequest"},
)


def _post(url: str, data: dict[str, str], *, timeout: float) -> str:
    import urllib.request

    body = urllib.parse.urlencode(data).encode()
    last = ""
    for profile in _POST_PROFILES:
        request = urllib.request.Request(
            url,
            data=body,
            headers={**profile, "Content-Type": "application/x-www-form-urlencoded"},
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                text = response.read().decode(response.headers.get_content_charset() or "utf-8", errors="replace")
        except Exception:  # noqa: BLE001 — 다음 묶음으로
            continue
        if text.lstrip().startswith(("[", "{")):
            return text
        last = text
    return last


def _field(text: str, label: str) -> str:
    match = re.search(re.escape(label) + r"\s*[:：]?\s*([^\n]{1,40})", text)
    if not match:
        return ""
    value = normalize.clean(match.group(1))
    # 라벨 뒤가 비어 있고 다음 줄이 스크립트인 경우가 있다 — 코드 조각을 값으로 쓰지 않는다
    return "" if normalize.looks_like_script(value) else value


# 입주예정월 값으로 볼 수 있는 모양 — 라벨 뒤가 비어 있을 때 다음 줄 글자(이미지 안내 등)를
# 값으로 집어 오지 않게 한다. 실제 사례: "입주예정월 : " 뒤에 "단지 관련 이미지 정보"
_MOVE_IN_VALUE = re.compile(r"(20\d{2}|\d{1,2}\s*월|미정|상시|추후)")
# 칸이 비어 있을 때 다음 줄의 **다른 라벨**이 값으로 들어온다 — 난방에 "입주예정월 : 2020.02" 가 들어왔다
_LABEL_VALUE = re.compile(r"^(?:지구명|소재지|전용면적(?:\(㎡\))?|총\s*세대수|난방방식|입주예정월)\s*[:：]")


def _supply(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for label, key in (
        ("소재지", "소재지"), ("전용면적(㎡)", "전용면적"), ("총 세대수", "세대수"),
        ("난방방식", "난방"), ("입주예정월", "입주예정"),
    ):
        value = _field(text, label)
        if not value or _LABEL_VALUE.match(value):
            continue
        if key == "입주예정" and not (_MOVE_IN_VALUE.search(value) and normalize.plausible_move_in(value)):
            continue
        out[key] = value
    first_place = text.find("소재지")
    if first_place >= 0:
        tail = normalize.clean(text[first_place:first_place + 120])
        out["소재지"] = out.get("소재지") or tail
    return out


def _starts_after_announcement(start: str, announced: str | None) -> bool:
    """계약 시작일이 `당첨자발표일 + 1일` 인가 — 임대차 계약기간(당첨 다음 날부터 1년)을 가리는 단서."""
    days = normalize.all_dates(announced or "")
    if not days:
        return False
    try:
        return dt.date.fromisoformat(start) == dt.date.fromisoformat(days[-1]) + dt.timedelta(days=1)
    except ValueError:
        return False


def _schedule(text: str) -> dict[str, str]:
    """공급일정 표 — 칸 이름과 값이 같은 줄에 있는 것만 읽는다.

    2026-12-12: `접수기간` 칸이 비어 있는 공고(서울 4차 신혼·신생아·청년 매입임대)에서
    다음 줄의 `서류제출대상자 발표일 : 2026.12.18` 이 접수 기간으로 들어가, 같은 화면의
    `접수 마감 2026-12-16`·한눈에 보기의 접수 12.14~16 과 어긋났다. `normalize.schedule_cell` 이
    줄을 넘지 않고, `서류` 뒤의 `접수기간`(서류 제출 기간)도 접수로 읽지 않는다.
    """
    out: dict[str, str] = {}
    patterns = (
        (("접수기간",), "접수", ("서류",)),
        (("서류제출대상자 발표일", "서류제출대상자발표일", "서류심사대상자 발표일", "서류심사대상자 발표"), "서류제출대상자발표", ()),
        (("서류접수기간", "서류제출기간"), "서류제출", ()),
        (("당첨자발표일",), "당첨자발표", ()),
        (("계약기간",), "계약", ()),
    )
    for labels, key, blocked in patterns:
        if key in out:
            continue
        if key == "계약":
            # 2026-12-20 lh:…1166 — 상세의 `계약기간 : 2027.01.26 ~ 2030.12.31` 은 모집 일정의 계약 체결
            #   기간이 아니라 집주인-LH 임대차 계약기간이다(다음 줄 `임대기간 2년`). 여러 해에 걸친 기간은
            #   일정으로 쓰지 않는다.
            # 2026-12-30 lh:…1232 — `계약기간 : 2027.03.16 ~ 2028.03.15`(364일)는 `당첨자발표일 2027.03.15`
            #   **다음 날부터 1년**이라 임대차 기간(50년 공공임대의 1년 갱신)이다. 모집 일정으로 보이면
            #   "계약이 1년짜리"로 읽힌다 — 일정에서 빼고 `임대차계약기간` 으로 따로 남긴다(to_program 이 옮긴다).
            raw = re.search(r"계약기간[ \t]*[:：][ \t]*([^\n]{0,60})", text)
            days = normalize.all_dates(raw.group(1)) if raw else []
            if len(days) >= 2:
                try:
                    span = (dt.date.fromisoformat(days[-1]) - dt.date.fromisoformat(days[0])).days
                except ValueError:
                    span = 0
                if span > 366:
                    continue
                if span >= 300 and _starts_after_announcement(days[0], out.get("당첨자발표")):
                    out["임대차계약기간"] = f"{days[0].replace('-', '.')} ~ {days[-1].replace('-', '.')}"
                    continue
        for label in labels:
            value = normalize.schedule_cell(text, label, blocked_before=blocked)
            # 날짜가 없는 값(다음 줄 라벨·`~`)은 일정이 아니다 (2026-12-07)
            if value and value != "~":
                out[key] = value
                break
    # LH 일정 표도 서류접수기간 시작일을 발표일로 적는다 — lh:…1210 `2027.01.12~01.15`
    # (발표일 01.12, 공고문·FAQ 는 `‘27.01.13.~01.15.`). 발표 전에 서류를 받을 수는 없다.
    if "서류제출" in out and "서류제출대상자발표" in out:
        out["서류제출"] = normalize.after_announcement(out["서류제출"], out["서류제출대상자발표"])
    return out


_PREFIX = re.compile(r"^\s*[\[\(（【]\s*([^\]\)）】]{1,20}?)\s*[\]\)）】]")
_TONGHAP_PLACE = re.compile(re.escape(normalize.TONGHAP_ALIAS) + r"\s*([가-힣]{1,6}?(?:시|군|구))?")


def _region(entry: ListEntry, detail: Detail) -> tuple[str, str]:
    """지역 — 목록의 지역 칸이 '전국'인데 제목에 지역본부가 붙은 공고를 살린다 (2026-12-10).

    LH 목록은 `[광주전남지역본부] 고령자 매입임대주택 …` 같은 글의 지역 칸을 **전국**으로 준다.
    그래서 지역 필터에서 `광주`로 찾으면 빠졌다. 제목 앞머리의 지역명을 보고,
    두 지역이 붙은 이름(`광주전남`)은 공고문·첨부의 사업 대상 지역으로 가른다 — 모르면 전국 유지.

    2026-12-11: 지역 칸이 `전남광주통합특별시` 하나뿐이면(시군구 없음) 지금은 광주로 굳는다.
    그런 글은 상세의 소재지로 가른다 — 영암남풍(`…1181`)이 `광주 영암군`으로 나갔다.

    2026-12-16: 지역 칸이 '전국'이고 제목에 지역본부 접두어도 없는 글은 **제목·소재지의 시군구**로
    가린다 — `lh:…1213`(경기도 김포시 여기家)이 `전국`으로 나가 지역 필터에서 빠졌다.
    """
    sido, district = normalize.normalize_region(entry.region_raw)
    if sido != "전국":
        if district or normalize.clean(entry.region_raw) != normalize.TONGHAP_ALIAS:
            return sido, district
        place = normalize.normalize_region((detail.supply or {}).get("소재지", ""))
        if place[0] not in ("", "전국"):
            # 소재지 전체("영암군 영암읍 잠곡동길 81")가 아니라 시군구 이름만 남긴다
            name = re.match(r"^([가-힣]{2,6}?(?:시|군|구))", normalize.clean(place[1]))
            return place[0], name.group(1) if name else place[1]
        return sido, district
    found = _region_from_prefix(entry.title, _region_evidence(detail))
    if found:
        return found, ""
    # 제목의 "(경기도 김포시)" · 공급정보 소재지 — 시도 이름 뒤에 시·군·구가 있을 때만 믿는다
    place = _place_in_text(entry.title) or _place_in_text((detail.supply or {}).get("소재지", ""))
    if place:
        return place
    return sido, district


# 시도 이름 바로 뒤에 시·군·구가 오는 표기만 지역 근거로 본다 — "서울 거주자" 같은 문장은 아니다
_PLACE_AFTER_SIDO = re.compile(
    "(?:"
    + "|".join(
        re.escape(alias)
        for alias, _ in sorted(
            ((alias, short) for short, aliases in normalize.SIDO_ALIASES.items() for alias in aliases),
            key=lambda pair: -len(pair[0]),
        )
    )
    + r")\s*([가-힣]{2,6}?[시군구])"
)


def _place_in_text(text: object) -> tuple[str, str] | None:
    """글 속의 '경기도 김포시' → (경기, 김포시). **괄호 안**이나 **글 첫머리**의 표기만 근거로 쓴다.

    본문 어디에나 나오는 '서울' 같은 낱말로 전국 공고를 지역 공고로 바꾸지 않게 한다.
    시도 이름만 있고 시·군·구가 없는 표기("서울 거주자")도 근거가 아니다.
    """
    body = normalize.clean(text)
    if not body:
        return None
    for piece in [*_BRACKETED.findall(body), body[:30]]:
        for match in _PLACE_AFTER_SIDO.finditer(piece):
            sido, district = normalize.normalize_region(match.group(0))
            if sido != "전국":
                return sido, district
    return None


_BRACKETED = re.compile(r"[\(（\[【]([^\)）\]】]{1,80})[\)）\]】]")


def _region_evidence(detail: Detail) -> str:
    """지역을 가릴 때 보는 글 — 상세 본문 전체와 첨부 파일 이름.

    파일 이름에 `전남광주통합특별시광산구` 처럼 시군구가 붙어 오는 일이 많다(1127 고령자 매입임대).
    """
    names = " ".join(f" {a.name}" for a in getattr(detail, "attachments", []) or [])
    return f"{detail.body_text}{names}"


def _region_from_prefix(title: str, evidence: str) -> str | None:
    match = _PREFIX.match(title or "")
    if not match:
        return None
    inside = match.group(1)
    named = [short for short, aliases in normalize.SIDO_ALIASES.items() if any(a in inside for a in aliases)]
    named = list(dict.fromkeys(named))
    if len(named) == 1:
        return named[0]
    if len(named) > 1:
        sidos = _sidos_in_text(evidence, named)
        if len(sidos) == 1:
            return next(iter(sidos))
    return None


def _sidos_in_text(text: str, candidates: list[str]) -> set[str]:
    found: set[str] = set()
    # `전남광주통합특별시광산구` 처럼 시군구가 붙은 표기는 시군구로 소속을 가른다
    for match in _TONGHAP_PLACE.finditer(text or ""):
        sido, _ = normalize.normalize_region(match.group(0))
        if sido in candidates:
            found.add(sido)
    # `광주광역시 북구 …` 처럼 시도 전체 이름이 있으면 그것도 근거다(짧은 이름만 있는 경우는 빼고)
    for name in candidates:
        for alias in normalize.SIDO_ALIASES.get(name, ()):
            if len(alias) >= 3 and alias in (text or ""):
                found.add(name)
                break
    return found


# 공고 대상 계층 낱말 — 제목·자격 칸의 표기 순서대로
#   2026-12-17 점검: `신생아`(신혼·신생아 매입임대) · `유자녀`(유자녀 혼인가구) · `청년창업인`(창업지원주택)이
#   목록에 없어 `lh:…1202`(신혼·신생아Ⅰ)는 "신혼부부"만, `lh:…1210`(광주첨단 창업인)은 "고령자"만 달았다.
TARGET_LABELS = (
    "대학생", "청년", "청년창업인", "신혼부부", "신생아", "유자녀", "한부모가족",
    "주거급여수급자", "고령자", "일반", "무주택세대구성원",
)

# 접수처를 가리지 않고 읽을 때 쓰는 기본값 — 공고문에 다른 접수처가 없을 때만 쓴다
DEFAULT_APPLY_METHOD = "LH청약플러스 온라인 접수(또는 모바일 앱)"
# 현장 접수만 하는 공고의 접수장소 — 공공임대 현장 접수는 이 세 곳에서 받는다
_ONSITE_PLACES = ("행정복지센터", "주민센터", "주민자치센터", "관리사무소", "주거행복지원센터")
# 메일 주소 — 이메일 접수 공고의 접수처
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
# 우편 **접수** 문장 — "입주 신청은 우편접수만 가능합니다. (온라인 및 방문접수 불가)".
# '우편 제출'(서류 제출)은 접수 방법이 아니므로 넣지 않는다.
_POSTAL = re.compile(r"우편\s*(?:으로\s*)?(?:접수|신청)")
# 2026-12-21: `lh:…1105`(서울 고령자 매입임대)는 "서류접수는 방문접수로만 받으며"·"신청접수 및 입주자
# 선정 : 주민등록지 행정복지센터"처럼 현장 접수만 받는데, '현장접수만'이라는 문구가 없어 온라인 기본값으로
# 나갔다. '방문접수로만'·'방문 신청만' 꼴도 현장 접수만 받는다는 뜻으로 읽는다.
_ONSITE_ONLY = re.compile(
    r"현장\s*접수\s*만|방문\s*접수\s*만|현장\s*방문\s*접수\s*만|"
    r"방문\s*접수\s*로\s*만|방문\s*접수\s*밖에|"
    r"현장\s*방문\s*신청\s*만|방문\s*신청\s*만|방문\s*신청\s*로\s*만"
)
# 현장 접수처 이름 — 접수 장소 라벨이 없어도 '방문접수로만'일 때 본문에서 찾을 이름
#   행정복지센터·주민센터를 먼저 본다 — 대단지 관리사무소는 공과금·청소 안내에 흔히 나온다(1105)
_ONSITE_PUBLIC = re.compile(r"(?:주민등록지\s*)?(?:행정복지센터|주민센터|주민자치센터)")
_ONSITE_MENTION = re.compile(
    r"(?:주민등록지\s*)?(?:행정복지센터|주민센터|주민자치센터|관리사무소|주거행복지원센터)"
)
# 2026-12-18: 공고문에는 '등기우편 접수'(서류 제출)·'현장 방문 접수 또는 우편 접수'(MyMy 안내)처럼
# 우편이라는 말이 신청 방법과 무관하게 늘 나온다. 신청 자체를 우편으로만 받는다고 밝힌 문장만 읽는다.
#   lh:…1213 "입주 신청은 우편접수만 가능합니다"   → 우편 접수
#   lh:…1200·1220·1211·1215·1178 "등기우편 접수" → 온라인 접수 기본값
_POSTAL_ONLY = re.compile(
    r"(?<!등기)(?<!등기 )우편\s*(?:으로\s*)?(?:접수|신청)\s*(?:만|밖에|외에는)"
    r"|(?<!등기)(?<!등기 )우편\s*(?:으로\s*)?만\s*(?:접수|신청)"
    r"|(?<!등기)(?<!등기 )우편\s*으로\s*신청"
    r"|(?:입주\s*)?(?:청약\s*)?신청은\s*우편"
)
# 온라인 청약을 운영한다는 안내 — 첨부 공고문에서 확인되면 빈 값으로 끝내지 않고 온라인 기본값을 돌려
# 게시판 본문에서 남은 '우편 접수'를 덮는다 (2026-12-24 lh:…1185·1167).
#   '인터넷 접수'(서류 제출)·'등기우편 접수'만 있는 서류 제출 안내는 청약 문구가 아니라 여기에 걸지 않는다.
_ONLINE = re.compile(
    r"LH\s*청약\s*플러스|청약\s*플러스"
    r"|(?:인터넷|PC|모바일)[^\n]{0,20}청약\s*(?:신청|접수)"
    r"|청약\s*(?:신청|접수)[^\n]{0,20}(?:인터넷|모바일)"
    r"|인터넷\s*(?:및|이나|·|/)\s*모바일\s*(?:신청|청약|접수)"
)
# 우편 접수처 주소 — "- 주소 : 서울시 양천구 목동로1길 24 사회복지법인 프리웰"
_POSTAL_ADDRESS = re.compile(r"주소\s*[:：]\s*([^\n]{4,80})")
# 현장 접수가 제한 대상만인 문구 — "장애인 및 65세 이상의 고령자 등 온라인 접수가 어려우신 분에 한하여 현장접수"
#   2026-12-29 lh:…1241: 이 문구와 함께 `현장 신청접수 장소`가 있어도 현장 접수만 받는 공고가 아니다 —
#   인터넷(LH청약플러스)이 주 접수 경로이고 현장 접수는 장애인·고령자 등만이다.
_ONSITE_LIMITED = re.compile(
    r"(?:인터넷|온라인)[^.\n]{0,12}어려[^.\n]{0,20}(?:분|경우)[^.\n]{0,12}(?:한하여|한|만)\s*현장"
    r"|(?:장애인|고령자|65세)[^.\n]{0,30}(?:만|한하여)[^.\n]{0,20}현장\s*(?:접수|신청|방문)"
)


def apply_method(text: str, *, default: str = DEFAULT_APPLY_METHOD) -> str:
    """신청 방법 — 본문·공고문에 접수처가 있으면 그 값을 먼저 본다 (2026-12-10, 2026-12-16).

    모든 LH 글에 `LH청약플러스 온라인 접수`를 붙였더니, 현장 접수만 받는 공고(충주연수2·김제하동)에도
    온라인 접수라고 적혔다. '현장접수만'·현장 접수장소가 확인되면 그쪽을 쓴다.

    2026-12-16: 우편·이메일만 받는 공고(lh:…1213 김포 여기家 — "입주 신청은 우편접수만 가능합니다.
    (온라인 및 방문접수 불가)")에도 온라인 접수라고 적혔다. 접수처를 가리지 않고 읽는다.

    2026-12-18: 그때 `우편접수`라는 낱말만 보고 모든 '등기우편 접수'(서류 제출)·'현장 방문 접수
    또는 우편 접수'(MyMy 안내) 문장을 신청 방법으로 잡았다 — 오늘 공개 4건과 어제 3건이
    "우편 접수"로 나갔다. 신청 자체를 우편으로만 받는다는 문장(`_POSTAL_ONLY`)만 근거로 쓴다.

    default : 근거를 못 찾았을 때 돌려줄 값. 첨부 공고문으로 다시 볼 때는 `""` 를 준다.
    """
    body = normalize.clean(text)
    if not body:
        return default
    email = _email_place(body)
    if email:
        return f"이메일 접수 — {email}"
    if _POSTAL_ONLY.search(body):
        address = _POSTAL_ADDRESS.search(body)
        # 주소 뒤에 다음 항목(■ 공급일정 …)이 이어 붙는다 — 주소까지만 쓴다
        place = re.split(r"\s*[■□◽•※|]\s*", normalize.clean(address.group(1)))[0].strip() if address else ""
        return f"우편 접수 — {place[:40]}" if place else "우편 접수"
    place = _onsite_place(body)
    # "현장신청만 가능한 경우에는 …" 는 LH 상세페이지 템플릿 문장이다 — 사실이 아니므로 빼고 본다.
    # 공고 고유의 '현장접수만'·'현장방문 접수만'·'방문접수로만'만 신호로 쓴다(2026-12-10·12-21).
    # 2026-12-18: 만 없이 '현장 방문 접수'까지 잡았더니 MyMy 안내문 "…현장 방문 접수 또는 우편
    # 접수를 이용해 주세요"가 현장 접수로 읽혔다(lh:…1215) — '만'·'로만'이 붙은 문장만 신호로 쓴다.
    only_on_site = _ONSITE_ONLY.search(body)
    # 2026-12-22 lh:…1233(충주 국민(매입)임대): 접수처 표(`단지명 | … | 접수처`)·`신청장소` 표에
    # 적힌 단지·동·호를 먼저 쓴다 — 본문의 '행정복지센터'는 임신진단서 발급처였다.
    site_places = _onsite_site_places(body) if (only_on_site or _ONSITE_SIGNAL.search(body)) else []
    if site_places:
        place = " · ".join(site_places)
    if only_on_site and not place:
        # 접수 장소 라벨이 없는 공고문 — 본문에 적힌 현장 접수처 이름을 찾는다 (1105: 주민등록지 행정복지센터)
        mention = _ONSITE_PUBLIC.search(body) or _ONSITE_MENTION.search(body)
        if mention:
            place = normalize.clean(mention.group(0))
    if only_on_site:
        return f"현장 접수 — {place}" if place else "현장 접수"
    if _ONLINE.search(body) and _ONSITE_LIMITED.search(body):
        # 2026-12-29 lh:…1241 — 인터넷 접수가 기본이고 현장 접수는 장애인·65세 이상 등만 받는다.
        #   현장 접수 장소가 있다는 이유로 주 접수 경로(인터넷 LH청약플러스)를 덮지 않는다.
        base = default or DEFAULT_APPLY_METHOD
        note = _limited_onsite_note(body, place)
        return f"{base} — {note}" if note else base
    if place and (site_places or any(word in place for word in _ONSITE_PLACES)):
        return f"현장 접수 — {place}"
    if _ONLINE.search(body):
        # 첨부 공고문에서 온라인 청약을 확인했으면 빈 값으로 끝내지 않는다 — default="" 로 불리는
        # pipeline._refresh_money 가 저장된 '우편 접수'를 온라인 문구로 덮게 (2026-12-24 lh:…1185·1167)
        return default or DEFAULT_APPLY_METHOD
    return default


# 접수처 표·문단의 표시 — 이 근처에서 단지·동·호를 찾는다
_ONSITE_SIGNAL = re.compile(r"현장\s*(?:접수|방문)|방문\s*접수")
_ONSITE_SITE_MARK = re.compile(r"접수처|신청장소|현장\s*방문\s*신청\s*장소|접수\s*장소\s*[:：]")
# `충주더푸른리버뷰 101동 215호` — 공고문 표에서 단지 이름 바로 뒤에 동·호가 붙는다
_ONSITE_SITE_UNIT = re.compile(r"([가-힣][가-힣A-Za-z0-9]{1,19})\s*(\d{1,3}\s*동)\s*(\d{1,4}\s*호)")


def _onsite_site_places(text: str) -> list[str]:
    """접수처·신청장소 표에 적힌 현장 접수처(`단지 101동 215호`) — 없으면 빈 목록."""
    out: list[str] = []
    for mark in _ONSITE_SITE_MARK.finditer(text):
        window = text[mark.end() : mark.end() + 800]
        for match in _ONSITE_SITE_UNIT.finditer(window):
            name = normalize.clean(match.group(1))
            place = f"{name} {normalize.clean(match.group(2))} {normalize.clean(match.group(3))}"
            if place not in out:
                out.append(place)
    return out


def _email_place(text: str) -> str:
    """이메일 접수 공고의 메일 주소 — '이메일·메일' 낱말 근처의 주소만."""
    for match in _EMAIL.finditer(text):
        around = text[max(0, match.start() - 40) : match.start()]
        if "이메일" in around or "메일" in around or "e-mail" in around.lower():
            return match.group(0)
    return ""


def _limited_onsite_note(body: str, place: str) -> str:
    """`현장 접수는 장애인·65세 이상 고령자 등만 …` — 제한 현장 접수의 일정·장소를 한 줄로."""
    note = "현장 접수는 장애인·65세 이상 고령자 등만"
    period = ""
    match = re.search(r"\[현장\s*접수\]\s*([^|\[]+)", body)
    if match:
        period = re.sub(r"\(\s*점심시간[^)]*\)", "", match.group(1))
        period = re.sub(r"\s+", " ", period.strip(" ‘'’")).strip()
        if not re.search(r"\d", period):
            period = ""
    short_place = place.rsplit(",", 1)[-1].strip() if place else ""
    tail = " ".join(part for part in (period, short_place) if part)
    # 일정·장소 같은 제한 현장 접수의 구체 내용이 없으면 붙이지 않는다 — 온라인 기본값만 (lh:…1185)
    if not tail:
        return ""
    return f"{note} {tail}".strip()


def _onsite_place(text: str) -> str:
    match = re.search(r"(?:현장\s*방문\s*)?접수\s*장소\s*[:：]\s*([^\n]{2,80})", text)
    if not match:
        return ""
    value = normalize.clean(match.group(1))
    # 값 뒤에 다음 항목(당첨자발표·전화번호…)이 이어 붙는다 — 주소/기관 이름까지만 쓴다
    value = re.split(r"\s+-\s+|\s+/\s+|\s+•\s*|당첨자|전화번호|운영기간|접수기간|모집공고일|☎|\(", value)[0].strip()
    return value[:40]



def _contact(text: str) -> str:
    match = re.search(r"전화번호\s*[:：]\s*([0-9\-]{8,15})", text)
    if match:
        return f"LH {match.group(1)}"
    if "1600-1004" in text:
        return "LH콜센터 1600-1004"
    return ""


def _body_slice(text: str) -> str:
    start = text.find("공급정보")
    end = text.find("개인정보처리방침")
    if start < 0:
        return text[:6000]
    piece = text[start: end if end > start else start + 6000]
    return normalize.clean_lines_text(piece, limit=8000)


def _target_text(text: str, title: str = "") -> str:
    """지원 대상 — 제목이 말한 유형 + 공고문 '입주자격·공급대상' 칸 근처에서만 (2026-12-15).

    예전에는 본문 첫 8000자에 나오는 계층 낱말을 모두 붙였다. 상세 페이지 앞부분의
    **유형 안내**(청년·신혼·고령자·일반 매입임대)를 그대로 주워, 고령자 매입임대(`1105`)와
    일반 매입임대(`1086`)에 "청년, 한부모가족, 고령자, 일반, 무주택세대구성원"이 함께 나갔다.
    """
    return target_labels(text, labels=TARGET_LABELS, title=title)


def target_from_attachment(text: object, title: str = "") -> str:
    """공고문(첨부)의 자격 칸에서 읽은 대상 — 상세 페이지의 유형 안내로 붙은 값을 바로잡는다."""
    return _target_text(str(text or ""), title)


def _complex_name(title: str) -> str:
    """제목 앞머리의 단지·사업 이름 — 상세 공급정보에 단지 칸이 없을 때 쓴다.

    정정공고 표시(`[정정공고]`)를 떼고 본다. 표시가 붙은 제목은 앞 30자 안에 유형 낱말이
    들어오지 않아 단지가 빈 채로 남았고, 그 탓에 정정판이 원 공고와 다른 묶음으로 갈렸다
    (2026-12-06: `lh:2015122300021075` 원 공고 + `lh:2015122300021111` 정정공고가 두 장).
    """
    base = normalize.amendment_base_name(title)
    # 연도·회차 접두(`2026년 3차 `)는 단지명이 아니다 — 단지명만 남기고, 유형 이름뿐이면 빈 값 (2026-12-24)
    match = re.match(r"^(.{2,40}?(?:행복주택|국민임대|영구임대|매입임대|전세임대|안심주택))", base)
    return clean_complex_name(match.group(1)) if match else ""


def _summary(text: str, title: str) -> str:
    """카드 요약 초안 — LH 상세 본문은 표·화면 안내문이라 그대로 쓰면 요약이 되지 않는다.

    `주택형 안내 : …대한 정보를 제공합니다`, `다운로드 버튼을 클릭하여…` 같은 문장이 요약으로 나갔다
    (2026-12-10). LH 는 공고문(첨부)에 사람이 읽을 문장이 있으므로, 요약은 비워 두고
    pipeline._refresh_money 가 첨부 첫 문장이나 금액·대상·마감으로 채우게 한다.
    """
    return ""


def _collect_text(detail: Detail) -> str:
    return "\n".join(f"{k} : {v}" for k, v in {**detail.supply, **detail.schedule}.items())


def build(*, timeout: float = 40, with_text: bool = True, limit: int | None = None) -> list[NormalizedProgram]:
    """LH 공고를 목록→상세→첨부까지 한 번에 모은다 (CLI·검증 도구가 쓴다)."""
    source = LhSource(timeout=timeout)
    out: list[NormalizedProgram] = []
    for entry in source.list()[: limit or None]:
        detail = source.detail(entry)
        program = source.to_program(entry, detail)
        if with_text:
            text, meta = extract_attachments(detail.attachments, timeout=timeout, referer=detail.referer or None)
            program.attachment_text = text
            program.attachment_meta = meta
            if text:
                # 첨부 본문이 있으면 그쪽에서 금액·일정을 다시 뽑는다 (화면보다 정확하다)
                deposit, rent = normalize.rent_money(text)
                if deposit[0]:
                    program.deposit_min, program.deposit_max = deposit
                if rent[0]:
                    program.rent_min, program.rent_max = rent
                program.amount = fill_amount((program.deposit_min, program.deposit_max), (program.rent_min, program.rent_max))
        out.append(program)
    return out
