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
API 는 `--source lh_api` 로 목록 교차 확인용으로만 둔다(config.DATA_GO_KR_API_KEY).
"""

from __future__ import annotations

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
    clean_lines,
    extract_attachments,
    fill_amount,
    is_attachment_name,
    is_result_notice,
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
        region, district = normalize.normalize_region(entry.region_raw)
        category = normalize.classify(entry.title, text, default=entry.category_raw)
        start, end = normalize.parse_period(text)
        deadline = entry.deadline or normalize.parse_deadline(text) or end
        # 목록이 이미 '접수마감'이라고 적었으면 끝을 마감일로 고정한다 — 본문에서 더 늦은 날짜
        # (서류 제출 기간 등)를 잡아 마감된 공고가 신청 가능으로 보이는 일을 막는다
        if entry.status_raw in ("접수마감", "마감") and deadline:
            end = deadline
        deposit, rent = normalize.rent_money(text)
        contact = detail.contact or "LH콜센터 1600-1004"
        programs_text = _target_text(text)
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
            amount=fill_amount(deposit, rent),
            summary=_summary(text, entry.title),
            apply_method="LH청약플러스 온라인 접수(또는 모바일 앱)",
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


def _supply(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    for label, key in (
        ("소재지", "소재지"), ("전용면적(㎡)", "전용면적"), ("총 세대수", "세대수"),
        ("난방방식", "난방"), ("입주예정월", "입주예정"),
    ):
        value = _field(text, label)
        if not value:
            continue
        if key == "입주예정" and not _MOVE_IN_VALUE.search(value):
            continue
        out[key] = value
    first_place = text.find("소재지")
    if first_place >= 0:
        tail = normalize.clean(text[first_place:first_place + 120])
        out["소재지"] = out.get("소재지") or tail
    return out


def _schedule(text: str) -> dict[str, str]:
    out: dict[str, str] = {}
    patterns = (
        ("접수기간", "접수"), ("서류접수기간", "서류제출"), ("서류제출기간", "서류제출"),
        ("당첨자발표일", "당첨자발표"), ("계약기간", "계약"),
    )
    for label, key in patterns:
        match = re.search(re.escape(label) + r"\s*[:：]\s*([^\n]{0,60})", text)
        if match and key not in out:
            # 날짜가 없는 값(다음 줄 라벨)은 일정이 아니다 (2026-12-07)
            value = normalize.schedule_value(match.group(1))
            if value and value != "~":
                out[key] = value
    return out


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
    return normalize.clean(piece)[:8000]


def _target_text(text: str) -> str:
    labels = ("대학생", "청년", "신혼부부", "한부모가족", "주거급여수급자", "고령자", "일반", "무주택세대구성원")
    found = [label for label in labels if label in text[:8000]]
    return ", ".join(dict.fromkeys(found))


def _complex_name(title: str) -> str:
    """제목 앞머리의 단지·사업 이름 — 상세 공급정보에 단지 칸이 없을 때 쓴다.

    정정공고 표시(`[정정공고]`)를 떼고 본다. 표시가 붙은 제목은 앞 30자 안에 유형 낱말이
    들어오지 않아 단지가 빈 채로 남았고, 그 탓에 정정판이 원 공고와 다른 묶음으로 갈렸다
    (2026-12-06: `lh:2015122300021075` 원 공고 + `lh:2015122300021111` 정정공고가 두 장).
    """
    base = normalize.amendment_base_name(title)
    match = re.match(r"^(.{2,40}?(?:행복주택|국민임대|영구임대|매입임대|전세임대|안심주택))", base)
    return normalize.clean(match.group(1)) if match else ""


def _summary(text: str, title: str) -> str:
    for line in clean_lines(text):
        if normalize.looks_like_script(line):
            continue
        if 20 <= len(line) <= 160 and any(word in line for word in ("모집", "공급", "신청", "입주")):
            return line
    return title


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
            text, meta = extract_attachments(detail.attachments, timeout=timeout)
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
