"""공공임대 청약·입주 실제 후기·팁 — 네이버 블로그 검색 → 글 읽기 → 1인칭 각색.

무엇을 하는가
  1) 주제(행복주택·국민임대·매입임대·전세임대·청년안심주택·10년 공공임대·서류·심사)마다
     검색어 3개로 네이버 블로그 글을 모은다.
  2) 글을 **실제로 열어** 본문을 받는다. 협찬·광고·2년 넘은 글·공식/언론 사이트·본문이 짧은 글은 버린다.
  3) 본문에서 **경험 문장**만 골라 신청자 1인칭 말투(해요체·반말·음슴체)로 새로 쓴다.
     화면에 출처·"블로그 요약" 티가 남지 않도록 **문장을 옮겨 적지 않고 다시 쓴다**
     (validate_tip 이 원문과 같은 문장을 잡아낸다).

왜 규칙으로도 쓰나
  수집은 매일 도는 파이프라인이라 키가 없거나 AI 단계가 밀려도 게시가 멈추면 안 된다.
  그래서 `rewrite_tip()` 은 결정적(같은 입력 → 같은 출력)으로 1차 각색을 만들고,
  AI 2차 가공이 같은 JSON 모양에 `confidence: "ai"` 로 더 자연스러운 글을 덮어쓴다.
  어느 쪽이든 `validate_tip()` 을 통과해야 DB 에 들어간다.

키: NAVER_SEARCH_CLIENT_ID / NAVER_SEARCH_CLIENT_SECRET
  **NAVER API HUB**(네이버클라우드 콘솔 → Application Services → NAVER API HUB → Application 등록)의
  Client ID / Secret 이다. developers.naver.com 의 네이버 로그인 키로는 호출되지 않는다.
  키가 없으면 `search_blog()` 가 ReviewError 를 내고, CLI 는 후보 없이 끝난다(수집·게시는 계속).

공공임대에 맞춘 것
  · 주제를 LH·SH·GH 공고 이름(행복주택·국민임대·매입임대·전세임대·청년안심주택·분양전환)에 맞춘다.
  · 화면에는 제목 50자·본문 700자 안으로만 올린다(카드가 길어지지 않게).
  · 분양·상가·일반 청약 광고 글은 공공임대 후기가 아니므로 주제 낱말이 없으면 버린다.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import html as html_lib
import re
from collections.abc import Iterable
from dataclasses import dataclass
from difflib import SequenceMatcher
from html.parser import HTMLParser
from typing import Any
from urllib.parse import parse_qs, urlparse

from . import config, http
from .models import RULE_CHARS

BLOG_API = "https://naverapihub.apigw.ntruss.com/search/v1/blog"
# NAVER API HUB 검색 API 스펙 변경(2027-01-25 16:00 KST): display 최대 20 (넘으면 오류) · start 최대 181 · total 최대 200 · sort=date 없음.
# 일 5,000건 · 초당 20건. start 는 쓰지 않고 sort 는 "sim"(기본)만 보낸다.
MAX_DISPLAY = 20
AUTH_ID_HEADER = "X-NCP-APIGW-API-KEY-ID"
AUTH_SECRET_HEADER = "X-NCP-APIGW-API-KEY"
WEB_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36"
MAX_AGE_DAYS = 730  # 최근 2년 글만 — 임대 조건이 바뀐 뒤의 경험만 남긴다
MAX_HEADLINE = 50
MAX_BODY = 700

TAG_RE = re.compile(r"<[^>]+>")
SPONSOR_RE = re.compile(
    r"협찬|체험단|원고료|소정의\s*(수수료|원고료|대가)|제공\s*받(아|았)|광고\s*(입니다|성|글)|"
    r"유료\s*광고|제휴\s*(링크|마케팅)|파트너스\s*활동|쿠팡\s*파트너스|행정사|대행\s*(서비스|업체)|"
    r"분양\s*대행|모집\s*대행|중개\s*수수료"
)
EXPERIENCE_RE = re.compile(
    r"신청했|신청해\s*봤|접수했|제출했|받았|입금|지급\s*됐|지급받|승인|결재|청구|서류\s*(준비|제출|챙)|"
    r"방문했|다녀왔|심사|결과\s*(나왔|받)|보완|반려|로그인|눌렀|문의했|전화했|걸렸|처리됐|됐어요|됐습니다|"
    r"당첨|떨어졌|계약했|입주했|이사했|집\s*봤|방문\s*상담"
)
OFFICIAL_HOST_RE = re.compile(
    r"\.(go|or)\.kr$|(^|\.)(news|press|korea)\.|newsis|yonhap|mk\.co\.kr|hankyung|chosun|joongang|donga|"
    r"(^|\.)lh\.or\.kr$|(^|\.)i-sh\.co\.kr$|(^|\.)gh\.or\.kr$"
)
# 화면에 남으면 "블로그 요약" 티가 나는 말 — 각색 결과에서 지운다
BLOG_TRACE_RE = re.compile(
    r"블로그|포스팅|포스트|이웃\s*추가|구독|공감|댓글|스크랩|퍼왔|요약|정리해\s*봤|알려\s*드릴|"
    r"네이버|티스토리|브런치|출처|링크|http|www\.|쿠팡|배너|광고|공유해"
)
EMOJI_RE = re.compile("[\U0001F000-\U0001FAFF\u2600-\u27BF\u2B00-\u2BFF★☆♥♡]")


class ReviewError(RuntimeError):
    pass


# ── 주제 ─────────────────────────────────────────────────────
@dataclass(frozen=True)
class ReviewTopic:
    code: str
    label: str
    # 검색어 — 실제 신청자가 쓰는 말로 만든다("행복주택 청약 후기" 등)
    queries: tuple[str, ...]
    # 수집한 공고와 이어 붙일 때 쓰는 낱말 (공고 제목·본문에 이 말이 있어야 연결)
    program_keywords: tuple[str, ...]
    # 본문에서 이 주제의 경험 문장을 고를 때 쓰는 낱말
    hints: tuple[str, ...]
    # 공고 **이름**에 반드시 있어야 하는 유형 낱말 — 없으면 이 주제의 후기를 그 공고에 붙이지 않는다.
    #   예전에는 첨부 본문에 "10년"이 한 번 나오면 매입임대 공고에도 '10년 공공임대' 후기가 붙었다(2026-12-08).
    #   비어 있으면(서류·심사 같은 유형 아닌 주제) 이름 검사를 하지 않는다.
    name_required: tuple[str, ...] = ()


TOPICS: tuple[ReviewTopic, ...] = (
    ReviewTopic(
        code="haengbok",
        label="행복주택",
        queries=("행복주택 청약 후기", "행복주택 당첨 후기 서류", "행복주택 입주해봤어요"),
        program_keywords=("행복주택",),
        hints=("행복주택", "청약", "당첨", "서류", "입주", "보증금", "월세", "경쟁률"),
        name_required=("행복주택",),
    ),
    ReviewTopic(
        code="national-rental",
        label="국민임대",
        queries=("국민임대 청약 후기", "국민임대 당첨 후기", "국민임대 입주 서류 준비"),
        program_keywords=("국민임대",),
        hints=("국민임대", "청약", "당첨", "소득", "자산", "보증금", "월세", "계약"),
        name_required=("국민임대", "통합공공임대"),
    ),
    ReviewTopic(
        code="maeip-rental",
        label="매입임대",
        queries=("매입임대 신청 후기", "청년 매입임대 입주 후기", "매입임대 서류 심사"),
        program_keywords=("매입임대", "다가구", "다세대"),
        hints=("매입임대", "신청", "서류", "심사", "입주", "청년", "신혼", "집주인"),
        name_required=("매입임대", "다가구", "다세대"),
    ),
    ReviewTopic(
        code="jeonse-rental",
        label="전세임대",
        queries=("전세임대 신청 후기", "전세임대 입주 후기", "청년 전세임대 집 구한 후기"),
        program_keywords=("전세임대",),
        hints=("전세임대", "집주인", "계약", "보증금", "대출", "이사", "협의", "중개"),
        name_required=("전세임대",),
    ),
    ReviewTopic(
        code="youth-safe",
        label="청년안심주택",
        queries=("청년안심주택 신청 후기", "SH 청년안심주택 당첨 후기", "청년안심주택 입주 후기"),
        program_keywords=("청년안심주택", "청년주택", "역세권 청년"),
        hints=("청년안심주택", "청년", "SH", "당첨", "보증금", "월세", "입주", "역세권"),
        name_required=("청년안심주택", "청년주택", "안심주택", "역세권 청년"),
    ),
    ReviewTopic(
        code="long-term-rental",
        label="10년 공공임대·분양전환",
        queries=("10년 공공임대 분양전환 후기", "5년 공공임대 살아본 후기", "공공임대 분양전환 시세"),
        program_keywords=("10년", "5년", "분양전환", "공공분양"),
        hints=("분양전환", "10년", "5년", "시세", "매입", "임대료", "거주"),
        # 10년 공공임대는 공고 이름에 "10년"·"국민임대"·"분양전환" 중 하나로 적힌다.
        # 첨부 본문에 우연히 나온 "10년"만 보고 다른 유형 공고에 붙이지 않는다 (2026-12-08).
        name_required=("10년", "분양전환", "국민임대"),
    ),
    ReviewTopic(
        code="documents",
        label="서류·소득 심사",
        queries=("공공임대 서류 준비 후기", "공공임대 소득 심사 후기", "LH 청약 서류 떨어졌어요"),
        program_keywords=("서류", "소득", "자산", "무주택"),
        hints=("서류", "소득", "자산", "심사", "계좌", "증빙", "무주택", "건강보험"),
    ),
)


def topic_of(code: str) -> ReviewTopic:
    for topic in TOPICS:
        if topic.code == code:
            return topic
    raise KeyError(f"모르는 주제입니다: {code} (가능: {', '.join(t.code for t in TOPICS)})")


# ── 검색 ─────────────────────────────────────────────────────
def _credentials() -> tuple[str, str]:
    cid = config.get("NAVER_SEARCH_CLIENT_ID")
    secret = config.get("NAVER_SEARCH_CLIENT_SECRET")
    if not cid or not secret:
        raise ReviewError(
            "네이버 검색 API 키가 없습니다 — NAVER_SEARCH_CLIENT_ID / NAVER_SEARCH_CLIENT_SECRET "
            "(네이버클라우드 콘솔 → NAVER API HUB → Application 등록 → 인증 정보)"
        )
    return cid, secret


def clean_title(raw: str) -> str:
    return html_lib.unescape(TAG_RE.sub("", raw or "")).strip()


def search_blog(query: str, display: int = 10, sort: str = "sim") -> list[dict[str, Any]]:
    """네이버 블로그 검색 — title, link, description, blogger, postdate(YYYYMMDD)."""
    cid, secret = _credentials()
    if sort != "sim":
        sort = "sim"  # sort=date 는 2027-01-25 부터 없다 — 정확도순(sim)만 보낸다
    data = http.get_json(
        BLOG_API,
        {"query": query, "display": max(1, min(display, MAX_DISPLAY)), "sort": sort, "format": "json"},
        headers={AUTH_ID_HEADER: cid, AUTH_SECRET_HEADER: secret},
        timeout=20,
    )
    items = (data or {}).get("items") or [] if isinstance(data, dict) else []
    return [
        {
            "title": clean_title(it.get("title", "")),
            "link": it.get("link", ""),
            "description": clean_title(it.get("description", "")),
            "blogger": it.get("bloggername", ""),
            "postdate": it.get("postdate", ""),
        }
        for it in items
    ]


def mobile_url(link: str) -> str:
    """블로그 글 주소 → 모바일 주소(PC 판은 본문이 iframe 이라 글자가 없다). 다른 사이트는 그대로."""
    try:
        u = urlparse(link)
    except ValueError:
        return link
    if u.netloc.lower() in ("blog.naver.com", "m.blog.naver.com"):
        m = re.match(r"^/([A-Za-z0-9_.-]+)/(\d+)/?$", u.path)
        if m:
            return f"https://m.blog.naver.com/{m.group(1)}/{m.group(2)}"
        q = parse_qs(u.query)
        bid, log = (q.get("blogId") or [""])[0], (q.get("logNo") or [""])[0]
        if bid and log:
            return f"https://m.blog.naver.com/{bid}/{log}"
    return link


def site_name(url: str) -> str:
    host = urlparse(url).netloc.lower()
    if host.endswith("blog.naver.com"):
        return "네이버 블로그"
    if host.endswith("tistory.com"):
        return "티스토리"
    if host.endswith("brunch.co.kr"):
        return "브런치"
    return host.removeprefix("www.")


# ── 본문 읽기 ─────────────────────────────────────────────────
_CONTAINERS = (
    ("class", "se-main-container"),
    ("id", "postViewArea"),
    ("class", "post_ct"),
    ("class", "article_view"),
    ("class", "entry-content"),
    ("tag", "article"),
)
_SKIP = {"script", "style", "noscript", "svg", "iframe", "button"}
_VOID = {"br", "img", "hr", "input", "meta", "link", "source", "wbr", "col", "area", "base", "embed", "param", "track"}


class _Extractor(HTMLParser):
    def __init__(self, kind: str, value: str):
        super().__init__(convert_charrefs=True)
        self.kind, self.value = kind, value
        self.depth = 0
        self.skip = 0
        self.parts: list[str] = []
        self.found = False

    def _match(self, tag: str, attrs: list[tuple[str, str | None]]) -> bool:
        if self.kind == "tag":
            return tag == self.value
        a = dict(attrs)
        if self.kind == "id":
            return a.get("id") == self.value
        return self.value in (a.get("class") or "").split()

    def handle_starttag(self, tag, attrs):
        if tag in _SKIP:
            self.skip += 1
            return
        if self.depth == 0 and not self.found and self._match(tag, attrs):
            self.found = True
            self.depth = 1
            return
        if self.depth > 0:
            if tag in ("p", "div", "br", "li", "h1", "h2", "h3", "h4", "tr"):
                self.parts.append("\n")
            if tag not in _VOID:
                self.depth += 1

    def handle_endtag(self, tag):
        if tag in _SKIP:
            self.skip = max(0, self.skip - 1)
            return
        if self.depth > 0 and tag not in _VOID:
            self.depth -= 1
            if self.depth == 0:
                self.depth = -1

    def handle_data(self, data):
        if self.depth > 0 and not self.skip:
            self.parts.append(data)


def extract_text(page: str) -> str:
    for kind, value in _CONTAINERS:
        p = _Extractor(kind, value)
        p.feed(page)
        if p.found and "".join(p.parts).strip():
            return tidy("".join(p.parts))
    p = _Extractor("tag", "body")
    p.feed(page)
    return tidy("".join(p.parts))


def tidy(text: str) -> str:
    text = html_lib.unescape(text or "").replace("\u200b", "").replace("\xa0", " ")
    text = EMOJI_RE.sub("", text)
    text = re.sub(r"[ \t]+", " ", text)
    text = re.sub(r"\s*\n\s*", "\n", text)
    return text.strip()


def fetch_post(url: str, *, max_chars: int = 3500, timeout: float = 20) -> dict[str, Any]:
    target = mobile_url(url)
    try:
        page = http.get_text(target, timeout=timeout, headers={"User-Agent": WEB_UA})
    except Exception as error:  # noqa: BLE001 - 글 하나 못 여는 것은 실패가 아니다
        return {"url": target, "text": "", "chars": 0, "error": f"{type(error).__name__}"}
    text = extract_text(page)
    return {"url": target, "text": text[:max_chars], "chars": len(text)}


# ── 거르기 ───────────────────────────────────────────────────
def post_date(value: str) -> dt.date | None:
    try:
        return dt.datetime.strptime(value, "%Y%m%d").date()
    except (TypeError, ValueError):
        return None


def relevant(topic: ReviewTopic, title: str, text: str) -> bool:
    """이 글이 주제 이야기인가 — 주제 낱말이 제목·본문에 하나라도 나와야 한다."""
    blob = f"{title}\n{text}"
    return any(word in blob for word in topic.hints)


def classify(
    item: dict[str, Any], text: str, *, today: dt.date | None = None, topic: ReviewTopic | None = None
) -> dict[str, Any]:
    """버릴 글인지 — 사유가 있으면 excluded_reason."""
    today = today or dt.date.today()
    reasons: list[str] = []
    if OFFICIAL_HOST_RE.search(urlparse(item.get("link", "")).netloc.lower()):
        reasons.append("공식·언론 사이트")
    date = post_date(item.get("postdate", ""))
    if date and (today - date).days > MAX_AGE_DAYS:
        reasons.append(f"2년 넘은 글 ({date.isoformat()})")
    blob = f"{item.get('title', '')}\n{item.get('description', '')}\n{text}"
    if SPONSOR_RE.search(blob):
        reasons.append("협찬·홍보 표현")
    if text and len(text) < 200:
        reasons.append("본문이 너무 짧음")
    if topic and text and not relevant(topic, item.get("title", ""), text):
        reasons.append("주제와 무관")
    return {
        "date": date.isoformat() if date else "",
        "experience": bool(EXPERIENCE_RE.search(blob)),
        "excluded_reason": " / ".join(reasons) if reasons else None,
    }


# ── 1인칭 각색 ───────────────────────────────────────────────
_VOICES = ("해요체", "반말", "음슴체")
_OPENINGS = {
    "해요체": (
        "{topic}, 직접 챙기다 보니 알게 된 것들이에요.",
        "{topic} 때문에 알아보다가 정리해 둔 이야기예요.",
        "{topic}, 처음엔 헷갈렸는데 한 번 해보니 요령이 생겼어요.",
    ),
    "반말": (
        "{topic} 하면서 겪은 걸 적어 둔다.",
        "{topic} 알아보다가 알게 된 것들.",
        "{topic}, 처음엔 막막했는데 해보니 별거 아니더라.",
    ),
    "음슴체": (
        "{topic} 하면서 알게 된 점 정리함.",
        "{topic} 때문에 찾아본 것들 적어둠.",
        "{topic}, 해보니 요령 생김.",
    ),
}
_DROP_LINE = re.compile(
    r"안녕하세요|반갑습니다|오늘은|이번에는|지금부터|함께 알아|알려드릴|정리해\s*보|포스팅|블로그|"
    r"구독|이웃|공감|댓글|스크랩|출처|링크|http|카테고리|방문|감사합니다|다음\s*글|이전\s*글|"
    r"공유|배너|광고|협찬|제공받|쿠팡|파트너스|사진|이미지|영상"
)
# 경험을 말하는 문장 표시
_EXPERIENCE = re.compile(
    r"신청|접수|제출|결재|승인|청구|지급|받았|받은|됐|되더|걸렸|다녀|방문|문의|전화|로그인|눌렀|"
    r"처리|서류|준비|확인|사용|결제|취소|반려|보완|당첨|떨어|계약|입주|이사"
)
# 안내문(2인칭) — 경험이 아니라 설명이라 뺀다
_GUIDE = re.compile(r"(하세요|하십시오|하시면|하셔야|됩니다|합니다|입니다)\s*[.!]?$|^※|^[-•·]")
# 규정·안내 문장의 끝 — 경험 동사가 없으면 경험담이 아니다("청구해야 하고 … 않는다고 합니다")
_RULE_END = re.compile(r"(합니다|됩니다|입니다|하라고\s*합니다|한다고\s*합니다|해야\s*합니다|하여야\s*합니다)[.!]?$")
_PAST_EXPERIENCE = re.compile(r"(받았|했|갔|봤|챙겼|냈|왔|줬|됐|었|았|더라|더군)")


def _sentences(text: str) -> list[str]:
    text = re.sub(r"\n{2,}", "\n", text)
    pieces: list[str] = []
    for line in text.split("\n"):
        line = line.strip()
        if not line or len(line) < 8 or _DROP_LINE.search(line):
            continue
        for sentence in re.split(r"(?<=[.!?。])\s+|(?<=다\.)\s*", line):
            sentence = sentence.strip(" -–—•·\t")
            if len(sentence) >= 12:
                pieces.append(sentence)
    return pieces


_THIRD_PERSON = re.compile(r"[가-힣]{2,4}\s*씨(?:가|는|의|를|와|과|께서)?|(?:그|이|저)\s*분(?:은|이|의|를|께서)?")


def _score(sentence: str, topic: ReviewTopic) -> int:
    # 규정·안내 문장은 경험담이 아니다 — "…합니다" 로 끝나고 경험 동사가 없으면 버린다
    if _RULE_END.search(sentence) and not _PAST_EXPERIENCE.search(sentence):
        return -5
    score = 0
    if _EXPERIENCE.search(sentence):
        score += 3
    score += sum(2 for hint in topic.hints if hint in sentence)
    if re.search(r"\d", sentence):
        score += 1
    if re.search(r"(저는|제가|나는|내가|제 |저희)", sentence):
        score += 2
    if _GUIDE.search(sentence):
        score -= 2
    # 블로그 주인공의 이름·호칭이 남은 문장("세모경씨가 계약한 …")은 1인칭 후기가 아니다 (2026-12-07)
    if _THIRD_PERSON.search(sentence):
        score -= 5
    if len(sentence) > 130:
        score -= 1
    return score


# 서술형 어미 → 말투. 확실한 것만 바꾸고, 모르는 어미는 문장을 버린다(깨진 한국어를 내보내지 않는다).
_END_MAP = {
    "해요체": {
        "했습니다": "했어요", "받았습니다": "받았어요", "았습니다": "았어요", "었습니다": "었어요",
        "였습니다": "였어요", "봤습니다": "봤어요", "줬습니다": "줬어요", "냈습니다": "냈어요",
        "갔습니다": "갔어요", "왔습니다": "왔어요", "챘습니다": "챘어요", "렸습니다": "렸어요",
        "됩니다": "돼요", "합니다": "해요", "입니다": "이에요",
        "있습니다": "있어요", "없습니다": "없어요", "습니다": "어요",
        "한다": "해요", "된다": "돼요", "있다": "있어요", "없다": "없어요",
        "았다": "았어요", "었다": "었어요", "였다": "였어요",
    },
    "반말": {
        "했습니다": "했더라", "받았습니다": "받았더라", "았습니다": "았더라", "었습니다": "었더라",
        "였습니다": "였더라", "봤습니다": "봤더라", "줬습니다": "줬더라", "냈습니다": "냈더라",
        "갔습니다": "갔더라", "왔습니다": "왔더라", "챘습니다": "챘더라", "렸습니다": "렸더라",
        "됩니다": "되더라", "합니다": "하더라", "입니다": "이더라",
        "있습니다": "있더라", "없습니다": "없더라", "습니다": "더라",
        "한다": "하더라", "된다": "되더라", "있다": "있더라", "없다": "없더라",
        "았다": "았더라", "었다": "었더라", "였다": "였더라",
    },
    "음슴체": {
        "했습니다": "했음", "받았습니다": "받았음", "았습니다": "았음", "었습니다": "었음",
        "였습니다": "였음", "봤습니다": "봤음", "줬습니다": "줬음", "냈습니다": "냈음",
        "갔습니다": "갔음", "왔습니다": "왔음", "챘습니다": "챘음", "렸습니다": "렸음",
        "됩니다": "됨", "합니다": "함", "입니다": "임",
        "있습니다": "있음", "없습니다": "없음", "습니다": "음",
        "한다": "함", "된다": "됨", "있다": "있음", "없다": "없음",
        "았다": "았음", "었다": "었음", "였다": "였음",
    },
}


def _has_batchim(char: str) -> bool:
    return 0xAC00 <= ord(char) <= 0xD7A3 and (ord(char) - 0xAC00) % 28 != 0


def _to_voice(sentence: str, voice: str) -> str | None:
    """문장 끝을 고른 말투로 바꾼다 — 모르는 어미면 None(그 문장은 버린다)."""
    s = sentence.strip().rstrip(" .!?")
    s = re.sub(r"^(신청자는|임차인은|입주자는|사용자는)\s*", "저는 ", s)
    s = re.sub(r"(하시면 됩니다|하면 됩니다|하시면 돼요)", "했어요", s)
    s = re.sub(r"(받으실 수 있습니다|받을 수 있습니다)", "받았어요", s)
    # 블로그 글은 이미 해요체인 경우가 많다 — 그대로 쓰거나 말투만 바꾼다
    if s.endswith(("어요", "예요", "이에요", "더라고요", "거든요", "네요", "죠")):
        if voice == "해요체":
            # 원문이 이미 해요체다 — 그대로 두면 옮겨 적은 글이 되므로 경험 동사는 '더라고요'로 살짝 돌린다
            if re.search(r"(했|봤|받았|됐|었|았|주셨|갔|왔|냈|챘|렸|겼)어요$", s):
                return s[: -len("어요")] + "더라고요."
            return s + "."
        if voice == "반말":
            s = re.sub(r"(어요|더라고요|거든요|네요|죠)$", "더라", s)
            return re.sub(r"(예요|이에요)$", "이더라", s) + "."
        s = re.sub(r"(어요|더라고요|거든요|네요|죠)$", "음", s)
        return re.sub(r"(예요|이에요)$", "임", s) + "."
    table = _END_MAP[voice]
    for ending in sorted(table, key=len, reverse=True):
        if not s.endswith(ending):
            continue
        stem = s[: -len(ending)]
        if ending == "습니다":
            # '습니다'는 받침 있는 어간에 붙는다 — 어간이 남아 뜻이 살 경우만 바꾼다
            if not stem or not _has_batchim(stem[-1]):
                return None
            return stem + {"해요체": "어요.", "반말": "더라.", "음슴체": "음."}[voice]
        return stem + table[ending] + "."
    return None


def _key(*parts: str) -> str:
    return hashlib.sha1("|".join(parts).encode("utf-8")).hexdigest()


def source_key(url: str) -> str:
    return hashlib.sha1(mobile_url(url).encode("utf-8")).hexdigest()[:16]


def rewrite_tip(text: str, topic: ReviewTopic, *, seed: str = "", max_chars: int = MAX_BODY) -> dict[str, Any]:
    """블로그 본문 → 신청자 1인칭 팁. 문장을 옮기지 않고 경험만 골라 다시 쓴다."""
    digest = _key(seed or text[:80], topic.code)
    # 원문이 이미 해요체면 해요체를 고르지 않는다 — 끝만 그대로 두면 "원문 그대로"가 된다
    source_polite = len(re.findall(r"(어요|예요|이에요)[.!]?", text))
    voices = tuple(v for v in _VOICES if v != "해요체") if source_polite >= 2 else _VOICES
    voice = voices[int(digest[:2], 16) % len(voices)]
    openings = _OPENINGS[voice]
    opening = openings[int(digest[2:4], 16) % len(openings)].format(topic=topic.label)

    candidates = _sentences(text)
    ranked = sorted(
        ((_score(sentence, topic), index, sentence) for index, sentence in enumerate(candidates)),
        key=lambda row: (-row[0], row[1]),
    )
    picked: list[tuple[int, str]] = []
    for score, index, sentence in ranked:
        if score < 2:
            continue
        if any(sentence[:24] == other[:24] for _, other in picked):
            continue
        picked.append((index, sentence))
        if len(picked) >= 3:
            break
    picked.sort()

    lines = [converted for _, sentence in picked if (converted := _to_voice(sentence, voice))]
    body = " ".join(lines)
    if len(body) > max_chars - 100:
        body = body[: max_chars - 100].rsplit(" ", 1)[0] + "."
    # 모든 글 끝에 같은 안내문을 붙이면 한 사람이 쓴 것처럼 보인다(2026-12-05 "AI 티"). 끝은 본문으로 맺는다.
    body = f"{opening} {body}".strip()
    body = re.sub(r"\s{2,}", " ", body)

    headline = _headline(topic, lines, digest)
    return {
        "topic": topic.code,
        "kind": "tip",
        "voice": voice,
        "headline": headline,
        "body": body,
        "confidence": "rule",
    }


_HEADLINE_TEMPLATES = (
    "{label} — 직접 해보고 남긴 기록",
    "{label} — 신청할 때 챙긴 것",
    "{label} — 해보니 이렇더라",
    "{label} — 서류부터 확인",
)


def _headline(topic: ReviewTopic, lines: list[str], digest: str = "") -> str:
    """제목 한 줄 — 원문 문장을 잘라 쓰지 않는다. 숫자 근거가 있으면 그것을 살린다."""
    blob = " ".join(lines)
    figure = re.search(r"\d[\d,]*\s*(?:만원|원|점|일|개월|주|년|평)", blob)
    if figure:
        return f"{topic.label} — {figure.group(0)} 이야기"[:MAX_HEADLINE]
    index = int(digest[4:6] or "0", 16) % len(_HEADLINE_TEMPLATES) if digest else 0
    return _HEADLINE_TEMPLATES[index].format(label=topic.label)[:MAX_HEADLINE]


# ── 검증 ─────────────────────────────────────────────────────
def validate_tip(payload: dict[str, Any], *, source_text: str = "") -> list[str]:
    """공개해도 되는 팁인가 — 문제 목록을 돌려준다(비어 있으면 통과)."""
    problems: list[str] = []
    body = str(payload.get("body") or "").strip()
    headline = str(payload.get("headline") or "").strip()
    if not headline:
        problems.append("제목이 비어 있음")
    elif len(headline) > MAX_HEADLINE:
        problems.append(f"제목이 {len(headline)}자 (최대 {MAX_HEADLINE}자)")
    if BLOG_TRACE_RE.search(headline):
        problems.append("제목에 블로그 흔적(블로그·요약·출처 등)")
    if len(body) < 60:
        problems.append(f"본문이 {len(body)}자 — 너무 짧음")
    if len(body) > MAX_BODY:
        problems.append(f"본문이 {len(body)}자 (최대 {MAX_BODY}자)")
    if BLOG_TRACE_RE.search(body):
        problems.append("본문에 블로그 흔적(블로그·요약·출처·링크 등)")
    if "http" in body or "www." in body:
        problems.append("본문에 주소가 남음")
    if EMOJI_RE.search(body):
        problems.append("이모지가 남음")
    if not re.search(r"(저는|제가|나는|내가|저희|해요|더라|음\.|함\.|임\.)", body):
        problems.append("1인칭·말투 표시가 없음")
    if re.search(r"(습니다|입니다)[.!]\s*(습니다|입니다)", body):
        problems.append("공문체 문장이 이어짐")
    if source_text:
        # 원문 문장을 그대로 옮기면 안 된다 — 20자 이상 같은 구간이 있으면 실패
        for sentence in re.split(r"(?<=[.!?])\s+|\n", body):
            sentence = sentence.strip()
            if len(sentence) >= 20 and sentence in source_text:
                problems.append("원문 문장을 그대로 옮김")
                break
    return problems


# ── 고정 문구·중복 정리 ─────────────────────────────────────
# 2026-12-05 이전 각색은 모든 글 끝에 같은 안내문을 붙였다 — 그대로 남으면 한 사람이 쓴 것처럼 보인다.
_BOILERPLATE_TAIL = re.compile(
    r"\s*(?:금액(?:이나|·)\s*기한은\s*공고문[^.]{0,30}\.|금액이나\s*기한은\s*공고문을\s*한\s*번\s*더\s*확인하는\s*게\s*안전해요\.)\s*$"
)


def strip_boilerplate(text: str) -> str:
    """후기 끝에 기계적으로 붙어 있던 안내문을 뗀다 — 이미 DB 에 저장된 글도 같은 문구를 쓴다."""
    cleaned = str(text or "")
    before = cleaned
    for _ in range(3):
        cleaned = _BOILERPLATE_TAIL.sub("", cleaned).strip()
        if cleaned == before:
            break
        before = cleaned
    return cleaned


def _body_signature(body: str) -> str:
    """글을 비교할 때 숫자·문장부호·공백을 지운 한글만 — 같은 원문을 두 번 각색한 글을 잡는다."""
    return re.sub(r"[^가-힣]", "", re.sub(r"\d", "", str(body or "")))


def similar_bodies(left: str, right: str, *, threshold: float = 0.85) -> bool:
    """거의 같은 글인지 — 앞 60자(한글 기준)가 같거나 전체 유사도가 문턱을 넘으면 같은 원문으로 본다."""
    a, b = _body_signature(left), _body_signature(right)
    if not a or not b:
        return False
    if len(a) >= 40 and a[:60] == b[:60]:
        return True
    if abs(len(a) - len(b)) > max(len(a), len(b)) * 0.5:
        return False
    return SequenceMatcher(None, a, b).ratio() >= threshold


def dedupe_tips(items: Iterable[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[dict[str, str]]]:
    """같은 원문·거의 같은 글은 한 번만 — 먼저 온 글을 남긴다.

    하루에 주제(서류·심사, 청년안심주택 …)를 돌며 같은 블로그 글을 서로 다른 검색어로 두 번 집어 오면,
    화면에 거의 같은 후기가 두 장나란히 걸렸다(2026-12-05). DB 는 source_key 로만 막아서 이 경우를 못 잡는다.
    """
    kept: list[dict[str, Any]] = []
    dropped: list[dict[str, str]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        if item.get("body"):
            item = {**item, "body": strip_boilerplate(item["body"])}
        key = str(item.get("source_key") or "")
        body = str(item.get("body") or "")
        same = None
        for other in kept:
            other_key = str(other.get("source_key") or "")
            if key and other_key and key == other_key:
                same = "같은 원문"
                break
            if similar_bodies(body, str(other.get("body") or "")):
                same = "거의 같은 글"
                break
        if same:
            dropped.append({"headline": str(item.get("headline") or "")[:40], "reason": same})
            continue
        kept.append(item)
    return kept, dropped


def build_review(
    *,
    topic: ReviewTopic,
    item: dict[str, Any],
    text: str,
    tip: dict[str, Any],
    program: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """DB 에 넣을 후기 한 건 — 출처는 저장하되 화면(view)에는 내보내지 않는다."""
    raw_date = str(item.get("postdate") or "")
    source_date = f"{raw_date[:4]}-{raw_date[4:6]}-{raw_date[6:8]}" if len(raw_date) >= 8 else raw_date[:7]
    return {
        "program_id": (program or {}).get("id"),
        "program_name": (program or {}).get("name"),
        "program_slug": (program or {}).get("slug"),
        "topic": topic.code,
        "kind": tip.get("kind") or "tip",
        "voice": tip.get("voice") or "해요체",
        "headline": tip.get("headline") or "",
        "body": strip_boilerplate(tip.get("body") or ""),
        "confidence": tip.get("confidence") or "rule",
        "source_key": source_key(item.get("link", "")),
        "source_site": site_name(item.get("link", "")),
        "source_title": item.get("title", ""),
        "source_url": mobile_url(item.get("link", "")),
        "source_date": source_date,
        "source_chars": len(text),
    }


# ── 후보 모으기 ───────────────────────────────────────────────
def collect_topic(
    topic: ReviewTopic,
    *,
    per_query: int = 10,
    limit: int = 3,
    max_chars: int = 3500,
    today: dt.date | None = None,
    fetch=fetch_post,
    search=search_blog,
) -> dict[str, Any]:
    """주제 하나의 후보를 모은다 — 검색 → 글 열기 → 거르기. 각색은 rewrite_tip 이 맡는다."""
    today = today or dt.date.today()
    seen: set[str] = set()
    bloggers: set[str] = set()
    candidates: list[dict[str, Any]] = []
    excluded: list[dict[str, Any]] = []
    searched = 0
    for query in topic.queries:
        for item in search(query, display=per_query):
            key = mobile_url(item.get("link", ""))
            if not key or key in seen:
                continue
            seen.add(key)
            searched += 1
            pre = classify(item, "", today=today)
            if pre["excluded_reason"]:
                excluded.append({"title": item["title"], "url": key, "reason": pre["excluded_reason"]})
                continue
            if item.get("blogger") and item["blogger"] in bloggers:
                excluded.append({"title": item["title"], "url": key, "reason": "같은 작성자"})
                continue
            body = fetch(item["link"], max_chars=max_chars)
            if body.get("error"):
                excluded.append({"title": item["title"], "url": key, "reason": f"글을 열지 못함 ({body['error']})"})
                continue
            verdict = classify(item, body["text"], today=today, topic=topic)
            if verdict["excluded_reason"]:
                excluded.append({"title": item["title"], "url": key, "reason": verdict["excluded_reason"]})
                continue
            if item.get("blogger"):
                bloggers.add(item["blogger"])
            candidates.append(
                {**item, "url": body["url"], "text": body["text"], "date": verdict["date"], "experience": verdict["experience"]}
            )
            if len(candidates) >= limit * 2:
                break
        if len(candidates) >= limit * 2:
            break
    # 경험 신호가 있는 글 먼저, 그다음 최신 글
    candidates.sort(key=lambda c: c["date"], reverse=True)
    candidates.sort(key=lambda c: 0 if c["experience"] else 1)
    return {
        "topic": topic.code,
        "label": topic.label,
        "queries": list(topic.queries),
        "searched": searched,
        "candidates": candidates[:limit],
        "excluded": excluded[:20],
    }


def topic_matches(topic: ReviewTopic, name: str) -> bool:
    """공고 이름이 이 주제의 유형인가 — name_required 가 비어 있으면 통과."""
    required = topic.name_required
    if not required:
        return True
    text = str(name or "")
    return any(word in text for word in required)


def pick_program(
    topic: ReviewTopic,
    programs: Iterable[dict[str, Any]],
    *,
    used: set[str] | None = None,
) -> dict[str, Any] | None:
    """수집한 공고 중 이 주제와 가장 맞는 글 — 제목에 주제 낱말이 있고 유형이 맞는 최신 글.

    used 에 이미 다른 주제가 가져간 공고 id 를 넣으면 그 공고는 건너뛴다 — 한 공고에 여러 주제의
    후기가 달려 서로 다른 사연이 한 카드에 섞이는 것을 막는다(2026-12-08).
    """
    taken = used or set()
    best: dict[str, Any] | None = None
    best_score = 0
    for program in programs:
        if str(program.get("id") or "") in taken:
            continue
        name = str(program.get("name") or "")
        if not topic_matches(topic, name):
            continue
        # 원문이 전문으로 저장돼도 예전과 같은 분량(앞 4만 자)만 본다 — 연결되는 공고가 달라지지 않게
        blob = f"{name}\n{(program.get('attachment_text') or '')[:RULE_CHARS]}"
        score = sum(2 if word in name else 1 for word in topic.program_keywords if word in blob)
        if score > best_score:
            best, best_score = program, score
    return best if best_score >= 2 else None
