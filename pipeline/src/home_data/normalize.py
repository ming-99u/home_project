"""1차 가공 — HTML 정리, 날짜 파싱, 공급 유형 판정, 지역 표기 통일, 모집 상태.

공사마다 공고문 제목·표기·날짜 형식이 조금씩 다르다. 여기서 확실한 것만 만든다:

* 제목·본문 → 공급 유형(6종)
* "서울특별시" · "경기도" · "안양시" 같은 표기 → 시·도 약칭(web/lib/regions.ts 와 같은 값)
* 게시일·접수기간·마감일 → YYYY-MM-DD, 모집 상태(open/soon/closed)
* 본문의 "임대보증금 3,900만원" 같은 값 → 원 단위 숫자 범위
"""

from __future__ import annotations

import datetime as dt
import html
import re
from collections.abc import Iterable
from typing import Any

CATEGORIES = ("행복주택", "국민임대", "영구임대", "매입·전세임대", "장기전세·안심주택", "신혼희망타운")

# 공사가 주는 분류 이름이 우리 6종과 다를 때 — 화면·통계의 탭에 반드시 들어가게 맞춘다.
#   탭에 없는 분류로 들어가면 전체 목록에서만 보이고, 유형 필터·통계에서는 빠진다 (2026-12-04: 41건 중 6건).
#   원래 이름은 subcategory 에 그대로 남으므로, 나중에 '통합공공임대'를 따로 떼고 싶으면 DB 값만 바꾸면 된다.
CATEGORY_ALIASES: dict[str, str] = {
    "매입임대": "매입·전세임대",
    "전세임대": "매입·전세임대",
    "공공임대": "국민임대",
    "통합공공임대": "국민임대",
}


def canonical_category(value: object) -> str:
    """분류 이름을 6종 중 하나로 맞춘다 — 모르는 이름이면 빈 문자열."""
    text = clean(value)
    if text in CATEGORIES:
        return text
    return CATEGORY_ALIASES.get(text, "")

# 유형별 키워드 — (단어, 가중치). 제목 3배, 본문 1배.
CATEGORY_KEYWORDS: dict[str, tuple[tuple[str, int], ...]] = {
    "행복주택": (("행복주택", 6), ("행복 주택", 6)),
    "신혼희망타운": (("신혼희망타운", 6), ("신혼 희망타운", 6)),
    "영구임대": (("영구임대", 6), ("영구 임대", 5)),
    "국민임대": (("국민임대", 6), ("국민 임대", 5)),
    "장기전세·안심주택": (
        ("장기전세", 6), ("장기안심", 5), ("안심주택", 5), ("보증금지원형", 4), ("전세형", 2),
        # 토지임대부·사회주택 — `[토지임대부 사회주택] 옥류서원 입주자 모집 공고문` 처럼
        # 유형 낱말 없이 제목이 시작해, SH 본문 템플릿의 '국민임대'만 잡혀 국민임대로 나갔다(2026-12-11)
        ("사회주택", 6), ("토지임대부", 5), ("두레주택", 5),
    ),
    "매입·전세임대": (
        ("매입임대", 6), ("전세임대", 6), ("매입 임대", 5), ("전세 임대", 5),
        ("다가구 매입", 4), ("수선유지", 2), ("기존주택", 3),
        # 2026-12-31 lh:…1247 — LH 가 매입·전세임대 중 건설개량형·매입형을 `집주인 임대주택` 이라 적는다.
        #   제목에 유형 낱말이 없다고 본문 개인정보 동의서 문구("행복주택 공급 시 …")의 6점이 이겨
        #   `/category/haengbok` 으로 들어갔다(같은 날 매입형 1248 은 매입임대 낱말이 있어 정상).
        ("집주인 임대주택", 6), ("집주인임대", 6),
    ),
}

# 같은 점수일 때 더 구체적인 유형을 먼저 (예: "행복주택 매입임대" → 행복주택)
PRIORITY = ("신혼희망타운", "행복주택", "국민임대", "영구임대", "장기전세·안심주택", "매입·전세임대")

# 제목에만 쓰이는 유형 표기 — 낱말 그대로 사전에 없어 점수를 못 받던 모양.
#   2026-12-19 lh:…1229: 제목 `충주시지역 국민(매입)임대주택 입주자 모집 공고` 에 사전 낱말(국민임대)이 없어
#   제목 점수 0 이 되고, 본문 한 문장 `장기임대주택(국민임대, 영구임대, 행복주택)` 이 세 유형 동점(6)이 되어
#   PRIORITY 가 행복주택을 골랐다(카드·/category/haengbok). 제목이 유형을 말하면 그것을 먼저 믿는다.
CATEGORY_TITLE_PATTERNS: dict[str, re.Pattern[str]] = {
    # LH 는 매입임대 중 국민임대 유형을 `국민(매입)임대`·`국민[매입]임대` 로 적는다.
    "국민임대": re.compile(r"국민\s*[\(\[]\s*매입\s*[\)\]]\s*임대|국민\s*매입\s*임대"),
}

# ── 정정·재공고 표시 ──────────────────────────────────────────
# LH·SH 는 같은 공고를 고칠 때 `[정정공고]` 를 붙인 글을 새로 올린다(원 공고는 그대로 남는다).
# 제목 표시를 떼고 같은 공고인지 비교하고(amendment_key), 표시가 두 번 붙은 제목은 한 번으로 줄인다
# (2026-12-05: `(정정공고)(정정공고)대전광역시 유성구…` — 같은 표시가 두 번 붙어 화면·llms.txt에 나왔다).
AMENDMENT_MARK = re.compile(r"[\[\(]\s*(?:정정|재공고|변경)\s*(?:공고)?\s*[\]\)]|(?:정정|변경)\s*공고|재공고")
# 정정판 제목에만 덧붙는 자격 수식어 — 원 공고와 같은 공고로 묶는 기준에서 뺀다.
#   2026-12-22 충주: 원 공고 `충주시지역 국민(매입)임대주택 입주자 모집 공고('26.12.18)` 와
#   정정판 `[정정공고]충주시지역 국민(매입)임대주택 자격완화 입주자 모집 공고('26.12.18)` 이
#   '자격완화' 한 낱말 차이로 다른 묶음이 되어 정정 승계(lh:…1229→1233)가 돌지 않았다.
AMENDMENT_MODIFIER = re.compile(r"(?:입주\s*)?자격\s*완화")


def is_amendment(name: object) -> bool:
    """제목이 정정·재공고·변경공고인지."""
    return bool(AMENDMENT_MARK.search(clean(name)))


# 제목 끝의 게시일 병기 — pipeline._label_rounds 가 같은 제목 공고 둘을 구분하려고 붙인다.
#   `20261207_부천시 행복주택 예비입주자 모집공고 (12.07 공고)`
# 이 표시가 붙은 채로 묶음 키를 만들면 원 공고와 정정 공고가 서로 다른 공고로 갈려
# 정정 승계가 돌지 않는다(2026-12-11: 부천 행복주택 `…1172` + `…1191` 이 나란히 노출).
ROUND_SUFFIX = re.compile(r"\s*[\(\[]\s*\d{1,2}\s*[.\-/]\s*\d{1,2}\s*(?:공고|모집)\s*[\)\]]\s*$")


def amendment_base_name(name: object) -> str:
    """제목에서 정정·재공고 표시, 자격완화 수식어, 끝의 게시일 병기를 뗀 기본 이름 — 같은 공고를 묶는 기준."""
    text = AMENDMENT_MARK.sub(" ", clean(name))
    text = AMENDMENT_MODIFIER.sub(" ", text)
    return clean(ROUND_SUFFIX.sub("", text))


def normalized_title(name: object) -> str:
    """정정 표시가 두 번 이상 붙은 제목을 한 번으로 줄인다.

    `(정정공고)(정정공고)대전광역시 유성구 국민임대…` → `(정정공고)대전광역시 유성구 국민임대…`
    첫 표시는 그대로 두고 뒤에 이어진 표시만 지운다(공고 이름 자체는 건드리지 않는다).
    """
    text = clean(name)
    marks = list(AMENDMENT_MARK.finditer(text))
    if len(marks) < 2 or marks[0].start() != 0:
        return text
    first = marks[0]
    # 첫 표시 뒤에 다른 글자가 나오기 전까지 이어진 표시는 모두 지운다
    end = first.end()
    while end < len(text):
        nxt = AMENDMENT_MARK.match(text, end)
        if not nxt:
            break
        end = nxt.end()
    rest = AMENDMENT_MARK.sub("", text[end:]).lstrip()
    return clean(first.group(0) + rest)


def amendment_key(
    name: object,
    region: object = "",
    district: object = "",
    complex_name: object = "",
    source: object = "",
) -> tuple[str, str, str, str, str]:
    """같은 공고 묶음 키 — 공사·시도·시군구·단지(표시 제거)·기본 이름이 모두 같으면 같은 공고의 정정판이다.

    공사(source)를 꼭 넣는다: LH·SH·GH 는 서로 다른 접수처·공고 번호를 쓰므로, 제목이 같아도
    한 공사의 정정공고가 다른 공사의 공고를 내리면 안 된다.
    """
    return (
        clean(source),
        clean(region),
        clean(district),
        amendment_base_name(complex_name),
        amendment_base_name(name),
    )

# DB(PostgREST)가 받지 못하는 제어문자 — \x00 하나가 섞이면 그 글 전체가 저장에 실패한다.
#   sh:314511(2026-12-08): 테이블 셀을 그대로 옮겨 적은 guide·checklist_docs 에 \x00 이 들어가
#   apply-refined 가 errors=1 로 끝나고 그 공고만 갱신되지 않았다. 줄바꿈(\n)·탭(\t)은 살린다.
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u0080-\u009f\ufeff]")
_WS = re.compile(r"[\s\u00a0]+")
_TAGS = re.compile(r"<[^>]+>")


def sanitize_text(value: object) -> str:
    """\x00·제어문자·BOM 을 지운 문자열 — DB 에 넣기 전 어느 단계에서든 통과시킨다."""
    text = str(value or "")
    if not text:
        return ""
    return _CONTROL.sub("", text)


def deep_sanitize(value: object) -> object:
    """dict·list 안까지 제어문자를 지운다 — DB payload 경계의 마지막 그물.

    2026-12-09: 2차 가공(refine)의 _clean 이 sanitize_text 를 거치지 않아, 표 셀을 그대로 옮긴
    guide·checklist_docs 에 \x00 이 섞여 들어갔다(sh:314511·sh:314431 — 매일 errors 2).
    해설을 만드는 곳을 하나씩 고치는 것과 별개로, 행을 실어 보내기 직전에 한 번 더 거른다.
    """
    if isinstance(value, str):
        return sanitize_text(value)
    if isinstance(value, dict):
        return {key: deep_sanitize(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [deep_sanitize(item) for item in value]
    return value


# 화면에서만 쓰는 코드 — 글자로 읽으면 안 되는 덩어리. 공고문 본문에는 지도보기·팝업 같은
# <script> 가 붙어 있고, strip_tags 는 태그만 지우므로 스크립트 내용이 본문·요약에 남는다.
#   LH 실제 사례: <li>입주예정월 : </li><script>function goGis0(){ … }</script>
#   → "입주예정 : function goGis0(){" 가 요약문에 그대로 실렸다 (2026-12-01 발견)
_DROP_BLOCKS = re.compile(r"(?is)<(script|style|noscript|template)\b[^>]*>.*?</\1\s*>")
_HTML_COMMENT = re.compile(r"(?s)<!--.*?-->")
# 줄 하나가 코드인지 — 원문에서 잘못 잘라 온 조각을 요약·값으로 쓰지 않게
_SCRIPT_LINE = re.compile(
    r"(?:\bfunction\s+[A-Za-z_$][\w$]*\s*\("
    r"|\bvar\s+[A-Za-z_$][\w$]*\s*="
    r"|\b(?:document|window|location|console)\s*\."
    r"|\bjavascript\s*:"
    r"|=>"
    r"|\b(?:alert|confirm|prompt)\s*\("
    r"|\bgetElementById\s*\()"
)
# 코드 조각의 흔적 — 위 패턴이 안 걸리는 대입문·괄호 덩어리도 요약이 되지 않게
_CODE_CHARS = re.compile(r"[{};]")
_DATE = re.compile(r"(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})")
_PERIOD = re.compile(
    # 라벨은 `접수기간`·`신청기간` 말고 `모집신청일`·`접수일` 처럼 '일'로 끝나는 표기도 있다
    #   (2026-12-10 sh-314619: "모집공고일 이후 상시 접수 (모집신청일: 2026년 12월 9일(수) ~ 2026년 12월 15일(화))")
    # 2026-12-28 sh:315392·315262: SH 상세 본문의 표 글자 추출이 라벨 글자 사이에 공백을 넣는다
    #   (`▷ 접 수 기 간 : 2026.12.28.(월) ~ 2027.01.04.(월) 까지`) — 라벨의 글자 사이 공백을 허용한다.
    #   `입주신청기간` 라벨은 가운데 `신청기간` 이 그대로 걸린다.
    r"(?:접\s*수|신\s*청)\s*(?:기\s*간|일\s*정|일)?\s*[:：]?\s*"
    r"(20\d{2}[.\-/년]\s*\d{1,2}[.\-/월]\s*\d{1,2}\s*일?\.?)\s*(?:\([^)]{0,12}\))?\s*(?:10:00)?\s*[~∼\-–]\s*"
    r"(?:(20\d{2})[.\-/년]\s*)?(\d{1,2})[.\-/월]\s*(\d{1,2})"
)
_DEADLINE = re.compile(
    r"(?:(20\d{2}[.\-/년]\s*\d{1,2}[.\-/월]\s*\d{1,2}\.?)\s*(?:\([^)]{0,8}\))?\s*(?:\d{2}:\d{2})?\s*(?:까지|마감)"
    r"|(?:마감일|공고마감일|접수\s*마감)\s*[:：]?\s*(20\d{2}[.\-/년]\s*\d{1,2}[.\-/월]\s*\d{1,2}))"
)

# 시·도 약칭과 표기 — web/lib/regions.ts 의 SIDO_ALIASES 와 같은 값이어야 한다
SIDO_ALIASES: dict[str, tuple[str, ...]] = {
    "서울": ("서울", "서울특별시", "서울시"),
    "부산": ("부산", "부산광역시"),
    "대구": ("대구", "대구광역시"),
    "인천": ("인천", "인천광역시"),
    "광주": ("광주", "광주광역시", "전남광주통합특별시"),
    "대전": ("대전", "대전광역시"),
    "울산": ("울산", "울산광역시"),
    "세종": ("세종", "세종특별자치시"),
    "경기": ("경기", "경기도"),
    "강원": ("강원", "강원도", "강원특별자치도"),
    "충북": ("충북", "충청북도"),
    "충남": ("충남", "충청남도"),
    "전북": ("전북", "전라북도", "전북특별자치도"),
    "전남": ("전남", "전라남도"),
    "경북": ("경북", "경상북도"),
    "경남": ("경남", "경상남도"),
    "제주": ("제주", "제주도", "제주특별자치도"),
}

# 시·군·구 이름 → 시·도. GH 는 "안양시", SH 는 "중랑구"처럼 시군구로만 적는다.
CITY_TO_SIDO: dict[str, str] = {
    # 경기 (31개 시군)
    "수원": "경기", "성남": "경기", "고양": "경기", "용인": "경기", "부천": "경기", "안산": "경기",
    "안양": "경기", "남양주": "경기", "화성": "경기", "평택": "경기", "의정부": "경기", "시흥": "경기",
    "파주": "경기", "광명": "경기", "김포": "경기", "군포": "경기", "광주시": "경기", "이천": "경기",
    "양주": "경기", "오산": "경기", "구리": "경기", "안성": "경기", "포천": "경기", "의왕": "경기",
    "하남": "경기", "여주": "경기", "동두천": "경기", "과천": "경기", "양평": "경기", "고양시": "경기",
    "가평": "경기", "연천": "경기",
    # 서울 자치구
    "종로": "서울", "중구": "서울", "용산": "서울", "성동": "서울", "광진": "서울", "동대문": "서울",
    "중랑": "서울", "성북": "서울", "강북": "서울", "도봉": "서울", "노원": "서울", "은평": "서울",
    "서대문": "서울", "마포": "서울", "양천": "서울", "강서": "서울", "구로": "서울", "금천": "서울",
    "영등포": "서울", "동작": "서울", "관악": "서울", "서초": "서울", "강남": "서울", "송파": "서울",
    "강동": "서울",
    # 광역시
    "부산진": "부산", "해운대": "부산", "사상": "부산", "기장": "부산",
    "수성": "대구", "달서": "대구", "달성": "대구",
    "미추홀": "인천", "연수": "인천", "남동": "인천", "부평": "인천", "계양": "인천",
    "유성": "대전", "대덕": "대전",
    "울주": "울산",
    "청주": "충북", "충주": "충북", "제천": "충북",
    "천안": "충남", "아산": "충남", "서산": "충남", "당진": "충남",
    "전주": "전북", "익산": "전북", "군산": "전북",
    "목포": "전남", "순천": "전남", "여수": "전남",
    "포항": "경북", "구미": "경북", "경주": "경북",
    "창원": "경남", "김해": "경남", "진주": "경남", "양산": "경남",
    "제주시": "제주", "서귀포": "제주",
}

# 전라남도 시·군 — "영암군"처럼 시·도 없이 시군구만 적힌 주소도 전남으로 간다
JEOUNNAM_CITIES: tuple[str, ...] = (
    "목포", "여수", "순천", "나주", "광양",
    "담양", "곡성", "구례", "고흥", "보성", "화순", "장흥", "강진", "해남", "영암",
    "무안", "함평", "영광", "장성", "완도", "진도", "신안",
)
CITY_TO_SIDO.update({name: "전남" for name in JEOUNNAM_CITIES})

# 2026년 통합 특별시 표기 — "전남광주통합특별시 영암군"을 광주로 굳히면 영암군 공고가 광주로 나간다.
# 통합특별시는 뒤에 온 시군구로 소속을 가른다(영암군→전남, 광산구→광주). 모르는 시군구일 때만 광주.
TONGHAP_ALIAS = "전남광주통합특별시"
# 통합특별시 안의 광주광역시 관할 구
TONGHAP_GWANGJU_GU: frozenset[str] = frozenset({"동구", "서구", "남구", "북구", "광산구"})


def clean(value: object) -> str:
    if value is None:
        return ""
    return _WS.sub(" ", sanitize_text(value)).strip()


def clean_lines_text(value: object, *, limit: int | None = None) -> str:
    """줄바꿈을 남긴 채 정리한다 — 요약·일정은 줄 단위로 읽어야 문장 하나를 고를 수 있다.

    `clean` 은 줄바꿈을 공백으로 바꿔 본문 전체를 한 줄로 만든다. 그러면 `_summary` 가
    "20~160자 줄"을 찾지 못해 제목이나 금액만 남는다(2026-12-10 sh-314619).
    """
    text = sanitize_text(value)
    lines = [clean(line) for line in str(text).splitlines()]
    joined = "\n".join(line for line in lines if line)
    return joined[:limit] if limit else joined


def looks_like_script(value: object) -> bool:
    """원문 JS/HTML 조각이 섞인 문자열인지 — 요약·해설 값으로 쓰기 전에 거른다."""
    text = clean(value)
    if not text:
        return False
    if _SCRIPT_LINE.search(text):
        return True
    # `a = (b / 2) - (c / 2);` 처럼 함수 이름 없이 남은 코드 줄도 있다
    if len(text) >= 24 and len(_CODE_CHARS.findall(text)) >= 2:
        return True
    return False


def strip_tags(value: object) -> str:
    if value is None:
        return ""
    text = _DROP_BLOCKS.sub(" ", sanitize_text(value))
    text = _HTML_COMMENT.sub(" ", text)
    text = re.sub(r"(?i)<br\s*/?>", "\n", text)
    text = re.sub(r"(?i)</(p|li|tr|div|h[1-6]|td|th)\s*>", "\n", text)
    text = _TAGS.sub("", text)
    text = html.unescape(text).replace("\u00a0", " ")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in text.splitlines()]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(line for line in lines if line)).strip()


def html_to_text(value: object, *, limit: int | None = None) -> str:
    out = strip_tags(value)
    if limit and len(out) > limit:
        out = out[: limit - 1].rstrip() + "…"
    return out


# 연도가 이 범위를 벗어나면 날짜로 보지 않는다 — `9999.01.01` 같은 자리표시(2026-12-04),
# 마감 계산에서 D-day 9,999 가 되던 값(2026-12-07). web/lib/deadline.ts 의 기준과 같다.
PLAUSIBLE_MIN_YEAR = 2000
PLAUSIBLE_AHEAD = 3


def plausible_year(year: int, today: dt.date | None = None) -> bool:
    """실제 공고에 쓰일 수 있는 연도인가 — 2000 ~ 올해+3."""
    today = today or dt.date.today()
    return PLAUSIBLE_MIN_YEAR <= year <= today.year + PLAUSIBLE_AHEAD


def ymd(value: object) -> str | None:
    """'2026.03.31.' / '2026-11-30' / '2026년 3월 5일' → 'YYYY-MM-DD'."""
    if not value:
        return None
    match = _DATE.search(str(value))
    if not match:
        return None
    year, month, day = (int(part) for part in match.groups())
    # 9999.01.01 같은 자리표시 날짜 — 실제 접수일이 아니므로 버린다(2026-12-04 데이터 이상값)
    if not plausible_year(year):
        return None
    try:
        return dt.date(year, month, day).isoformat()
    except ValueError:
        return None


# 일정 값에 날짜가 있는지 — "당첨자 발표"처럼 라벨만 다음 줄로 넘어온 값을 일정으로 쓰지 않기 위한 기준.
#   공고문 표는 머리글 줄과 값 줄이 따로 있어, 정규식이 머리글 다음 줄의 **다른 라벨**을 값으로 잡았다
#   (2026-12-07 sh-314336: '당첨자 발표' 값이 '서류심사 대상자 조회').
_DATE_TOKEN = re.compile(r"\d{4}\s*[.\-/년]\s*\d{1,2}|\d{1,2}\s*[.월]\s*\d{1,2}\s*일?")


# 일정 값 앞에 남는 표 머리글 — `당첨자발표일 : 9999.01.01`, `서류제출대상자발표 : 2026.12.05`
#   (2026-12-08 sh-314511 화면에 "당첨자발표일 : 9999.01.01"이 그대로 나갔다)
_SCHEDULE_LABEL = re.compile(r"^(?:[가-힣A-Za-z][가-힣A-Za-z·/\s]{1,18})\s*[:：]\s*")
# 값 안의 날짜 하나 — 연도가 붙은 것만 연도를 검사한다(`12.05` 처럼 연도가 생략된 표기가 흔하다)
_FULL_DATE = re.compile(r"(\d{4})\s*[.\-/년]\s*\d{1,2}\s*[.\-/월]\s*\d{1,2}")
_DANGLING_SEP = re.compile(r"^\s*[~∼\-–,·]\s*|\s*[~∼\-–,·]\s*$")
# 날짜를 걷어 낸 자리에 남는 꼬리 라벨 — `2026.12.05 당첨자발표일 :`
_TRAILING_LABEL = re.compile(r"\s*[가-힣A-Za-z][가-힣A-Za-z·/\s]{1,18}\s*[:：]\s*$")


def _drop_implausible_dates(text: str) -> str:
    """`9999.01.01` 같은 자리표시 날짜를 값에서 덜어 낸다 — `2026.12.01 ~ 9999.12.31` → `2026.12.01`."""
    def _keep(match: re.Match[str]) -> str:
        return match.group(0) if plausible_year(int(match.group(1))) else ""

    cleaned = _FULL_DATE.sub(_keep, text)
    if cleaned == text:
        return text
    cleaned = re.sub(r"\s{2,}", " ", cleaned)
    while True:
        shorter = _DANGLING_SEP.sub("", cleaned).strip()
        shorter = _TRAILING_LABEL.sub("", shorter).strip()
        if shorter == cleaned:
            return cleaned
        cleaned = shorter


def schedule_value(value: object) -> str:
    """일정 표에서 뽑은 값 — 라벨 접두와 자리표시 날짜를 걷어 내고, 남은 날짜가 없으면 일정이 아니다."""
    text = clean(value)
    if not text:
        return ""
    stripped = _SCHEDULE_LABEL.sub("", text)
    # 접두를 떼면 날짜부터 시작하는 값만 쓴다 — `계약 기간 : 2026.12.01` 은 떼고,
    # `접수 2026.12.01` 처럼 라벨이 붙은 문장은 그대로 둔다(콜론이 없으면 접두가 아니다)
    if stripped != text and _DATE_TOKEN.search(stripped):
        text = stripped
    text = _drop_implausible_dates(text).strip(" :：")
    if not text or not _DATE_TOKEN.search(text):
        return ""
    return text


# 값이 아니라 **다른 일정 라벨이 붙은 줄** — `서류제출대상자 발표일 : 2026.12.18`
_SCHEDULE_ROW_LABEL = re.compile(r"^[가-힣A-Za-z][가-힣A-Za-z·/\s]{1,18}\s*[:：]")


def looks_like_schedule_label(value: object) -> bool:
    """값이 아니라 표의 다른 칸 이름인가 — `서류제출대상자 발표일 : 2026.12.18`.

    일정 칸이 비어 있는 표를 정규식으로 읽다 보면 다음 줄의 다른 일정이 값으로 들어온다.
    `schedule_value` 는 라벨을 떼고 남는 날짜를 쓰므로, 이런 줄은 떼기 전에 걸러야 한다.
    """
    return bool(_SCHEDULE_ROW_LABEL.match(clean(value)))


def schedule_cell(text: object, label: str, *, blocked_before: tuple[str, ...] = ()) -> str:
    r"""공급일정 표 한 칸의 값 — **같은 줄**에 적힌 값만 쓴다.

    2026-12-12 (lh:…1156·1157·1160·1163·1186·1154): LH청약플러스 공급일정은 접수기간 칸이
    비어 있으면 다음 줄에 다른 일정이 붙는다.

        접수기간 :
        서류제출대상자 발표일 : 2026.12.18
        서류접수기간 : 2026.12.21 ~ 2026.12.23

    `라벨\s*[:：]\s*([^\n]{0,60})` 의 `\s*` 는 줄바꿈도 먹어서, 그 날짜가 모집 일정 표의
    **접수 기간 2026.12.18** 로 나갔다(같은 화면의 `접수 마감 2026-12-16` 과 어긋남).
    값이 다음 줄에 있어도 그 줄이 **날짜로 시작할 때만** 쓴다 — 라벨로 시작하면 다른 칸이다.

    blocked_before: 이 말 바로 뒤에 붙은 라벨은 보지 않는다(`서류`+`접수기간` = 서류 제출 기간).
    """
    body = str(text or "")
    if not body:
        return ""
    for match in re.finditer(re.escape(label) + r"[ \t]*[:：][ \t]*([^\n]{0,60})", body):
        head = body[max(0, match.start() - 6) : match.start()].rstrip()
        if any(head.endswith(word) for word in blocked_before):
            continue
        value = match.group(1).strip()
        if not value:
            # 칸이 비었을 때만 다음 줄을 본다 — 날짜로 시작하는 줄이면 그게 값이다
            following = body[match.end() :].split("\n")
            value = following[1].strip() if len(following) > 1 else ""
            if not value or not _DATE_TOKEN.match(value):
                return ""
        if looks_like_schedule_label(value):
            return ""
        return schedule_value(value)
    return ""


def after_announcement(period: object, announcement: object) -> str:
    """서류 제출 기간의 시작일이 '서류제출 대상자 발표일'과 같으면 다음 날로 옮긴다.

    2026-12-17 점검 — 공사 화면의 일정 표가 **발표일을 서류 제출 시작일로** 적어 둔 글이 있었다.
      · `gh:930` 발표 `2026.12.28 17:00` · 서류제출 `2026.12.28 10:00 ~ 2027.01.06 17:00`
        (공고문·FAQ·안내사항은 `‘26.12.29.~‘27.1.6.` — 발표보다 먼저 서류를 받을 수는 없다)
      · `lh:…1210` 발표 `2027.01.12` · 서류접수 `2027.01.12 ~ 2027.01.15`
        (공고문 표는 `‘27.01.13.(수) ~ 01.15.(금)`)
    두 경우 모두 시작일이 발표일과 같은 날이라, 표 그대로 두면 화면이 "발표 전에 서류를 내라"고 한다.
    발표일과 같은 날짜로 시작하는 기간만 하루 뒤로 옮기고, 그 밖의 값은 건드리지 않는다.
    """
    text = clean(period)
    announced = all_dates(announcement)
    days = all_dates(text)
    if not text or not announced or not days:
        return text
    if days[0] != announced[0]:
        return text
    try:
        moved = (dt.date.fromisoformat(days[0]) + dt.timedelta(days=1)).isoformat()
    except ValueError:
        return text
    # 표기 모양(점·붙임표)을 그대로 두고 날짜 글자만 바꾼다
    match = _DATE.search(text)
    if not match:
        return text
    shown = match.group(0)
    sep = "." if "." in shown else ("-" if "-" in shown else ".")
    year, month, day = moved.split("-")
    replacement = f"{year}{sep}{month}{sep}{day}"
    if shown.endswith("."):
        replacement += "."
    return text[: match.start()] + replacement + text[match.end() :]


# 공고문이 서류 제출 시작을 '발표일 당일 16:00'처럼 적은 줄 — `인터넷: 27.01.18(월) 16:00 ~ 27.01.22(금) 16:00`
_DOC_TIME_RANGE = re.compile(
    r"(?:인터넷|현장|방문|등기\s*우편|우편)\s*(?:\([^)\n]{0,12}\))?\s*[:：]?\s*[‘'\"\[\(]?\s*"
    r"((?:20)?\d{2}\s*[.\-/]\s*\d{1,2}\s*[.\-/]\s*\d{1,2})"
    r"\.?\s*(?:\([가-힣]\))?\s*(\d{1,2}\s*:\s*\d{2})"
    r"\s*[~∼]\s*((?:20)?\d{2}\s*[.\-/]\s*\d{1,2}\s*[.\-/]\s*\d{1,2})"
)


def _year4(value: str) -> str:
    text = re.sub(r"\s+", "", value)
    if re.match(r"^\d{2}[.\-/]", text):
        text = "20" + text
    return text


def same_day_document_period(notice: object, period: object, announcement: object) -> str:
    """공고문이 서류 제출 시작을 '발표일 당일 16:00'처럼 적으면 시작일을 그 날로 되돌린다.

    2026-12-18 lh:…1215: LH 상세 표는 `서류접수기간 : 2027.01.18 ~ 2027.01.22`(발표일 2027.01.18)인데
    `after_announcement` 가 하루 뒤로 옮겨 `2027.01.19 ~ 2027.01.22` 로 나갔다. 공고문은
    `인터넷: 27.01.18(월) 16:00 ~ 27.01.22(금) 16:00` — 발표(16:00 이후)와 같은 시각부터 받는다.

    상세 표가 발표일 다음 날로 옮겨 둔 기간이고, 공고문에 발표일 당일 시각이 찍힌 시작이 있으면
    그 날짜로 되돌린다. 그 밖에는 지금 값을 그대로 둔다.
    """
    text = clean(period)
    days = all_dates(text)
    announced = all_dates(announcement)
    if not text or not days or not announced:
        return text
    try:
        shifted = dt.date.fromisoformat(announced[0]) + dt.timedelta(days=1)
    except ValueError:
        return text
    if days[0] != shifted.isoformat():
        return text
    for match in _DOC_TIME_RANGE.finditer(str(notice or "")):
        if ymd(_year4(match.group(1))) != announced[0]:
            continue
        if ymd(_year4(match.group(3))) != days[-1]:
            continue
        shown_match = _DATE.search(text)
        if not shown_match:
            break
        shown = shown_match.group(0)
        sep = "." if "." in shown else ("-" if "-" in shown else ".")
        start = dt.date.fromisoformat(announced[0])
        replacement = f"{start.year}{sep}{start.month:02d}{sep}{start.day:02d}"
        return text[: shown_match.start()] + replacement + text[shown_match.end() :]
    return text


def plausible_move_in(value: object, *, today: dt.date | None = None) -> bool:
    """입주예정월로 쓸 수 있는 값인가 — 이미 지난 연·월은 입주 예정일 수 없다(2026-12-17 gh:930).

    `gh:930` 은 공고일 2026.12.11 · 당첨자 발표 2027.04.23 인데 입주예정월이 `2026.04` 로 적혀
    화면 '모집 일정'에 이미 지나간 달이 나갔다(같은 양식 `gh:931` 은 `2027.04`). 공사 화면의
    오기·작년 공고문 복사가 원인이므로 값을 지어내지 않고 그 행만 싣지 않는다.
    '미정'·'추후'·글자 값은 판단하지 않는다(True).
    """
    text = clean(value)
    if not text:
        return False
    match = re.search(r"(20\d{2})\s*[.\-/년]?\s*(\d{1,2})?", text)
    if not match:
        return True
    year = int(match.group(1))
    month = int(match.group(2)) if match.group(2) else None
    if not plausible_year(year, today):
        return False
    if month is None:
        return True
    if not 1 <= month <= 12:
        return False
    now = today or dt.date.today()
    return (year, month) >= (now.year, now.month)


def aligned_period(value: object, start: object, end: object) -> str:
    """일정 표에서 읽은 접수 기간을 접수 시작·마감(apply_start·apply_end)과 맞춘다.

    2026-12-12: 표의 접수 기간이 `2026.12.18`(서류제출대상자 발표일)로 잘못 잡힌 글이
    접수 마감 `2026-12-16` 과 나란히 나갔다. 접수 시작·마감은 첨부 공고문에서 읽은 값이라
    표 값이 그 두 날짜를 하나도 담고 있지 않으면 표 대신 그 구간을 쓴다.
    두 값이 같은 날짜를 가리키면(요일·시각이 붙은 표기 등) 표 값을 그대로 둔다.
    """
    text = clean(value)
    start_iso = ymd(start)
    end_iso = ymd(end)
    if not start_iso or not end_iso:
        return text
    days = set(all_dates(text))
    if start_iso in days or end_iso in days:
        return text
    return f"{start_iso.replace('-', '.')} ~ {end_iso.replace('-', '.')}"


def all_dates(value: object) -> list[str]:
    if not value:
        return []
    out: list[str] = []
    for match in _DATE.finditer(str(value)):
        try:
            out.append(dt.date(*(int(p) for p in match.groups())).isoformat())
        except ValueError:
            continue
    return out


# ── 일정 원문 대조 (2026-12-20 lh:…1170) ────────────────────────
# LH 상세의 공급일정 표와 첨부 공고문의 같은 발표일이 다를 때가 있다 (1170: 상세 2027.04.23 · 공고문 2027.04.30).
#   상세 표의 날짜가 공고문 어디에도 없으면 공고문의 같은 라벨 옆 날짜를 찾아 그것으로 맞춘다.
_SCHEDULE_NOTICE_LABELS: dict[str, tuple[str, ...]] = {
    "당첨자발표": (
        "당첨자발표일", "당첨자 발표일", "당첨자발표", "당첨자 발표",
        "예비입주자 발표", "예비입주자발표", "예비자 발표", "발표일",
    ),
    "서류제출대상자발표": ("서류제출대상자 발표", "서류제출 대상자 발표", "서류제출대상자발표", "서류심사대상자 발표"),
    "서류제출": ("서류제출 기간", "서류 제출 기간", "서류제출기간", "서류제출", "서류 제출"),
    "접수": ("신청기간", "신청 기간", "접수기간", "접수 기간"),
    # 2026-12-29 lh:…1241: 맨 앞 일정 흐름표의 `계약체결 ‘27.01.18.~22.` 는 접수 기간이 라벨과 짝이 어긋난 것이고,
    #   실제 계약 기간은 `계약기간 : ’27.06.15.(화) 10:00 ~ 06.17.(목) 16:00` 에 있다 — 계약기간 라벨을 먼저 본다.
    "계약": ("계약기간", "계약체결일", "계약 체결일", "계약체결", "계약 체결"),
}
# 네 자리 연도와 `'27.04.30` 같은 두 자리 연도 표기 — 공고문은 두 자리 연도를 흔히 쓴다
_NOTICE_DATE = re.compile(r"(?:(20\d{2})|['‘’]?(\d{2}))\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})")
# 축약 끝 날짜 — `‘27.06.15.~17.` · `’27.02.10.(수) 10:00 ~ 12.(금)` · `‘27.06.15.(화) ~ 06.17.(목)`
#   2026-12-29 lh:…1241: 끝이 일만(17·12) 오거나 월.일만(06.17) 와서 `_NOTICE_DATE` 가 못 읽었다 →
#   앞 날짜의 해·월을 채워 넣는다. 월·일이 앞 날짜보다 이르면 해를 넘긴 것이다.
_NOTICE_ABBR_RANGE = re.compile(
    r"(?:(20\d{2})|['‘’]?(\d{2}))\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})"
    r"(?:\s*\.)?\s*(?:\([^)]{0,6}\))?"
    r"(?:\s*\d{1,2}\s*[:시]\s*\d{1,2}(?:\s*분)?)?"
    r"\s*[~∼\-–—]\s*(?:\([^)]{0,6}\))?\s*"
    r"(?:(\d{1,2})\s*[.\-/]\s*)?(\d{1,2})(?!\d)(?!\s*[:시])"
)
# 구간 `~` 뒤의 축약 끝 날짜 — `12.(금)`·`06.17.(목)`
_RANGE_END_ABBR = re.compile(r"(?:(\d{1,2})\s*[.\-/]\s*)?(\d{1,2})(?!\d)(?!\s*[:시])")


def _notice_iso(match: re.Match[str]) -> str | None:
    year = int(match.group(1)) if match.group(1) else 2000 + int(match.group(2))
    if not plausible_year(year):
        return None
    try:
        return dt.date(year, int(match.group(3)), int(match.group(4))).isoformat()
    except ValueError:
        return None


def _abbr_end_iso(start_year: int, start_month: int, start_day: int, month_text: str | None, day_text: str) -> str | None:
    """앞 날짜의 해·월을 이어받아 축약 끝 날짜를 ISO 로 — 잘못된 날짜면 None."""
    month = int(month_text) if month_text else start_month
    day = int(day_text)
    year = start_year + (1 if (month, day) < (start_month, start_day) else 0)
    try:
        return dt.date(year, month, day).isoformat()
    except ValueError:
        return None


def _notice_range_ends(body: str) -> set[str]:
    """`‘27.06.15.~17.`·`’27.02.10.(수) 10:00 ~ 12.(금)` 같은 축약 구간의 끝 날짜 → ISO 집합."""
    out: set[str] = set()
    for match in _NOTICE_ABBR_RANGE.finditer(body):
        year = int(match.group(1)) if match.group(1) else 2000 + int(match.group(2))
        if not plausible_year(year):
            continue
        end = _abbr_end_iso(year, int(match.group(3)), int(match.group(4)), match.group(5), match.group(6))
        if end:
            out.add(end)
    return out


def notice_dates(text: object) -> set[str]:
    """공고문 글 속 날짜(네 자리 연도 + `'27.04.30` 같은 두 자리 연도 + 축약 끝 날짜) → ISO 집합."""
    body = str(text or "")
    out: set[str] = set()
    for match in _DATE.finditer(body):
        try:
            out.add(dt.date(*(int(part) for part in match.groups())).isoformat())
        except ValueError:
            continue
    for match in _NOTICE_DATE.finditer(body):
        day = _notice_iso(match)
        if day:
            out.add(day)
    out.update(_notice_range_ends(body))
    return out


def notice_schedule_date(text: object, key: str) -> str | None:
    """공고문에서 일정 라벨(`당첨자발표일`·`발표일`…) 바로 뒤 같은 줄에 적힌 날짜 하나 (ISO)."""
    body = str(text or "")
    for label in _SCHEDULE_NOTICE_LABELS.get(key, ()):
        for found in re.finditer(re.escape(label), body):
            line_end = body.find("\n", found.end())
            tail = body[found.end() : (line_end if line_end != -1 else len(body))][:48]
            match = _NOTICE_DATE.search(tail)
            if match:
                day = _notice_iso(match)
                if day:
                    return day
    return None


# 연도 없는 날짜 `1.11(월)` — lh:…1225 모집일정은 `1.4(월) ~ 1.6(수)`·`1.11(월) ~ 1.13(수)` 처럼 연도를 뺸다.
_MONTH_DAY = re.compile(r"(?<![\d.])(\d{1,2})\s*[.\-/]\s*(\d{1,2})(?!\d)(?!\.\d)")
# 날짜 뒤 구간 연결(`1.11(월) ~ 1.13(수)` · `1.11.~1.13.` · `’27.06.15.(화) 10:00 ~ 06.17.(목)`)
_RANGE_AFTER = re.compile(
    r"^\s*\.?\s*(?:\([^)]{1,6}\))?\s*"
    r"(?:\d{1,2}\s*[:시]\s*\d{1,2}(?:\s*분)?\s*)?"
    r"[~∼\-–—]\s*(?:\([^)]{1,6}\))?\s*"
)


def _closest_date(month: int, day: int, anchor: dt.date) -> dt.date | None:
    """연도 없는 `M.D` 를 기준 날짜와 가장 가까운 해로 (2026-12-24 공고의 `1.11` → 2027-01-11)."""
    candidates: list[dt.date] = []
    for year in (anchor.year - 1, anchor.year, anchor.year + 1):
        try:
            candidates.append(dt.date(year, month, day))
        except ValueError:
            continue
    if not candidates:
        return None
    return min(candidates, key=lambda value: abs((value - anchor).days))


def _tail_period(tail: str, anchor: dt.date | None) -> list[str]:
    """라벨 뒤 같은 줄에서 날짜 하나만, `~` 로 이어졌으면 구간을 읽는다."""
    first = _NOTICE_DATE.search(tail)
    if first:
        day = _notice_iso(first)
        if day:
            rest = tail[first.end() :]
            joined = _RANGE_AFTER.match(rest)
            if joined:
                second = _NOTICE_DATE.search(rest, joined.end())
                if second:
                    end_day = _notice_iso(second)
                    if end_day:
                        return [day, end_day]
                # `~ 12.(금)`·`~ 06.17.(목)` — 끝 날짜가 축약돼 있다 (2026-12-29 lh:…1241)
                abbr = _RANGE_END_ABBR.match(rest[joined.end() :])
                if abbr:
                    year = int(first.group(1)) if first.group(1) else 2000 + int(first.group(2))
                    end_day = _abbr_end_iso(year, int(first.group(3)), int(first.group(4)), abbr.group(1), abbr.group(2))
                    if end_day:
                        return [day, end_day]
            return [day]
    if anchor is None:
        return []
    for match in _MONTH_DAY.finditer(tail):
        got = _closest_date(int(match.group(1)), int(match.group(2)), anchor)
        if not got:
            continue
        rest = tail[match.end() :]
        joined = _RANGE_AFTER.match(rest)
        if joined:
            second = _MONTH_DAY.search(rest, joined.end())
            if second:
                end_date = _closest_date(int(second.group(1)), int(second.group(2)), anchor)
                if end_date:
                    return [got.isoformat(), end_date.isoformat()]
        return [got.isoformat()]
    return []


def notice_schedule_period(text: object, key: str, *, anchor: object = None) -> str | None:
    """공고문의 일정 라벨 바로 뒤 같은 줄에 적힌 날짜·구간 — `2027.01.11 ~ 2027.01.13` · `2027.04.30`.

    2026-12-26 lh:…1225: 공고문은 `대상자 서류제출 | 1.11(월) ~ 1.13(수)` 인데 상세 표는 `2027.01.11 ~ 2027.11.13`
    (1.13 → 11.13 오타)이었다. 예전 `notice_schedule_date` 는 연도가 붙은 날짜 하나만 읽어 이 구간을 못 고쳤다.
    기준 날짜(anchor — 지금 일정 값의 첫 날)를 주면 연도 없는 `M.D` 도 가장 가까운 해로 붙여 읽는다.
    """
    body = str(text or "")
    anchor_date: dt.date | None = None
    if anchor:
        try:
            anchor_date = dt.date.fromisoformat(ymd(anchor) or "")
        except ValueError:
            anchor_date = None
    for label in _SCHEDULE_NOTICE_LABELS.get(key, ()):
        for found in re.finditer(re.escape(label), body):
            line_end = body.find("\n", found.end())
            tail = body[found.end() : (line_end if line_end != -1 else len(body))][:48]
            # `서류제출 대상자 발표 | 1.8` 은 서류제출이 아니라 서류제출대상자발표 날짜다
            if re.match(r"\s*대상자\s*(?:발표|선정)", tail):
                continue
            days = _tail_period(tail, anchor_date)
            if not days:
                continue
            if len(days) == 1:
                return days[0].replace("-", ".")
            first, last = sorted(days)[:2]
            if label == "계약기간":
                # 집주인-LH 임대차 계약기간(여러 해)은 모집 일정의 계약 체결 기간이 아니다 (lh:…1166)
                try:
                    if (dt.date.fromisoformat(last) - dt.date.fromisoformat(first)).days > 366:
                        continue
                except ValueError:
                    pass
            return f"{first.replace('-', '.')} ~ {last.replace('-', '.')}"
    return None


def reconcile_schedule_with_notice(notice: object, schedule: dict[str, str]) -> dict[str, str]:
    """상세 표에서 읽은 일정 날짜가 첨부 공고문과 어긋나면 공고문의 같은 라벨 날짜·구간으로 바꾼다.

    2026-12-20 lh:…1170: LH 상세 공급일정은 `당첨자발표일 : 2027.04.23` 인데 공고문·해설(4.30)과
    달랐다. 상세 표의 날짜가 공고문에 없을 때만 바꾸고, 공고문에 있으면 건드리지 않는다.
    2026-12-26 lh:…1225: `서류제출 2027.01.11 ~ 2027.11.13` 은 시작일만 공고문에 있고 종료일(11.13)이
    틀렸다. 예전에는 날짜가 **하나라도** 공고문에 있으면 항목 전체를 건너뛰어 이 오타가 남았다 —
    **모든** 날짜가 공고문에 있을 때만 건드리지 않고, 하나라도 어긋나면 공고문의 같은 라벨 구간을 쓴다.
    """
    if not isinstance(schedule, dict) or not schedule:
        return schedule
    known = notice_dates(notice)
    if not known:
        return schedule
    fixed = dict(schedule)
    changed = False
    for key, value in schedule.items():
        days = sorted(notice_dates(value))
        if not days or all(day in known for day in days):
            continue
        period = notice_schedule_period(notice, key, anchor=days[0])
        if period:
            period_days = sorted(notice_dates(period))
            # 공고문이 구간을 주면 그 구간으로 맞춘다 — 날짜 하나만 줏었을 때는 예전처럼
            # 이미 값에 있는 날짜면 건너뛴다(`2027.01.04부터 2027.01.06까지` 의 첫 날만 읽은 경우)
            if period_days != days and not (len(period_days) == 1 and period_days[0] in days):
                fixed[key] = period
                changed = True
            continue
        # 공고문에 같은 라벨 구간이 없을 때는 예전 규칙 — 날짜가 하나도 공고문에 없을 때만 단일 날짜로 바꾼다
        if any(day in known for day in days):
            continue
        found = notice_schedule_date(notice, key)
        if found and found not in days:
            fixed[key] = found.replace("-", ".")
            changed = True
    return fixed if changed else schedule


# '접수기간' 앞에 붙어 있으면 신청 기간이 아닌 말 — 매입임대 공고는 접수기간이 비어 있고
#   '서류접수기간 : 2026. 12. 04. ~ 12. 09.' 만 적혀 있어, 그것을 신청 기간으로 읽으면
#   마감된 공고가 "D-5 신청 가능"으로 보인다 (2026-12-04 lh-2015122300021072 에서 발견)
#   2026-12-16: 라벨 앞 6자만 보던 규칙이 SH 의 '모집공고/서류접수 2026.12.15.~2027.01.03.' 까지
#   서류제출기간으로 오인해 모집기간을 통째로 비웠다(sh:314905·314336·314244 — 카드가 '기간 확인'으로
#   남고 마감돼도 내려가지 않았다). '기간·일정'이 붙은 라벨만 서류제출기간으로 본다 — SH 는
#   '서류접수'를 신청 접수(모집기간)라는 뜻으로 쓴다.
_PERIOD_NOT_APPLY = re.compile(r"서류\s*(?:제출|접\s*수)?\s*(?:기\s*간|일\s*정)\s*[:：]?\s*$")


def parse_period(text: object) -> tuple[str | None, str | None]:
    """본문에서 '접수기간 2026. 12. 07. ~ 2026. 12. 09.' 같은 구간을 찾는다.

    '서류접수기간'은 신청 기간이 아니라 서류 제출 기간이라 건너뛴다.
    """
    body = clean(text)
    for match in _PERIOD.finditer(body):
        # 라벨까지 붙여 본다 — '서류접수기간 : 2026…' 은 라벨이 '접수'에서 시작해 앞 6자에 '서류'만 남는다
        if _PERIOD_NOT_APPLY.search(body[max(0, match.start() - 14) : match.start(1)]):
            continue
        start = ymd(match.group(1))
        year = match.group(2) or (start[:4] if start else "")
        end = ymd(f"{year}.{match.group(3)}.{match.group(4)}") if year else None
        return start, end
    return None, None


def parse_deadline(text: object) -> str | None:
    body = clean(text)
    for match in _DEADLINE.finditer(body):
        around = body[max(0, match.start() - 40) : match.end() + 24]
        # "당첨자 발표 14일 전인 2027.07.02. 00:00까지 수정 가능" — 인적사항 수정 기한은 접수 마감이 아니다
        # (2026-12-22 sh:315155: 이 문장이 접수 마감으로 잡혀 D-192·7월 2일까지로 보였다)
        if re.search(r"수정\s*가능|변경\s*가능|수정\s*기한|14\s*일\s*전", around):
            continue
        return ymd(match.group(1) or match.group(2) or "")
    return None


# 공고문 표에서 신청 접수를 가리키는 칸 — `청약신청 | 12.14(월) 10:00 ~ …`, `신청접수 (PC,모바일)`
_APPLY_CELL = re.compile(r"^(?:청약\s*신청|신청\s*접수|인터넷\s*신청|온라인\s*신청|인터넷\s*접수)")
_TABLE_ARROW = ("⇨", "→", "⇒", "➡", "▶")
# `12.14(월) 10:00 ~ 12.16(수) 16:00` · `2026.12.15.(화) 10:00 ~16:00` · `12.14 ~ 12.16`
_SHORT_RANGE = re.compile(
    r"(?:(20\d{2})\s*[.년]\s*)?(\d{1,2})\s*[.월]\s*(\d{1,2})\s*일?\s*\.?\s*(?:\([^)]{0,8}\))?\s*"
    r"(?:\d{1,2}\s*:\s*\d{2}\s*)?[~∼\-–]\s*"
    r"(?:(20\d{2})\s*[.년]\s*)?(\d{1,2})\s*[.월]\s*(\d{1,2})"
)
_SHORT_DAY = re.compile(r"(?:(20\d{2})\s*[.년]\s*)?(\d{1,2})\s*[.월]\s*(\d{1,2})\s*일?")
# 연도를 두 자리로 적은 표기 — `26.12.14`, `26.12.14 ~ 26.12.15` (2026-12-15 sh:314674 특화형 매입임대).
#   네 자리 연도 규칙(`20\d{2}`)은 `12.14`(월.일)를 연도로 오해하지 않으려고 두 자리를 받지 않는다.
#   그래서 점으로 나눈 숫자가 **셋**인 모양만 이 규칙으로 읽는다(`12.14` 는 둘이라 걸리지 않는다).
_SHORT_YY_RANGE = re.compile(
    r"(\d{2})\s*[.]\s*(\d{1,2})\s*[.]\s*(\d{1,2})\s*일?\s*(?:\([^)]{0,8}\))?\s*"
    r"(?:\d{1,2}\s*:\s*\d{2}\s*)?[~∼\-–]\s*"
    r"(?:(\d{2})\s*[.]\s*)?(\d{1,2})\s*[.]\s*(\d{1,2})"
)
_SHORT_YY_DAY = re.compile(r"(\d{2})\s*[.]\s*(\d{1,2})\s*[.]\s*(\d{1,2})\s*일?")


def _short_year(token: str | None) -> int | None:
    """두 자리 연도(`26`) → 2000년대 연도. 공고에 1990년대 표기는 쓰이지 않는다."""
    if not token:
        return None
    year = 2000 + int(token)
    return year if plausible_year(year) else None


def _near_day(year: int | None, month: int, day: int, reference: dt.date | None) -> dt.date | None:
    """연도가 생략된 `12.14` 를 공고 흐름에서 가장 가까운 해로 읽는다."""
    if year:
        try:
            return dt.date(year, month, day)
        except ValueError:
            return None
    if reference is None:
        return None
    picks: list[dt.date] = []
    for candidate in (reference.year - 1, reference.year, reference.year + 1):
        try:
            picks.append(dt.date(candidate, month, day))
        except ValueError:
            continue
    return min(picks, key=lambda value: abs((value - reference).days)) if picks else None


# 공고문(첨부 글자 추출)에서 모집일정을 가리키는 머리글
_SCHEDULE_HEAD = re.compile(r"모집\s*일정|모집공고\s*및\s*(?:신청)?접수|접수\s*일정|공급\s*일정")
# 모집일정 블록의 끝 — 다음 로마숫자 절·면책·게시판 꼬리글
_SCHEDULE_END = re.compile(r"\n\s*(?:[ⅡⅢⅣⅤⅥⅦⅧⅨⅩ]|(?:2|3|4|5|6|7|8|9)\s*[.．]\s)\s*|\n\s*※\s*상기\s*일정|\n\s*이전글")


def schedule_block_period(text: object, *, reference: object = None) -> tuple[str, str] | None:
    """공고문 '모집일정' 블록의 접수 구간 — 머리글과 날짜가 서로 다른 줄에 풀린 표.

    2026-12-15 sh:314674: PDF 가 표를 세로로 풀어 머리글은 줄마다, 날짜는 한 줄에 몰렸다.

        모집공고 ⇨ 서류접수 ⇨ 자격심사 ⇨ 주택개방 ⇨ 대상자발표 ⇨ 계약체결
        26.12.14  26.12.14~26.12.15  26.12.16 ~ 개별안내 개별안내 개별안내

    칸을 맞출 수 없어 `recruit_period_from_table` 이 읽지 못했고, 접수 기간이 빈 글은 카드가
    '기간 확인'으로 남고 마감돼도 내려가지 않는다. 모집일정 블록에 접수 라벨이 있고 **구간이 하나**면
    그것이 접수 기간이다(나머지는 하루짜리 일정·'개별안내'다). 둘 이상이면 고르지 않는다.
    """
    body = str(text or "")
    ref = ymd(reference or "")
    reference_date = dt.date.fromisoformat(ref) if ref else None
    for head in _SCHEDULE_HEAD.finditer(body):
        block = body[head.start() : head.start() + 1200]
        end = _SCHEDULE_END.search(block)
        if end:
            block = block[: end.start()]
        if not any(word in block for word in ("접수",)):
            continue
        # 1) 머리글 줄마다 라벨, 날짜 묶음이 그 순서대로 — 칸을 맞출 수 있는 세로 표
        vertical = _vertical_schedule_period(block, reference_date)
        if vertical:
            return vertical
        ranges = set()
        for line in block.splitlines():
            found = _period_in_cell(line, reference_date)
            if found and found[0] != found[1]:
                ranges.add(found)
        if len(ranges) == 1:
            return next(iter(ranges))
        # 2) 라벨이 먼저 줄마다 풀리고 날짜가 그 순서대로 나오는 표 — 맨 앞 칸 `입주신청기간` 의 날짜가 접수 기간이다
        labeled = _labeled_apply_period(block, reference_date)
        if labeled:
            return labeled
    return None


# 세로로 풀린 모집일정 표의 칸 이름 — 줄 하나가 이름 하나다(sh:314905 의 PDF)
_SCHEDULE_STEP_LABELS = (
    "모집공고",
    "입주신청기간",
    "입주신청",
    "신청접수",
    "서류접수",
    "인터넷접수",
    "청약신청",
    "서류심사",
    "자격심사",
    "주택개방",
    "면접심사",
    "서류제출대상자발표",
    "대상자발표",
    "합격자발표",
    "당첨자발표",
    "계약체결",
)
# 그중 신청 접수를 뜻하는 칸 — SH 는 '서류접수'를 신청 접수로 쓴다(공고문 모집일정 표)
_APPLY_STEP_LABELS = ("신청접수", "서류접수", "인터넷접수", "청약신청", "입주신청기간", "입주신청")
# 라벨 블록의 **맨 앞 칸**이 신청 기간인 표 — 그 라벨 다음 첫 날짜 묶음이 접수 기간이다 (2026-12-28 sh:315392·315262)
_START_APPLY_LABELS = ("입주신청기간", "입주신청")
_RANGE_TAIL = ("~", "∼", "～", "–", "-")
# 구간 표시만 있는 줄 — 앞의 하루짜리 날짜와 뒤 날짜를 한 구간으로 묶는다
_RANGE_TILDE = ("~", "∼", "～")


def _step_label(line: str) -> str | None:
    """모집일정 표의 칸 이름 한 줄 → 대표 이름(아니면 None)."""
    text = clean(line).strip(" ⇨→⇒➡▶▸·")
    if text in _SCHEDULE_STEP_LABELS:
        return text
    compact = text.replace(" ", "")
    # 자간이 벌어진 라벨(`입 주 신 청 기 간`)도 같은 이름으로 본다
    if compact in _SCHEDULE_STEP_LABELS:
        return compact
    return None


def _schedule_groups(lines: list[str], reference: dt.date | None) -> list[tuple[str, str]]:
    """모집일정 표의 날짜 묶음 — 한 줄에 적힌 구간과 `시작 / ~ / 끝` 으로 나뉜 구간을 모은다.

    2026-12-28 sh:315392·315262 공고문(PDF 글자 추출)은 표를 세로로 풀어 구간 표시 `~` 만 한 줄에 둔다:

        26.12.28.(월)
        ~
        27.01.04.(월)

    앞의 하루짜리 날짜를 시작으로 되돌려 다음 날짜와 한 구간으로 묶는다. `~` 뒤에 날짜가 아닌
    다른 칸(`계약 전`)이 오면 구간이 아니므로 하루짜리로 되돌린다.
    """
    groups: list[tuple[str, str]] = []
    pending: str | None = None
    bare = False
    for raw in lines:
        line = clean(raw)
        if not line or _step_label(line):
            continue
        if line in _RANGE_TILDE:
            if pending is None and groups and groups[-1][0] == groups[-1][1]:
                pending = groups.pop()[0]
                bare = True
            continue
        found = _period_in_cell(line, reference)
        if not found:
            if bare and pending is not None:
                groups.append((pending, pending))
                pending = None
                bare = False
            continue
        open_end = line.rstrip().endswith(_RANGE_TAIL)
        if pending:  # 앞 줄이 '시작~' 으로 끝났거나 `~` 한 줄이었다 — 이 줄이 끝날
            groups.append((pending, max(found[0], pending)))
            pending = None
            bare = False
        elif found[0] != found[1]:
            groups.append(found)
        elif open_end:
            pending = found[0]
        else:
            groups.append(found)
    if pending:
        groups.append((pending, pending))
    return groups


def _vertical_schedule_period(block: str, reference: dt.date | None) -> tuple[str, str] | None:
    """모집일정 표가 **세로로 풀려** 칸 이름과 날짜가 줄마다 따로 나오는 경우.

    2026-12-16 sh:314905(백암복지재단 특화형 매입임대)의 PDF 는 일정을 이렇게 풀었다.

        모집공고 / ⇨ / 서류접수 … 합격자발표
        2026.12.15.(화)~ / 2027.01.03.(일)
        2026.12.15.(화)~ / 2027.01.03.(일)23:59
        2027.01.04.(월)~ / 2027.01.22.(금) …

    이름과 날짜 묶음의 **개수가 같으면** 자리로 짝지어, 신청 접수 칸의 구간을 고른다.
    개수가 다르면 고르지 않는다(다른 표·'개별안내' 칸이 섞이면 자리가 어긋난다) —
    그때는 부름 받은 쪽(`schedule_block_period`)이 구간 하나뿐일 때만 쓴다.
    날짜가 `시작 / ~ / 끝` 으로 줄마다 끊긴 표는 `_schedule_groups` 가 한 구간으로 묶는다.
    """
    labels: list[str] = []
    date_lines: list[str] = []
    for raw in block.splitlines():
        line = clean(raw)
        if not line:
            continue
        label = _step_label(line)
        if label:
            labels.append(label)
            continue
        date_lines.append(raw)
    groups = _schedule_groups(date_lines, reference)
    if len(labels) < 2 or len(labels) != len(groups):
        return None
    for index, label in enumerate(labels):
        if label in _APPLY_STEP_LABELS:
            return groups[index]
    return None


def _labeled_apply_period(block: str, reference: dt.date | None) -> tuple[str, str] | None:
    """`입주신청기간` 라벨 다음에 나오는 첫 날짜 묶음이 접수 기간이다.

    2026-12-28 sh:315392·315262 공고문(PDF 글자 추출)은 칸 이름을 먼저 줄마다 풀고
    날짜를 그 순서대로 적는다 — 다른 칸 이름(`계약 대상자 및 예비 대상자 발표`·`주택 열람`)이
    한 줄에 안 들어가 `_step_label` 이 칸 수를 다 맞추지 못하므로, 맨 앞 칸 `입주신청기간`
    바로 다음 첫 날짜 묶음을 접수 기간으로 본다:

        입주신청기간 ⇨ 계약 대상자 및 예비 대상자 발표 ⇨ 주택 열람 ⇨ 자격검증 … ⇨ 계약체결
        26.12.28.(월) / ~ / 27.01.04.(월) / 27.01.05.(화) / 01월 05일 / ~ / 01월 12일 …
    """
    lines = block.splitlines()
    start = -1
    for index, raw in enumerate(lines):
        label = _step_label(raw)
        if not label:
            continue
        # 앞에 다른 일정 칸(`모집공고` 등)이 있으면 첫 날짜 묶음은 접수 기간이 아니다
        if label not in _START_APPLY_LABELS:
            return None
        start = index
        break
    if start < 0:
        return None
    groups = _schedule_groups(lines[start + 1 :], reference)
    return groups[0] if groups else None


def recruit_period_from_table(text: object, *, reference: object = None) -> tuple[str | None, str | None]:
    """공고문의 모집일정 표에서 신청 접수 구간을 읽는다 — 연도가 없는 표기 대응.

    2026-12-12 (lh:…1156·1157·1160·1163): 공고문은 일정을 연도 없이 가로 표로 적는다.

        입주자 모집 공고 | ⇨ | 신청접수 (PC,모바일) | ⇨ | 서류심사 대상자 발표 | …
        12.3.(목) | 12.14(월) ~ 12.16(수) | 12.18(금) | …

        공급단계 | 일정 | 내용
        청약신청 | 12.14(월) 10:00 ~ 12.16(수) 16:00 | • …

    라벨과 날짜가 다른 줄에 있거나 연도가 없어 `parse_period` 가 읽지 못했고, 접수 시작일이
    비어 달력·JSON-LD·접수 기간에서 빠졌다(포트폴 목록은 마감일만 준다). 연도는 `reference`
    (마감일·게시일)에서 가장 가까운 해로 잡는다.
    """
    body = str(text or "")
    ref = ymd(reference or "")
    ref_date = dt.date.fromisoformat(ref) if ref else None
    lines = body.splitlines()
    if "|" in body:
        for index, line in enumerate(lines):
            cells = [cell.strip() for cell in line.split("|") if cell.strip() and cell.strip() not in _TABLE_ARROW]
            if len(cells) < 2:
                continue
            for position, cell in enumerate(cells):
                if not _APPLY_CELL.match(cell):
                    continue
                # 1) 같은 줄 다음 칸에 날짜가 있는 표 (청약신청 | 12.14(월) … )
                for value in cells[position + 1 : position + 3]:
                    found = _period_in_cell(value, ref_date)
                    if found:
                        return found
                # 2) 머리글 줄 아래 날짜 줄이 따로 있는 표 — 칸 수가 같을 때만 칸을 맞춘다
                if index + 1 >= len(lines):
                    continue
                below = [cell.strip() for cell in lines[index + 1].split("|") if cell.strip() and cell.strip() not in _TABLE_ARROW]
                if len(below) == len(cells):
                    found = _period_in_cell(below[position], ref_date)
                    if found:
                        return found
    # 3) 순위별 접수 표 — "1순위 2026.12.21(월)~12.22(화) 주민등록지 행정복지센터" (2026-12-14 lh:…1105)
    #    연도까지 적힌 1순위 줄은 표 칸 이름(청약신청)이 없어도 읽는다.
    found = _rank_apply_period(body, ref_date)
    if found:
        return found
    # 4) 세로로 풀린 모집일정 — "신청접수" 머리글 아래 날짜 줄 (2026-12-14 lh:…1156·1157)
    found = _flow_apply_period(lines, ref_date)
    if found:
        return found
    # 5) 모집일정 블록에 구간이 하나뿐 — 머리글과 날짜 줄이 따로 풀린 표 (2026-12-15 sh:314674)
    return schedule_block_period(body, reference=reference) or (None, None)


# `1순위 2026.12.21(월)~12.22(화)` — 순위별 접수 표의 1순위 구간
_RANK_APPLY = re.compile(
    r"1\s*순위[^0-9\n]{0,20}?"
    r"((?:20\d{2})\s*[.년]\s*\d{1,2}\s*[.월]\s*\d{1,2}\s*일?\.?\s*(?:\([^)]{0,8}\))?\s*"
    r"[~∼\-–]\s*"
    r"(?:(?:20\d{2})\s*[.년]\s*)?\d{1,2}\s*[.월]\s*\d{1,2})"
)


def _rank_apply_period(body: str, reference: dt.date | None) -> tuple[str, str] | None:
    """순위별 접수 표의 1순위 구간 — 신청 접수표일 때만(서류접수 표는 뺀다)."""
    for match in _RANK_APPLY.finditer(body):
        head = body[max(0, match.start() - 40) : match.start()]
        if "접수" not in head:
            continue
        if _PERIOD_NOT_APPLY.search(head):  # '서류접수' 표
            continue
        found = _period_in_cell(match.group(1), reference)
        if found:
            return found
    return None


def _flow_apply_period(lines: list[str], reference: dt.date | None) -> tuple[str, str] | None:
    """세로로 풀린 모집일정 표의 신청접수 구간.

    PDF 글자 추출이 표를 세로로 풀면 머리글(`신청접수`)과 날짜가 줄마다 따로 나온다:

        신청접수 / (PC,모바일) / ⇨ / 서류심사 … / 12.3.(목) / 12.14(월) / ~ / 12.16(수) / 12.18(금) …

    날짜 묶음의 **두 번째**가 신청접수 기간이다(첫 묶음은 모집공고 게시일). 마감일을 알면
    그 날짜에서 끝나는 묶음을 고른다 — 표가 한 칸씩 밀려도 마감일로 맞출 수 있다.
    """
    label = next(
        (i for i, line in enumerate(lines) if _APPLY_CELL.match(clean(line)) or clean(line).startswith("신청접수")),
        -1,
    )
    if label < 0:
        return None
    tokens: list[Any] = []
    for line in lines[label + 1 : label + 90]:
        text = clean(line)
        if not text:
            continue
        if text in ("~", "∼", "-", "–", "→"):
            tokens.append("~")
            continue
        found = _period_in_cell(text, reference)
        if found:
            tokens.append((dt.date.fromisoformat(found[0]), dt.date.fromisoformat(found[1])))
            continue
        # 날짜가 아닌 글자가 나오면 날짜 묶음이 끝난 것 — 다음 표·문장의 날짜를 이어 붙이지 않는다
        if tokens:
            break
    groups: list[tuple[dt.date, dt.date]] = []
    index = 0
    while index < len(tokens):
        token = tokens[index]
        if isinstance(token, tuple):
            if index + 2 < len(tokens) and tokens[index + 1] == "~" and isinstance(tokens[index + 2], tuple):
                groups.append((token[0], tokens[index + 2][1]))
                index += 3
            else:
                groups.append(token)
                index += 1
        else:
            index += 1
    if len(groups) < 2:
        return None
    for group in groups[1:]:
        if reference and group[1] == reference:
            return group[0].isoformat(), group[1].isoformat()
    second = groups[1]
    if reference and second[0] > reference:
        return None
    return second[0].isoformat(), second[1].isoformat()


def _period_in_cell(value: object, reference: dt.date | None) -> tuple[str, str] | None:
    """표 한 칸의 날짜 — 구간이면 (시작, 끝), 하루만 적혔으면 시작=끝."""
    cell = clean(value)
    if not cell:
        return None
    # 두 자리 연도 표기(26.12.14 ~ 26.12.15)를 먼저 — 네 자리 규칙은 이 모양을 읽지 못한다
    short = _SHORT_YY_RANGE.search(cell)
    if short:
        start = _near_day(_short_year(short.group(1)), int(short.group(2)), int(short.group(3)), reference)
        end_year = _short_year(short.group(4))
        end = _near_day(end_year, int(short.group(5)), int(short.group(6)), reference)
        if start and end and not end_year and end < start:
            end = _near_day(start.year + 1, int(short.group(5)), int(short.group(6)), None)
        if start and end:
            return start.isoformat(), end.isoformat()
    short_day = _SHORT_YY_DAY.search(cell)
    if short_day:
        day = _near_day(_short_year(short_day.group(1)), int(short_day.group(2)), int(short_day.group(3)), reference)
        if day:
            return day.isoformat(), day.isoformat()
    match = _SHORT_RANGE.search(cell)
    if match:
        start = _near_day(int(match.group(1)) if match.group(1) else None, int(match.group(2)), int(match.group(3)), reference)
        end_year = int(match.group(4)) if match.group(4) else None
        end = _near_day(end_year, int(match.group(5)), int(match.group(6)), reference)
        if start and end and not end_year and end < start:
            end = _near_day(start.year + 1, int(match.group(5)), int(match.group(6)), None)
        if start and end:
            return start.isoformat(), end.isoformat()
    single = _SHORT_DAY.search(cell)
    if single:
        day = _near_day(int(single.group(1)) if single.group(1) else None, int(single.group(2)), int(single.group(3)), reference)
        if day:
            return day.isoformat(), day.isoformat()
    return None


# 공고문이 **접수일을 단지별로 나눠 적은 표** — `단지명 | 주택형 | 접수일시 | 접수처` (lh:…1229)
_UNIT_APPLY_HEAD = re.compile(r"(?:신청|접수)\s*(?:일시|일자)")
# 표의 한 줄을 칸으로 나눌 때 쓰는 구분자 — HWPX·PDF 글자 추출이 칸을 ` | ` 로 잇는다
_CELL_SPLIT = re.compile(r"\s*[|\t]\s*")
# 그 칸이 주택형·호수인지 — `28㎡ / 38㎡`, `26,27㎡`, `59A`, `101호`
_UNIT_CELL = re.compile(r"\d+\s*(?:㎡|호|형)|\d{2,3}[A-Z](?:-\d)?")
# 날짜만 적힌 칸인지 — `26.12.29(화)`, `2026.12.29(화) 10:00~15:00`.
#   본문 문장 속 날짜(공고일 `('26.12.18)` 같은 것)가 같은 줄에 있다고 접수일이 되지는 않는다.
_UNIT_DATE_CELL = re.compile(
    r"^\(?\s*(?P<y>\d{4}|\d{2})\s*[.]\s*(?P<m>\d{1,2})\s*[.]\s*(?P<d>\d{1,2})\s*일?\.?\s*"
    r"(?:\([^)]{0,4}\))?\s*(?:[\d:~∼\-–\s].*)?$"
)


def _date_cell(cell: str, reference: dt.date | None) -> str | None:
    """`26.12.29(화)` 처럼 날짜만 적힌 칸 → ISO 날짜. 아니면 None."""
    match = _UNIT_DATE_CELL.match(cell.strip())
    if not match:
        return None
    token = match.group("y")
    year = int(token) if len(token) == 4 else 2000 + int(token)
    if not plausible_year(year):
        return None
    try:
        day = dt.date(year, int(match.group("m")), int(match.group("d")))
    except ValueError:
        return None
    return day.isoformat() if _near_reference(day, reference) else None


def unit_apply_dates(text: object, *, reference: object = None, window: int = 1500) -> list[str]:
    """공고문의 단지별 접수일 표에서 접수 날짜들 — 가장 이른 날이 접수 시작일이다.

    2026-12-19 lh:…1229: 충주 더푸른 리버뷰는 12.29, 호암부강은 12.30 인데 상세 표의 접수기간이
    `2026.12.30 ~ 2026.12.30` 하나라 카드가 하루만 접수하는 것처럼 보였다. 표의 행을 읽어 날짜를 모은다.

    단지별 표가 아니면 빈 목록: `접수일시`·`접수처` 가 있는 표이고, 한 줄에 **주택형(㎡·호) 칸과
    날짜만 적힌 칸**이 같이 있는 행만 본다(샘플하우스 열람일·공고일은 이 모양이 아니라 걸러진다).
    PDF 가 표를 세로로 풀어 놓은 경우(칸 구분자 없이 줄마다 한 칸)는 읽지 않는다 — 오탐 위험이 크다.
    """
    body = str(text or "")
    ref = ymd(reference or "")
    ref_date = dt.date.fromisoformat(ref) if ref else None
    found: set[str] = set()
    for head in _UNIT_APPLY_HEAD.finditer(body):
        # 서류 접수 일시 표는 신청 접수가 아니다 — 서류 제출일을 마감일로 늘리면 끝난 공고가 계속 열린다
        before = body[max(0, head.start() - 12): head.start()]
        if "서류" in before:
            continue
        block = body[head.end(): head.end() + window]
        if not any(word in block for word in ("접수처", "단지", "현장")):
            continue
        for line in block.splitlines():
            cells = [cell for cell in _CELL_SPLIT.split(line) if cell.strip()]
            if len(cells) < 2 or not any(_UNIT_CELL.search(cell) for cell in cells):
                continue
            for cell in cells:
                day = _date_cell(cell, ref_date)
                if day:
                    found.add(day)
    return sorted(found)


def _near_reference(day: dt.date, reference: dt.date | None, *, days: int = 120) -> bool:
    """공고 흐름에서 볼 수 있는 날짜인가 — 참조일(마감·게시일)에서 `days` 안쪽만."""
    if reference is None:
        return True
    return abs((day - reference).days) <= days


def recruit_status(start: str | None, end: str | None, today: dt.date | None = None) -> str:
    """open(모집중) · soon(7일 안 마감) · closed(마감) · unknown(기간 없음)."""
    today = today or dt.date.today()
    if start and today < dt.date.fromisoformat(start):
        return "soon" if (dt.date.fromisoformat(start) - today).days <= 7 else "unknown"
    if end:
        end_date = dt.date.fromisoformat(end)
        if today > end_date:
            return "closed"
        return "soon" if (end_date - today).days <= 7 else "open"
    return "open"


# 접수 종료일·마감일이 글자로 적혔지만 기간이 정해져 있지 않은 표기 — 이런 글은 계속 모집 중으로 본다
_OPEN_ENDED = ("상시", "수시", "연중", "예산 소진", "소진시", "소진 시", "기간 없음", "상시모집")


def stale_without_end(
    apply_end: object, deadline: object, posted_at: object, *, today: dt.date | None = None, days: int = 90
) -> bool:
    """접수 종료일·마감일이 **둘 다 날짜로 적혀 있지 않은** 오래된 공고인가.

    2026-12-15: 마감 정리(`home_close_expired`)는 apply_end·deadline 이 YYYY-MM-DD 인 글만 내린다.
    둘 다 비어 있는 글(sh:314674·314336 같은 '기간 확인' 카드)은 마감돼도 그대로 공개돼 목록에 남는다.
    공고일(게시일)이 `days`일보다 오래됐고, 공고문에 '상시'·'예산 소진 시' 같은 열린 기간 표시도
    없으면 지난 공고로 본다. 게시일이 없으면 판단하지 않는다(짐작으로 내리지 않는다).
    """
    ends = (str(apply_end or "").strip(), str(deadline or "").strip())
    if any(ymd(value) for value in ends):
        return False  # 날짜가 있으면 마감 정리 함수가 맡는다
    if any(word in value for value in ends for word in _OPEN_ENDED):
        return False
    posted = ymd(posted_at or "")
    if not posted:
        return False
    return (today or dt.date.today()) - dt.date.fromisoformat(posted) >= dt.timedelta(days=days)


def classify(title: str, body: str = "", default: str = "") -> str:
    """제목·본문 키워드 점수로 공급 유형 하나. 단서가 없으면 default, 그것도 없으면 행복주택."""
    title_text = clean(title)
    body_text = clean(body)[:4000]
    fallback = canonical_category(default)
    # 제목이 유형을 직접 말하는 표기(예: `국민(매입)임대`) — 사전 낱말보다 먼저 본다
    for category, pattern in CATEGORY_TITLE_PATTERNS.items():
        if pattern.search(title_text):
            return category
    scores: dict[str, int] = {}
    for category, words in CATEGORY_KEYWORDS.items():
        score = 0
        for word, weight in words:
            if word in title_text:
                score += weight * 3
            elif word in body_text:
                score += weight
        if score:
            scores[category] = score
    if not scores:
        return fallback or "행복주택"
    best = max(scores.values())
    tied = [category for category in PRIORITY if scores.get(category) == best]
    # 본문에서 여러 유형이 같은 점수면 제목이 말한 유형을 고른다 —
    #   `장기임대주택(국민임대, 영구임대, 행복주택)` 같은 안내문 한 문장이 유형을 가르지 않게(2026-12-19)
    for category in tied:
        if any(word in title_text for word, _ in CATEGORY_KEYWORDS[category]):
            return category
    return tied[0] if tied else fallback or "행복주택"


def _tonghap_sido(district: str) -> str:
    """"전남광주통합특별시" 뒤의 시군구로 전남·광주를 가른다 — 모르는 시군구면 광주(기존 동작)."""
    head = re.match(r"^([가-힣]{2,6}?(?:시|군|구))", re.sub(r"\s+", "", district or ""))
    if head:
        name = head.group(1)
        if name in TONGHAP_GWANGJU_GU:
            return "광주"
        short = CITY_TO_SIDO.get(name) or CITY_TO_SIDO.get(name[:-1])
        if short:
            return short
    return "광주"


# 시군구 칸에 남는 꼬리말 — 시·군·구 이름이 아니다 (2026-12-20 lh:…1186 '대전광역시 외')
VAGUE_DISTRICT = {"외", "외 지역", "외지역", "전역", "일원", "일대", "인근", "전 지역", "전지역"}


def normalize_region(raw: object, fallback: str = "전국") -> tuple[str, str]:
    """'서울특별시 중랑구' · '경기도 안양시' · '안양시' → (시도 약칭, 시군구).

    알 수 없으면 (fallback, 원문) 을 돌려준다 — 지역을 지어내지 않는다.
    """
    text = clean(raw)
    if not text:
        return fallback, ""
    # 긴 표기부터 본다 — "서울특별시"가 "서울"로 잘려 남은 "특별시"가 시군구가 되지 않게
    aliases_flat = [(alias, short) for short, aliases in SIDO_ALIASES.items() for alias in aliases]
    for alias, short in sorted(aliases_flat, key=lambda pair: -len(pair[0])):
        if text.startswith(alias):
            district = text[len(alias) :].strip(" ,·/()")
            # 2026-12-20 lh:…1186 — LH 목록의 지역 칸이 `대전광역시 외`(복수 지역)라 시군구에 '외'가
            #   그대로 남아 상세 '지역: 대전 외'로 나갔다. 시군구 이름이 아닌 꼬리말은 버린다.
            if district in VAGUE_DISTRICT:
                district = ""
            if alias == TONGHAP_ALIAS:
                short = _tonghap_sido(district)
            return short, district
        if alias in text:
            if alias == TONGHAP_ALIAS:
                return _tonghap_sido(text.split(alias, 1)[1].strip(" ,·/()")), ""
            return short, ""
    # 시·군·구 이름만 있는 경우
    for city, short in sorted(CITY_TO_SIDO.items(), key=lambda kv: -len(kv[0])):
        if text.startswith(city):
            return short, text
    if "전국" in text:
        return "전국", ""
    return fallback, text


_MONEY = re.compile(r"([\d,]{3,})\s*(억|만)?\s*원?")


def won(value: object) -> int | None:
    """'39,900,000원' · '3억 9,900만원' · '15만원' · '3억 893만 5,000원' → 원 단위 정수.

    2026-12-17 (gh:930): 공고문 표는 `308,935,000` 인데 화면·요약은 `3억 893만 5,000원` 으로 적는다.
    만 단위까지만 읽던 규칙이 끝의 `5,000원` 을 버려 308,930,000 을 만들었고, 그 값이 보증금
    범위(±2%)·계약금+잔금 검산을 통과하지 못해 금액 칸이 통째로 비었다. 억·만 뒤의 원 단위도 더한다.
    """
    text = clean(value)
    if not text:
        return None
    think = text.replace(" ", "")
    total = 0
    seen = False
    pos = 0
    for unit, size in (("억", 100_000_000), ("만", 10_000)):
        m = re.search(r"(\d[\d,]*)" + unit, think[pos:])
        if m:
            total += int(m.group(1).replace(",", "")) * size
            pos += m.end()
            seen = True
    # 억·만 뒤에 남은 원 단위 — `3억 893만 5,000원` 의 5,000
    tail = re.search(r"(\d[\d,]*)\s*원", think[pos:])
    if tail:
        digits = tail.group(1).replace(",", "")
        if seen or len(digits) >= 5:
            total += int(digits)
            seen = True
    if seen:
        return total or None
    m = re.search(r"([\d,]{3,})", think)
    if m:
        digits = m.group(1).replace(",", "")
        if len(digits) >= 5:  # '150,000' 같은 원 단위 표기
            return int(digits)
    return None


def money_values(text: object, *, labels: tuple[str, ...], lo: int, hi: int, limit: int = 60) -> list[int]:
    """라벨 뒤에 오는 금액들을 모아 상식 범위(lo~hi) 안의 값만 돌려준다."""
    body = clean(text)
    out: list[int] = []
    for label in labels:
        for match in re.finditer(re.escape(label) + r"[^0-9]{0,12}((?:[\d,]+\s*억\s*)?[\d,]+\s*(?:만\s*)?원?)", body):
            value = won(match.group(1))
            if value is not None and lo <= value <= hi:
                out.append(value)
            if len(out) >= limit:
                return out
    return out


def money_range(values: Iterable[int]) -> tuple[int | None, int | None]:
    items = sorted(values)
    if not items:
        return None, None
    return items[0], items[-1]


# 공고 첫머리에 늘 붙는 안내문 — 카드 요약으로 쓰면 모든 카드가 같은 말이 된다(2026-12-04)
_BOILERPLATE_SUMMARY = re.compile(
    r"(19\s*\.\s*9\s*\.\s*27|공공\s*마이데이터|청약자격\s*미숙지|고객\s*여러분께서는|"
    r"신청과\s*관련한\s*상담은|예비입주자\s*모집공고일은|중복선정이\s*되지\s*않|"
    r"입주자모집\s*공고\s*신청\s*시\s*동일유형|"
    # LH 가 모든 공고 '기타사항'에 붙이는 면책 문장 — 카드 요약이 이것만 나왔다(2026-12-10)
    r"상담을\s*실시하고\s*있(?:으나|으며)|착오\s*안내가|개별상황\s*등에\s*대한\s*의사소통\s*오류|"
    r"LH\s*콜센터(?:\s*\(?\s*1600-1004\s*\)?)?\s*등을\s*통해|"
    # 공고문 머리말 — "(기준일) 모집공고일은 2026.11.26(목)이며, 이는 입주자격 판단 기준일이 됩니다."
    #   "자세한 활용 방법은 공고문을 참고하시기 바랍니다." 처럼 무슨 공고인지 알 수 없는 줄이
    #   카드 요약으로 14건 나갔다(2026-12-11 /open 35건 중 14건)
    r"\(\s*기준일\s*\)|모집\s*공고일은|입주자격\s*판단\s*기준일|"
    r"자세한\s*활용\s*방법은|세부적인\s*사항은\s*(?:아래\s*)?[\[(]?\s*(?:공고문|붙임)|"
    r"\[?\s*예비입주자\s*발표\s*및\s*계약\s*안내\s*\]?(?:를)?\s*참조|"
    # 단지 서비스 안내 — "본 단지는 … MyMy서비스 적용 단지입니다"(2026-12-10 김제하동)
    r"MyMy\s*서비스|적용\s*단지입니다|"
    # LH 매입임대 상세 첫머리 — "□ LH에서는 마이홈센터(☏1600-1004, 내선번호 2번→3번)를 통해 …
    #   상담을 실시하고 있습니다." 카드 요약·본문 도입부가 모든 공고에서 이 문장으로 시작했다(2026-12-12 점검).
    #   위의 '상담을 실시하고 있(?:으나|으며)'는 "…있습니다"를 놓쳐 이 문장을 걸러 내지 못했다.
    r"마이홈센터|상담을\s*실시하고\s*있|"
    r"청약\s*신청은\s*인터넷|모집공고문을\s*반드시\s*숙지|"
    # LH 상세 템플릿 문장 — 모든 공고에 같게 붙는다
    r"인터넷청약신청\s*가능\s*여부는\s*공고문을\s*확인|현장신청만\s*가능한\s*경우)"
)

# 첨부 파일 이름이 한 줄로 들어온 것 — 요약·일정 줄로 쓰지 않는다
_FILENAME_LINE = re.compile(r"\.(?:hwp|hwpx|hml|pdf|docx?|xlsx?|pptx?|zip|alz)\b", re.IGNORECASE)


def is_filename_line(text: object) -> bool:
    """`[별지1~3] 신청서양식.pdf` 처럼 첨부 파일 이름만 있는 줄인가."""
    body = clean(text)
    return bool(body) and len(body) <= 120 and bool(_FILENAME_LINE.search(body))


_SENTENCE_END = (
    "다.", "요.", "음.", "함.", "습니다.", "입니다.", "합니다.", "됩니다.", "바랍니다.", "주세요.",
)


def looks_like_summary_line(text: object) -> bool:
    """카드 요약으로 쓸 만한 한 줄인가 — 안내문·파일명·표 머리줄·메뉴를 거른다 (2026-12-10).

    공고문·상세페이지에는 요약으로 쓰면 안 되는 줄이 섞여 있다:
      `주택형 안내 : 주택형, 전용면적(제곱미터), … 대한 정보를 제공합니다`(표 설명)
      `공급일정 (의왕월암 A-1블록 …)`(제목줄) · `(신청 전)셀프 검증하기`(메뉴)
    문장으로 끝나거나, 날짜와 모집·신청 말을 함께 가진 줄만 요약으로 본다.
    """
    body = clean(text)
    if not body or len(body) > 160:
        return False
    if is_boilerplate_summary(body) or is_filename_line(body):
        return False
    if any(word in body for word in ("대한 정보를 제공합니다", "스크린리더", "웹접근성", "셀프 검증")):
        return False
    if body.endswith(_SENTENCE_END):
        return True
    return len(body) >= 30 and bool(_DATE_TOKEN.search(body)) and any(
        word in body for word in ("모집", "신청", "접수")
    )


def is_boilerplate_summary(text: object) -> bool:
    """카드 요약으로 쓸 수 없는 상투 안내문인가."""
    body = clean(text)
    if not body:
        return False
    return bool(_BOILERPLATE_SUMMARY.search(body[:200]))


def first_useful_sentence(text: object, limit: int = 140) -> str:
    """상투 안내문을 건너뛴 첫 문장 — 카드 요약용."""
    for sentence in split_sentences(str(text or ""), 8):
        if not is_boilerplate_summary(sentence):
            return sentence[:limit]
    return ""


# 문장 경계 — 요약·본문 앞머리의 상투 안내문만 떼어 낼 때 쓴다
_SENTENCE_BOUNDARY = re.compile(r"(?<=[.다요음임함])\s+")


def strip_boilerplate_lead(text: object, *, limit: int = 3) -> str:
    """**앞머리**에 붙은 상투 안내문 문장만 걷어 낸 나머지.

    왜 (2026-12-12 이용자 점검)
      LH 매입임대 상세는 본문 첫 문장이 거의 늘
      "□ LH에서는 마이홈센터(☏1600-1004, 내선번호 2번→3번)를 통해 모집공고의 내용과 관련하여 자세한
       안내가 이루어질 수 있도록 상담을 실시하고 있습니다." 이고, 2차 가공이 그 문장을 요약 앞에 붙여
      카드·리드가 모든 공고에서 같은 말로 시작했다(lh:…1156·1157·1160).

    is_boilerplate_summary 는 요약 **전체**를 버릴지 정하는 함수라, 뒤에 쓸 만한 문장이 남아 있어도
    통째로 대상 칸으로 바꿔 버린다. 여기서는 앞에서부터 상투 문장만 떼고 **뒤 문장은 그대로** 둔다 —
    새 사실을 만들지 않고, 원문에 있는 문장만 남긴다.
    """
    body = clean(text)
    if not body:
        return ""
    parts = [part for part in _SENTENCE_BOUNDARY.split(body) if part]
    cut = 0
    while cut < len(parts) and cut < limit and is_boilerplate_summary(parts[cut]):
        cut += 1
    return " ".join(parts[cut:]).strip()


def summary_money(text: object) -> tuple[tuple[int | None, int | None], tuple[int | None, int | None]]:
    """요약문에 적힌 보증금·월세 — "보증금 5,500만원에 월 62만원으로 시세의 80% 수준".

    왜 (2026-12-12 점검 sh-314746)
      공고 본문·첨부에 "임대보증금" 표기가 없고 2차 가공 요약에만 "보증금 5,500만원 · 월 62만원"이 있으면
      상세 '임대조건'이 '공고문 확인'으로 비었다. 공고문 표를 못 읽은 글도 요약에 적힌 숫자는 사실이므로
      그 값으로 빈 칸만 채운다 — 요약에 없으면 아무것도 만들지 않는다.
    """
    body = clean(text)
    if not body:
        return (None, None), (None, None)

    def find(pattern: str, lo: int, hi: int) -> tuple[int | None, int | None]:
        # 2027-01-01 lh:…1245·1246 — 요약이 조건을 둘 이상 적으면 **첫 조건(기본)** 의 범위만 쓴다.
        #   예전에는 모든 문장의 숫자를 모아 min~max 로 합쳐, 수급자 최저 월세(32만 5,070원)와
        #   그 외 최고 월세(64만 8,650원)처럼 서로 다른 조건의 끝을 한 범위로 만들었다.
        for match in re.finditer(pattern, body):
            # 요약이 예시문을 그대로 옮긴 경우 — "보증금 300만원을 월 1만원으로 전환" 의 두 숫자를
            #   임대조건으로 쓰면 매입임대 3건처럼 없는 금액이 화면·계산기 프리필로 나간다(2026-12-14)
            if is_example_amount(body[max(0, match.start() - 40) : match.start()], body[match.end() : match.end() + 16]):
                continue
            values = [
                value
                for group in match.groups()
                if group
                for value in (won(group),)
                if value is not None and lo <= value <= hi
            ]
            if values:
                return min(values), max(values)
        return None, None

    # "보증금 5,500만원" · "보증금 100만원~200만원" · "보증금 3억 893만 5,000원" 둘 다 읽는다
    #   2026-12-17 (gh:930): 억·만 뒤에 원 단위가 또 붙는 표기(`3억 893만 5,000원`)를 읽지 못해
    #   요약에만 있던 보증금이 구조화 칸·JSON-LD·계산기 프리필로 옮겨지지 않았다.
    deposit = find(
        r"(?:임대)?\s*보증금\s*(?:은|는|이|가)?\s*"
        r"((?:[\d,]+\s*억\s*)?(?:[\d,]+\s*만\s*)?(?:[\d,]+\s*)?원?)"
        r"(?:\s*[~∼\-–]\s*((?:[\d,]+\s*억\s*)?(?:[\d,]+\s*만\s*)?(?:[\d,]+\s*)?원?))?",
        100_000,
        DEPOSIT_MAX,
    )
    # 2026-12-31 lh:…1250 — `월 19만 9,520원` 처럼 만 아래 원 단위(9,520)가 붙은 표기를 읽는다.
    #   예전 패턴은 `19만원` 꼴만 읽어 요약의 기본 월세가 통째로 비었다(_money_fields 가 최대전환
    #   최저값과 비교할 수 없었다).
    _rent_amount = r"(?:[\d,]+\s*만\s*(?:[\d,]+\s*)?|[\d,]+\s*)원"
    rent = find(
        rf"(?:매월|월\s*임대료|월세|월)\s*(?:은|는|이|가)?\s*({_rent_amount})(?:\s*[~∼\-–]\s*({_rent_amount}))?",
        10_000,
        3_000_000,
    )
    # 요약이 전환 예시("보증금 300만원을 월 1만원으로 전환")를 옮겨 적은 경우 — 숫자 조합으로 한 번 더 막는다
    return drop_transition_example(deposit, rent)


def card_summary(
    *, amount: str = "", target: str = "", end: str | None = None, fallback: str = "", category: object = None
) -> str:
    """보증금·월세·대상·마감을 앞세운 카드 요약 (2026-12-10).

    공고문 앞머리의 면책·서비스 안내 문장을 요약으로 쓰면 카드마다 같은 말만 보인다.
    요약으로 쓸 만한 본문 문장이 없을 때만 금액·대상·마감으로 만든다 — **금액이 없으면 만들지 않는다**
    (대상 낱워만으로 만든 요약은 "고령자, 일반 대상"처럼 공고를 잘못 짚을 수 있다).

    2026-12-15: 받은 금액이 상호전환 **예시**면 그 덩이를 빼고 만든다("청년 대상 · 12월 23일까지 접수").
    예시를 그대로 쓰는 것보다 낫고, 화면 가드(stripTransitionExampleLead)가 만드는 줄과 같은 모양이다.
    category 를 주면 매입·전세임대에서 보증금 300만원만 남은 경우까지 예시로 본다(유형을 모르면 보수적으로).
    """
    purchase = is_purchase_lease(category)
    text = strip_transition_example_amount(amount, allow_missing_monthly=purchase)
    if not text and not is_transition_example_amount(amount, allow_missing_monthly=purchase):
        return fallback
    parts: list[str] = [text] if text else []
    if target:
        parts.append(f"{target} 대상")
    day = ymd(end) if end else None
    if day:
        parsed = dt.date.fromisoformat(day)
        parts.append(f"{parsed.month}월 {parsed.day}일까지 접수")
    return " · ".join(parts) or fallback


def split_sentences(text: str, limit: int = 3) -> list[str]:
    """줄바꿈·문장부호로 나눈 짧은 문장 — 요약 재료."""
    lines: list[str] = []
    for chunk in re.split(r"(?<=[.다요음임함])\s+|\n+", text):
        line = clean(chunk)
        if 12 <= len(line) <= 180 and not line.startswith(("|", "○", "❍", "-")):
            lines.append(line)
        if len(lines) >= limit:
            break
    return lines


# ── 확인 포인트(함정·놓치기 쉬운 점) 한 줄 맞춤 (2026-12-15) ────────────────
# 화면(lib/detail-blocks.ts)은 함정 한 줄을 80자에서 잘라 `…` 를 붙였다. 그래서 2차 가공이 쓴 문장형
# 항목이 "…청약의사가 없는 것으로 보고 제…" 처럼 어절 중간에서 끊겼다 — 2026-12-15 라이브 39건 중 9건.
# 자르는 자리를 글자 수가 아니라 **문장 끝**으로 옮긴다. 잘린 꼴로 저장하지 않는 것이 이쪽 일이고,
# 이미 저장된 글은 화면이 같은 규칙(fitSentences)으로 다시 맞춘다 — 두 곳의 판정이 어긋나면
# 저장된 글과 화면 글이 다른 말을 한다.
_SENTENCE_END_RE = re.compile(r"(?<![0-9])[.?!](?=\s|$)")
FIT_MIN_CHARS = 25  # 자른 글이 이보다 짧으면("네." 같은 토막) 다음 문장 끝을 본다


def sentence_ends(text: str) -> list[int]:
    """문장 끝 위치(문장부호 포함). 날짜의 마침표(`12. 22.`·`2026. 11. 30.`)는 문장 끝이 아니다."""
    return [match.end() for match in _SENTENCE_END_RE.finditer(text)]


def fit_sentences(text: object, limit: int, *, overflow: int = 40) -> str:
    """제한 길이에 맞춰 **문장 경계에서** 자른 글 (화면 fitSentences 와 같은 규칙).

    1) 제한 안에서 끝나는 마지막 문장에서 자른다
    2) 문장 하나가 제한을 넘으면 조금 넘더라도(overflow) 그 문장은 통째로 남긴다
    3) 문장 끝을 못 찾았을 때만 낱말 경계에서 자르고 `…` 를 붙인다
    """
    value = clean(text).strip()
    if len(value) <= limit:
        return value
    ends = sentence_ends(value)
    inside = [end for end in ends if min(FIT_MIN_CHARS, limit) <= end <= limit]
    if inside:
        return value[: inside[-1]].strip()
    if ends and ends[0] <= limit + overflow:
        return value[: ends[0]].strip()
    head = value[: max(limit - 1, 1)]
    cut = re.sub(r"\s+\S*$", "", head).rstrip(" \t,·")
    return f"{cut or head.strip()}…"


# ── 주거(공공임대 입주) 공고인지 ──────────────────────────────
# 공사 게시판에는 입주자 모집 말고도 상가·점포 분양, 개찰·낙찰 결과, 직원 채용·면접심사
# 공고가 같이 올라온다. 그런 공고는 보증금·자격 칸을 채울 수 없고, 검색 결과만 늘린다.
#   실제 사례(2026-12-01 home_programs):
#     "마곡엠밸리 17단지 내 상가(1차수) 분양 개찰결과 및 계약체결 안내"
#     "2027년 관악동작주거안심종합센터 희망돌보미 면접심사 공고"
# 반대로 정상 주거 공고를 걸러서는 안 된다 — 상가주택 매입임대, 철거민 대상 모집,
# 선계약후검증, 예비입주자, 정정공고, 안심주택, 토지임대부 사회주택은 모두 주거 공고다.
HOUSING_MARKERS: tuple[str, ...] = (
    "입주자", "입주민", "예비입주자", "입주자격", "임대주택", "공공임대", "공공주택",
    "행복주택", "국민임대", "영구임대", "매입임대", "전세임대", "신혼희망타운",
    "안심주택", "고령자복지주택", "통합공공임대", "사회주택", "든든전세", "주거안심",
    "잔여세대", "선계약", "당첨자", "주택", "임대", "분양전환",
)
# 제목에 있으면 주거 공고가 아닌 것으로 확정 — 주거 공고 제목에는 거의 나오지 않는 말
# 기업이 신청하는 공고 — 개인용 목록·/open 에 섞이면 안 된다.
#   2026-12-09: 연천BIX 경기행복주택 기업체 기숙사 추가모집이 개인용 '지금 신청 가능'에 올랐다.
#   "기숙사형 청년주택"은 개인이 신청하는 유형이라 통째로 거르지 않고 '기업체 기숙사'만 본다.
ENTERPRISE_ONLY: tuple[str, ...] = (
    "기업체 기숙사", "기업체기숙사", "기업전용", "기업 전용", "기업 신청", "기업신청", "기업대상",
)
NON_HOUSING_DECISIVE: tuple[str, ...] = (
    "상가", "점포", "근린생활시설", "근생시설", "상업시설", "업무시설",
    "개찰", "낙찰", "유찰", "입찰", "투찰", "견적", "물품구매",
    "채용", "구인", "응시", "면접", "돌보미", "인력모집", "직원모집", "근로자모집",
    # 서울형 일자리(매력일자리)·주거상담가 양성 같은 **참여자·인력 모집** — 2026-12-26 sh:315476
    #   "2027년 매력일자리(홈코디 주거상담가 인큐베이팅) 신규 참여자 모집공고" 제목에는 '채용'이 없어 통과했다
    "매력일자리", "인큐베이팅", "주거상담가",
    # 단지 안 복리시설의 운영자를 뽑는 공고 — 입주자 모집이 아니다
    #   2026-12-04 발견: "충북혁신도시 센텀클래스 10년공공임대리츠 가정어린이집 운영예정자 모집 공고"
    "어린이집", "운영예정자", "복리시설", "주민공동시설",
)
# 본문까지 볼 때 쓰는 신호 — 제목이 "공고" 뿐인 상가 분양·채용 글을 잡는다
NON_HOUSING_BODY: tuple[str, ...] = (
    "개찰결과", "낙찰", "유찰", "입찰", "투찰", "견적", "물품구매",
    "채용", "구인", "응시", "면접심사", "돌보미", "인력모집",
)
# 주거 표시가 없을 때만 비주거로 보는 말 — "토지임대부 사회주택" 같은 주거 공고가 있다
NON_HOUSING_CONDITIONAL: tuple[str, ...] = (
    "토지분양", "대지", "임야", "주차장", "옥외광고", "광고물", "창고", "공장용지",
    "용역", "보상", "청소", "경비", "시설공사", "공사발주",
)
# 상가가 붙어 있어도 주거 공고인 말 — 판단 전에 "주택"으로 바꿔 둔다
_HOUSING_EXEMPT = re.compile(r"상가\s*주택|주상복합|상가·주택|상가/주택")
# 기관 이름 속 '주택' — `서울주택도시개발공사` 의 '주택'이 주거 표시로 걸려 본문 판정이 뚫렸다 (2026-12-26 sh:315476)
_INSTITUTION_NAME = re.compile(
    r"(?:서울\s*주택\s*도시\s*개발\s*공사|경기\s*주택\s*도시\s*공사|한국\s*토지\s*주택\s*공사|토지\s*주택\s*공사)"
)


def is_non_residential(title: object, body: object = "") -> bool:
    """공공임대 입주와 무관한 공고(상가 분양·개찰·채용 등)인지.

    제목으로 판단하고, 제목이 애매할 때만 본문 앞부분을 함께 본다. 모르면 False(거르지 않음) —
    잘못 거르는 것보다 한 건 더 남기는 편이 낫다.
    """
    head = clean(title)
    if not head:
        return False
    head = _HOUSING_EXEMPT.sub("주택", head)
    if any(word in head for word in ENTERPRISE_ONLY):
        return True
    if any(word in head for word in NON_HOUSING_DECISIVE):
        return True
    has_housing = any(word in head for word in HOUSING_MARKERS)
    if any(word in head for word in NON_HOUSING_CONDITIONAL):
        return not has_housing
    if has_housing:
        return False
    # 제목에 단서가 없을 때 — 본문에도 주거 표시가 없고 확정 신호만 있어야 비주거다
    #   (주거 공고 본문에는 "채용"처럼 걸리는 말이 섞일 수 있어 본문 하나로는 거르지 않는다)
    tail = clean(body)[:4000]
    # 기관 이름(`서울주택도시개발공사`…)의 '주택'은 주거 표시가 아니다 — 걷어 내고 본다
    tail = _INSTITUTION_NAME.sub(" ", tail)
    if not tail or any(word in tail for word in HOUSING_MARKERS):
        return False
    return any(word in tail for word in NON_HOUSING_BODY)


def unique(items: Iterable[str]) -> list[str]:
    seen: set[str] = set()
    out: list[str] = []
    for item in items:
        key = clean(item)
        if key and key not in seen:
            seen.add(key)
            out.append(key)
    return out


# ── 임대조건 표 ─────────────────────────────────────────────
# LH·GH 공고문의 임대조건 표는 임대보증금을 **천원** 단위로 적는다:
#   37,400  1,870  35,530  155,830   → 보증금 37,400천원 · 계약금 1,870 · 잔금 35,530 · 월임대료 155,830원
# 표를 그대로 읽지 않으면 "100만원 단위" 같은 문장의 숫자를 보증금으로 잘못 집는다.
# 2026-12-23 lh:…1142 — 면적 소수(`17.7678 | 18.4431 | 99.3180 | 92,000 …`)의 끝자리(7678·4431·3180)를
# 정수로 읽어 보증금 767만원·월 9만원으로 오염시켰다(실제 3,365만원~9,200만원 · 월 12만6,190원~36만8,000원).
# 앞뒤가 `.숫자` 로 이어진 조각은 소수부라 버린다 — `(?<![.\d])` 로 앞 소수점을, `(?!\.\d)` 로 뒤 소수점을 막는다.
# 2026-12-25 sh:315491 — PDF 글자 추출이 쉼표 앞에 공백을 넣기도 한다(`37 ,620,000`). 그대로 두면
#   `620,000` 만 읽어 숫자가 37배 작아진다 — 쉼표 앞뒤 공백(같은 줄 안)을 허용한다.
_NUM = re.compile(r"(?<![.\d])(?:\d{1,3}(?:[ \t]*,[ \t]*\d{3})+|\d[\d,]{2,})(?!\.\d)")


def _num_value(token: str) -> int:
    """숫자 토큰 → 정수 — 쉼표와 쉼표 앞뒤의 공백을 뺀다(`37 ,620,000`)."""
    return int(re.sub(r"[ \t,]", "", token))

# 표 머리글의 단위 표기 — 영구임대는 보증금이 몇백만원이라 크기만으로는 원/천원을 가릴 수 없다.
#   속초청초1(2026-12-05): "임대보증금(원)" 아래 `2,520,000 | 126,000 | 2,394,000 | 50,160` 인데,
#   크기 규칙(5백만원 이상 = 원)이 이 값을 천원으로 오해해 표를 통째로 버려 보증금 칸이 비었다.
_UNIT_WON = re.compile(r"임대\s*보증금[^\n]{0,12}?[\(\[]\s*원\s*[\)\]]")
_UNIT_CHEON = re.compile(r"임대\s*보증금[^\n]{0,12}?[\(\[]\s*천\s*원\s*[\)\]]")


def deposit_unit(text: str, pos: int, *, window: int = 3000) -> int | None:
    """pos 앞쪽에서 가장 가까운 '임대보증금(원)'·'임대보증금(천원)' 머리글의 단위 — 없으면 None."""
    head = text[max(0, pos - window): pos]
    won = [match.start() for match in _UNIT_WON.finditer(head)]
    cheon = [match.start() for match in _UNIT_CHEON.finditer(head)]
    last_won = won[-1] if won else -1
    last_cheon = cheon[-1] if cheon else -1
    if last_won < 0 and last_cheon < 0:
        return None
    return 1 if last_won > last_cheon else 1000


# 보증금 상한 — 장기전세는 13억~14억대 전세금이 나온다(sh:315160 은 13억 8,840만원 = 1,388,400천원).
#   9억 상한이면 이 행이 통째로 버려져 최대 보증금이 잘렸다(2026-12-22).
DEPOSIT_MAX = 2_000_000_000
# 천원 표기의 상한 — 20억원 = 2,000,000천원
DEPOSIT_MAX_CHEON = DEPOSIT_MAX // 1_000


def _deposit_value(value: int, unit: int | None) -> int | None:
    """보증금 칸 숫자 → 원. 머리글 단위를 먼저 따르고, 맞지 않으면 크기로 판단한다(예전 규칙 그대로)."""
    if unit == 1 and 100_000 <= value <= DEPOSIT_MAX:
        return value
    if unit == 1000 and 5_000 <= value <= DEPOSIT_MAX_CHEON:
        return value * 1_000
    if 5_000 <= value <= DEPOSIT_MAX_CHEON:
        return value * 1_000
    if 5_000_000 <= value <= DEPOSIT_MAX:
        return value
    return None


def _number_spans(text: str) -> list[tuple[int, int]]:
    out: list[tuple[int, int]] = []
    for match in _NUM.finditer(text):
        try:
            out.append((match.start(), _num_value(match.group(0))))
        except ValueError:
            continue
    return out


def _numbers(text: str) -> list[int]:
    return [value for _, value in _number_spans(text)]


# ── `전세금액(천원)` 표 — 월임대료 칸이 없이 전세금·계약금·잔금만 있는 표 (SH 장기전세) ──
#   2026-12-22 sh:315160(제9차 미리내집)·sh:315155(제52차 장기전세):
#   표 머리글은 `전세금액(천원) | 계약금(10%) | 잔금(90%) | 면적…` 이다. money_table 이 네 번째 숫자
#   (다음 행의 전세금)를 월임대료로 읽어 rent 255,840·37,362·563,940 을 만들었고, 13억 8,840만원은
#   9억 상한에 걸려 잘렸다. 전세금 표는 월세표로 읽지 않고 jeonse_table 이 따로 읽는다.
_JEONSE_HEADER = re.compile(r"전세\s*금액|전세\s*금")
_PRICE_COLUMN = re.compile(r"월\s*임대료|임대료|월\s*세")
_TABLE_HEADER_KW = re.compile(r"전세\s*금액|전세\s*금|임대\s*보증금|월\s*임대료|월\s*세|보증금|임대료")


def _is_jeonse_table(text: str, pos: int, *, window: int = 6000) -> bool:
    """pos 앞쪽에서 가장 가까운 표 머리글이 `전세금액`(월임대료 칸 없음) 표인가."""
    head = text[max(0, pos - window) : pos]
    last = None
    for match in _TABLE_HEADER_KW.finditer(head):
        last = match
    if last is None or not _JEONSE_HEADER.fullmatch(last.group(0)):
        return False
    # 머리글 뒤에 월임대료·임대료 칸이 있으면 월세표다 — 가드하지 않는다
    return not _PRICE_COLUMN.search(head[last.end() :])


def jeonse_table(text: str) -> tuple[int | None, int | None]:
    """`전세금액(천원)` 표의 보증금(전세금) 범위 — 계약금+잔금=전세금인 행만 읽는다(월세 없음).

    한 줄에 두 주택형이 붙는 행(`… 84 일반 6 1,388,400 138,840 1,249,560 …`)도 있어
    숫자를 하나씩 넘기며 합이 맞는 세 칸을 찾는다. 단위는 머리글의 `(천원)`/`(원)`을 따른다.
    """
    lines = str(text or "").splitlines()
    deposits: list[int] = []
    unit = 1_000
    active_until = -1
    for index, line in enumerate(lines):
        if _JEONSE_HEADER.search(line) and not _PRICE_COLUMN.search(line):
            window = "\n".join(lines[index : index + 15])
            unit = 1 if re.search(r"[\(\[（]\s*원\s*[\)\]）]", window) else 1_000
            active_until = index + 120
            continue
        if index > active_until:
            continue
        values = [(match.start(), _num_value(match.group(0))) for match in _NUM.finditer(line)]
        if len(values) < 3:
            continue
        position = 0
        while position < len(values) - 2:
            total, contract, balance = values[position][1], values[position + 1][1], values[position + 2][1]
            tolerance = max(3, total * 0.02)
            if (
                5_000 <= total <= DEPOSIT_MAX_CHEON
                and 0 < contract < total
                and 0 < balance < total
                and abs((contract + balance) - total) <= tolerance
            ):
                deposits.append(total * unit)
                position += 3
            else:
                position += 1
    return money_range(deposits)


# ── '최대전환 시' 조건은 기본 임대조건이 아니다 ──────────────────────────────
#   2026-12-31 lh:…1250(수원시 청년 매입임대): xlsx 공급주택 표의 열이
#     임대보증금 | 월임대료 | 최대전환시 임대보증금 | 최대전환시 월 임대료 | (2·3순위도 같은 4열)
#   이다. `rent_from_unit_table` 이 8칸을 [보증금, 월세] 짝으로 차례로 읽어 최대전환시 월세
#   (80,020원)를 최저 월세로 잡았다. 기본 조건 월세는 199,520원이다.
#   머리글·행에 `최대전환`·`전환 시`·`보증금 최대` 가 붙은 월세는 최저 월세 후보에서 뺀다.
_MAX_CONVERSION_CONTEXT = re.compile(r"최대\s*전환|전환\s*시|보증금\s*최대")
_MAX_CONVERSION_EVIDENCE = re.compile(r"최대\s*전환|최대\s*증액|전환\s*시|보증금\s*최대")


def _max_conversion_before(text: str, pos: int, *, window: int = 24) -> bool:
    """pos 앞 window 글자(같은 줄 안)에 최대전환 문맥이 있는가 — 그 숫자는 기본 임대조건이 아니다."""
    start = max(0, pos - window, text.rfind("\n", 0, pos) + 1)
    return bool(_MAX_CONVERSION_CONTEXT.search(text[start:pos]))


def _is_max_conversion_unit_header(line: str) -> bool:
    """단위 표 머리글 줄인가 — `|` 로 나뉜 `임대보증금 | 월임대료` 에 `최대전환…` 열이 함께 있다."""
    return (
        "|" in line
        and "임대보증금" in line
        and ("월임대료" in line or "월 임대료" in line)
        and bool(_MAX_CONVERSION_EVIDENCE.search(line))
    )


def _has_max_conversion_unit_header(lines: list[str]) -> bool:
    """단위 표 머리글에 `임대보증금 | 월임대료` 와 `최대전환…` 열이 함께 있는가."""
    return any(_is_max_conversion_unit_header(line) for line in lines)


def money_table(text: str) -> tuple[tuple[int | None, int | None], tuple[int | None, int | None]]:
    """임대조건 표의 (보증금 천원, 계약금, 잔금, 월임대료 원) 네 칸을 찾아 범위를 만든다.

    네 칸이 산술적으로 맞는 줄만 쓴다(계약금+잔금≈보증금, 월임대료는 원 단위 범위) —
    표가 두 칸씩 겹쳐 인쇄된 공고에서도 엉뚱한 숫자를 집지 않게.
    SH 상세 공급주택목록의 8열 표(임대보증금(원)·임대료(원)·임대보증금(천원)·임대료(원) × 2)는
    이 산술과 모양이 달라 전용 파서(`sh_detail_table`)로 먼저 읽는다.
    """
    sh_deposit, sh_rent = sh_detail_table(text)
    if sh_deposit[0] and sh_rent[0]:
        return sh_deposit, sh_rent
    values = _number_spans(text)
    deposits: list[int] = []
    rents: list[int] = []
    for i in range(len(values) - 3):
        pos, n1 = values[i]
        n2, n3, n4 = values[i + 1][1], values[i + 2][1], values[i + 3][1]
        # `전세금액(천원)` 표는 월세표가 아니다 — 넷째 숫자가 다음 행의 전세금일 뿐이다
        if _is_jeonse_table(text, pos):
            continue
        # 네 칸은 한 행 안에 있어야 한다 — 행이 줄바꿈으로 나뉘는 공고(표를 좁게 인쇄)도 있어
        # 줄바꿈만으로 끊지 않고, 사이에 다음 행의 주택형(74형)이 나오면 다른 행으로 본다
        # (2026-12-11 하남 장기전세: 74형 328,776 과 84형 372,448 을 이어 붙여 보증금·월세를 만들었다)
        span = text[pos : values[i + 3][0]]
        if len(span) > 400 or _TYPE_MARK.search(span):
            continue
        # 공고마다 단위가 다르다 — 어떤 곳은 천원(85,680), 어떤 곳은 원(15,762,000)
        deposit = _deposit_value(n1, deposit_unit(text, pos))
        if deposit is None:
            continue
        tolerance = max(3, n1 * 0.02)
        if not (0 < n2 < n1 and 0 < n3 < n1):
            continue
        if abs((n2 + n3) - n1) > tolerance:   # 계약금+잔금 = 보증금
            continue
        if not (10_000 <= n4 <= 3_000_000):   # 월임대료 1만 ~ 300만원
            continue
        # `최대전환 시` 바닥 월세는 기본 임대조건이 아니다 (2026-12-31 lh:…1250)
        if _MAX_CONVERSION_CONTEXT.search(text[max(text.rfind("\n", 0, pos) + 1, pos - 120) : values[i + 3][0]]):
            continue
        deposits.append(deposit)
        rents.append(n4)
    return money_range(deposits), money_range(rents)


_TYPE_CELL = re.compile(r"^\d{1,3}\s*(?:\([^()]{1,8}\))?\s*[A-Za-z]?\s*형(?:\s*\(.*\))?$")
# 같은 행인지 볼 때는 문자열 어디에 있어도 찾는다 (_TYPE_CELL 은 칸 전체 일치용)
_TYPE_MARK = re.compile(r"\d{1,3}\s*형")


def deposit_only_table(text: str) -> tuple[int | None, int | None]:
    """월임대료 칸이 **없는** 임대조건 표의 보증금 범위.

    GH 장기전세 공고의 표는 `단지명 | 주택형 | 임대보증금(계) | 계약금 | 잔금 | 비고` 로 월임대료 칸이 아예 없다
    ("본 단지의 임대조건은 임대보증금으로만 구성되며, 임대보증금의 임대료 전환은 불가합니다").
    `money_table` 은 월임대료까지 네 칸이 맞아야 한 줄로 인정해, 이런 공고의 보증금을 통째로 놓쳤다
    (2026-12-06 `gh:864` — 화면・llms・JSON-LD 어디에도 금액이 없었다).

    계약금+잔금=계 가 맞는 줄만 쓴다 — 다른 표(분양가・부채 등)의 숫자를 보증금으로 삼지 않는다.
    """
    lines = (text or "").splitlines()
    deposits: list[int] = []
    for index, line in enumerate(lines):
        head_pos = sum(len(part) + 1 for part in lines[: index + 1])
        if "임대보증금" not in line:
            continue
        # 머리글의 단위(임대보증금(천원))를 따른다 — 표 숫자를 원으로 읽으면 3억7,244만원이
        # '37만원'이 된다(2026-12-11 하남 장기전세).
        unit = deposit_unit(text, head_pos)
        for row in lines[index : index + 12]:
            if "|" not in row:
                continue
            cells = [cell.strip() for cell in row.split("|")]
            if not any(_TYPE_CELL.match(cell) for cell in cells):
                continue
            amounts = [value for value in (won(cell) for cell in cells) if value]
            if len(amounts) < 3:
                continue
            raw_total, raw_contract, raw_balance = amounts[0], amounts[1], amounts[2]
            if abs((raw_contract + raw_balance) - raw_total) > max(3, raw_total * 0.02):
                continue
            total = _deposit_value(raw_total, unit)
            if total is None or not (100_000 <= total <= DEPOSIT_MAX):
                continue
            deposits.append(total)
    return money_range(deposits)


# 금액 뒤에 붙으면 그 금액은 임대조건이 아니라 전환·예시 설명이다 — 범위에 넣으면
# "보증금 100만원~300만원 · 월 1만원"처럼 공고문에 없는 값이 카드에 나갔다(2026-12-11).
_AMOUNT_EXAMPLE_TAIL = (
    "단위", "추가", "감소", "증가", "예시", "전환", "낮출", "낮추", "올릴", "올리", "증액", "감액",
    # 2026-12-16: 임대조건이 아닌 금액이 문장 속에서 임대보증금으로 채택됐다
    #   sh:314905 "…원룸 평균 시세는 보증금 1,000만원 기준, 월세 약 625,000원" (실제 300만원)
    #   lh:…1213 "…임대보증금의 일부인 50만원을 유보금으로 우선공제" (실제 793만원)
    "유보금", "공제", "기준",
)
# 금액 **앞**에 붙는 예시 표시 — 매입임대 공고문은 예시를 문장 앞에 두고 뒤에는 '낮출 경우'처럼
#   감소·추가 같은 말을 쓰지 않는다: "☞ (예시) 임대보증금을 300만원 낮출 경우 월임대료 8,750원 증가".
#   뒤쪽 단어만 보던 규칙이 이 문장을 놓쳐 매입임대 3건(1105·1156·1157)의 임대보증금이 300만원으로 나갔다(2026-12-14).
_AMOUNT_EXAMPLE_HEAD = (
    "예시", "☞", "예)", "예)", "→", "e.g", "예:", "예 :",
    # 2026-12-16: '전세금 지원한도 1억 2,000만원' 같은 한도 금액은 이 집의 임대조건이 아니다.
    # '시세'는 넣지 않는다 — LH 임대조건 표의 "시중 시세의 40% (임대보증금 100만원)" 이 통째로 빠졌다.
    "지원한도",
)


def is_example_amount(head: str, tail: str = "") -> bool:
    """금액 앞뒤 문맥이 예시·전환 설명이면 True — 임대조건 후보에서 뺀다.

    head : 금액 앞 40자(같은 문장) · tail : 금액 뒤 12~16자
    """
    # 앞 문맥은 같은 줄 안에서만 본다 — 바로 위 줄의 예시 표시가 다음 줄 금액을 걸러 버리지 않게
    head = head.rsplit("\n", 1)[-1]
    if any(word in tail for word in _AMOUNT_EXAMPLE_TAIL):
        return True
    return any(word in head for word in _AMOUNT_EXAMPLE_HEAD)


def _amount_is_example(tail: str, head: str = "") -> bool:
    return is_example_amount(head, tail)


# ── 매입·전세임대 공고문의 '상호전환 예시' 금액 ──────────────
# 매입·전세임대 공고문은 실제 임대조건 대신 전환 **예시**를 적는다.
#
#     "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소"
#     "☞ (예시) 임대보증금을 300만원 낮출 경우 월임대료 8,750원 증가"
#
# 문맥(예시·낮출 경우·추가 납부)을 읽는 규칙(is_example_amount)은 2026-12-14 에 표·문장 경로를 막았지만,
# **이미 금액 칸에 들어간 뒤**에 쓰이는 경로(해설 guide.rent·요약 한 줄·카드 요약)는 그 문맥이 없어
# 같은 숫자를 그대로 임대조건으로 쓴다 — lh:…1086·1105·1156·1157 의 `amount` 가 "보증금 300만원"이었다.
# 그래서 숫자 조합 자체로 한 번 더 가른다. 화면 쪽 같은 규칙: web/lib/rental-terms.ts 의
# `isTransitionExampleRent`(2026-12-15, PR #59) — 두 곳의 판정이 어긋나면 화면·수집이 다른 말을 한다.
TRANSITION_EXAMPLE_DEPOSIT = 3_000_000
# 예시의 월임대료 증감액 — 15,000원(증액 6%)·8,750원(감액 3.5%)과 해설이 '1만원'으로 줄여 적은 값
TRANSITION_EXAMPLE_RENTS = (8_750, 10_000, 15_000)
# 2026-12-20 lh:…1154·1186 — 매입임대 공고문의 임대보증금은 1순위 100만원·2·3순위 200만원이고,
#   월임대료는 '시중 시세 40~50%(주택별 별도)'다. 같은 공고문의 전환 예시
#   "임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소" 의 15,000원이 월임대료로 굳어
#   (보증금 100만원~200만원, 월 1만 5,000원) 카드·JSON-LD·계산기 딥링크까지 퍼졌다.
#   보증금이 100·200만원 조합이고 월임대료가 15,000원 하나면 그 전환 예시로 본다.
#   (100만~200만원 / 월 1만원 은 실제 임대조건으로 보는 기존 test_1215_transition_example 와 충돌하지 않게 15,000원만 본다)
TRANSITION_EXAMPLE_RANK_DEPOSITS = (1_000_000, 2_000_000)
TRANSITION_EXAMPLE_RANK_RENTS = (15_000,)


def is_purchase_lease(category: object = None) -> bool:
    """매입·전세임대 공고인가 — 상호전환 예시문이 붙는 유형(유형을 모르면 보수적으로 본다)."""
    return not category or "매입" in str(category)


def is_transition_example_rent(
    deposit: tuple[int | None, int | None],
    rent: tuple[int | None, int | None],
    *,
    allow_missing_monthly: bool = False,
    text: object = None,
) -> bool:
    """보증금·월임대료 **숫자**가 상호전환 예시인가 (화면 `isTransitionExampleRent` 와 같은 규칙).

    보증금이 정확히 300만원이고 월임대료가 1만원·15,000원·8,750원(또는 값이 같은 범위)일 때만 예시로 본다.
    실제 임대조건이 300만원대인 공고가 흔하므로(60만원/60만원, 60만원/1만원, 100만~200만원/1만원,
    238만~1,700만원/20~22만원, 5,500만원, 영구임대 293만~410만원) **조합**으로만 판정한다.

    2026-12-21 (`lh:…1150`): 보증금 60만원 + 월 15,000원 조합은 숫자로는 실제 조건(보증금 60만원/월 1만원)과
    구별되지 않는다. `text`(첨부 공고문 본문)를 주면 그 월세 금액이 **전환 예시 문장에만**
    ("임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소") 등장하는지로 한 번 더 가른다.

    allow_missing_monthly : 월임대료가 비어 있어도 보증금 300만원 하나면 예시로 본다 — 해설(guide.rent)처럼
        사람이 쓴 글을 읽는 자리에서만 켠다. 공고문 표에서 읽은 300만원은 실제 임대조건일 수 있다(전세형).
    text : 첨부 공고문 본문 — 주면 문맥 판정(예시 문장에만 나온 금액)도 함께 본다.
    """
    numeric = False
    if deposit == (TRANSITION_EXAMPLE_DEPOSIT, TRANSITION_EXAMPLE_DEPOSIT):
        if not rent[0]:
            numeric = allow_missing_monthly
        elif rent[0] == rent[1] and rent[0] in TRANSITION_EXAMPLE_RENTS:
            numeric = True
    # 매입임대 보증금 100·200만원 조합 + 월 15,000원 — 전환 예시 금액 (2026-12-20 lh:…1154·1186)
    elif deposit[0] in TRANSITION_EXAMPLE_RANK_DEPOSITS and deposit[1] in TRANSITION_EXAMPLE_RANK_DEPOSITS:
        numeric = bool(rent[0]) and rent[0] == rent[1] and rent[0] in TRANSITION_EXAMPLE_RANK_RENTS
    if numeric:
        return True
    if text and rent[0] and rent[0] == rent[1] and is_transition_example_rent_in_text(rent[0], text):
        return True
    return False


def drop_transition_example(
    deposit: tuple[int | None, int | None],
    rent: tuple[int | None, int | None],
    *,
    text: object = None,
) -> tuple[tuple[int | None, int | None], tuple[int | None, int | None]]:
    """전환 예시로 판정된 금액은 임대조건에서 뺀다 — DB 금액 칸·`amount`·요약으로 굳지 않게.

    숫자 조합이 예시(보증금 300만원 등)면 보증금·월세를 둘 다 비운다. `text` 문맥으로만 예시로
    판정된 경우(`lh:…1150` 보증금 60만원 + 예시 월 15,000원)는 **월세만** 비운다 — 보증금은 실제 조건이다.
    """
    if is_transition_example_rent(deposit, rent):
        return (None, None), (None, None)
    if text and is_transition_example_rent(deposit, rent, text=text):
        return deposit, (None, None)
    return deposit, rent


# 카드 한 줄의 덩이 구분자 — card_summary 가 만드는 "보증금 … · 대상 · 마감" 과 같은 꼴
_SUMMARY_SEGMENT = re.compile(r"\s*[·|]\s*")
# 금액 덩이의 이름표 — 긴 것부터 본다("월" 보다 "월임대료" 가 먼저)
_DEPOSIT_LABELS = ("임대보증금", "보증금")
_RENT_LABELS = ("월임대료", "월세", "월")


def _segment_money(segment: str, labels: tuple[str, ...]) -> tuple[int | None, int | None] | None:
    """'보증금 238만원~1,700만원' 같은 덩이 → (최소, 최대). 이름표가 없으면 None."""
    for label in labels:
        if not segment.startswith(label):
            continue
        values = [won(part) for part in re.split(r"[~∼\-–]", segment[len(label) :]) if part.strip()]
        found = [value for value in values if value is not None]
        if not found:
            return None
        return min(found), max(found)
    return None


def is_transition_example_amount(
    text: object, *, allow_missing_monthly: bool = False, context: object = None
) -> bool:
    """한 줄에 적힌 금액이 전환 예시인가 — "보증금 300만원", "보증금 300만원 · 월 1만원".

    `amount`(fill_amount 결과)·요약 한 줄처럼 **글자로** 남은 금액을 가른다(숫자 판정은
    is_transition_example_rent). 이름표가 붙은 덩이만 읽고, 보증금을 못 찾으면 False.
    context(첨부 본문)를 주면 그 월세가 전환 예시 문장에만 나오는지도 본다 (2026-12-21).
    """
    deposit: tuple[int | None, int | None] | None = None
    rent: tuple[int | None, int | None] = (None, None)
    for segment in _SUMMARY_SEGMENT.split(str(text or "")):
        segment = segment.strip()
        if not segment:
            continue
        found = _segment_money(segment, _DEPOSIT_LABELS)
        if found:
            deposit = found
            continue
        found = _segment_money(segment, _RENT_LABELS)
        if found:
            rent = found
    if deposit is None:
        return False
    return is_transition_example_rent(
        deposit, rent, allow_missing_monthly=allow_missing_monthly, text=context
    )


def strip_transition_example_amount(text: object, *, allow_missing_monthly: bool = False) -> str:
    """앞쪽에 붙은 전환 예시 금액 덩이를 걷어 낸 나머지 — "보증금 300만원 · 청년 대상" → "청년 대상".

    걷어 내는 것은 예시 금액이 **앞에서부터 이어지는 동안**뿐이다(화면 `stripTransitionExampleLead` 와 같다).
    본문 문장 안의 300만원은 건드리지 않는다 — 예시를 설명하는 문장은 그대로 두는 편이 낫다.
    """
    segments = [part.strip() for part in _SUMMARY_SEGMENT.split(str(text or "")) if part.strip()]
    cut = 0
    while cut < len(segments) and _is_example_money_segment(segments[cut], allow_missing_monthly=allow_missing_monthly):
        cut += 1
    # 걷어 낼 것이 없으면 원문 그대로 — 쉼표·가운데점 고침으로 다른 글을 바꾸지 않는다
    if cut == 0:
        return str(text or "").strip()
    return " · ".join(segments[cut:])


def _is_example_money_segment(segment: str, *, allow_missing_monthly: bool = False) -> bool:
    """덩이 하나가 전환 예시 금액인가 — 이름표가 붙은 "보증금 300만원"과 맨 숫자 "300만원" 둘 다."""
    deposit = _segment_money(segment, _DEPOSIT_LABELS)
    rent = _segment_money(segment, _RENT_LABELS)
    if deposit is not None:
        return is_transition_example_rent(deposit, rent or (None, None), allow_missing_monthly=allow_missing_monthly)
    value = won(segment)
    if value is None:
        return False
    return value in (TRANSITION_EXAMPLE_DEPOSIT, *TRANSITION_EXAMPLE_RENTS)


# ── 첨부 문맥으로 거르는 전환 예시 월세 (2026-12-21 lh:…1150) ────────────────
# 매입임대 공고문은 실제 월세 대신 전환 **예시**를 적는다.
#     "☞ (예시) 임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소"
# lh:…1150 은 보증금 60만원 + 월 15,000원이었는데, 15,000원은 이 예시 문장에만 나오는 금액이고
# 실제 월세는 "시중 시세 40% 수준(주택별 별도)"다. 보증금 60만원/월 1만원 같은 실제 임대조건도
# 있어 숫자 조합만으로 넓히면 오탐이 나므로, **그 금액이 예시 문장에만 등장하는지**를 첨부 본문
# 전체에서 확인한다. 화면(lib/rental-terms.ts `isTransitionExampleRentInText`)도 같은 규칙이다.
_AMOUNT_WON_TOKEN = re.compile(r"(?:\d[\d,]*\s*억\s*)?(?:\d[\d,]*\s*만\s*)?(?:\d[\d,]*\s*)?원")
_TRANSITION_CHANGE_VERB = re.compile(r"(?:더\s*내면|추가\s*납부|낮출\s*경우|낮추면|올리면|올릴\s*경우|증액|감액|전환)")
_TRANSITION_CHANGE_DIR = re.compile(r"(?:감소|증가|줄어|늘어|줄고|늘고|낮아|높아)")
_MONTHLY_WORD = re.compile(r"(?:월\s*임대료|월\s*세)")
_DEPOSIT_OR_EXAMPLE = re.compile(r"(?:임대\s*)?보증금|예시|☞")


def _text_sentences(text: object) -> list[str]:
    """줄바꿈과 문장부호로 나눈 문장 조각 — 날짜의 마침표(`12. 22.`)는 문장 끝이 아니다."""
    out: list[str] = []
    for line in str(text or "").splitlines():
        if not line.strip():
            continue
        start = 0
        for end in sentence_ends(line):
            piece = line[start:end].strip()
            if piece:
                out.append(piece)
            start = end
        tail = line[start:].strip()
        if tail:
            out.append(tail)
    return out


def _transition_rent_sentence(sentence: str) -> bool:
    """"보증금을 더 내면 월임대료가 줄어든다" 꼴의 전환 예시 문장인가."""
    text = str(sentence or "")
    return bool(
        _TRANSITION_CHANGE_VERB.search(text)
        and _TRANSITION_CHANGE_DIR.search(text)
        and _MONTHLY_WORD.search(text)
        and _DEPOSIT_OR_EXAMPLE.search(text)
    )


def _won_tokens(text: str) -> list[int]:
    values: list[int] = []
    for match in _AMOUNT_WON_TOKEN.finditer(text):
        value = won(match.group(0))
        if value:
            values.append(value)
    return values


def is_transition_example_rent_in_text(amount: object, text: object) -> bool:
    """월세 금액이 **전환 예시 문장에만** 등장하는가 — 첨부 공고문 문맥 판정 (2026-12-21).

    본문에서 그 금액이 나오는 문장을 모두 찾아, 하나라도 전환 예시 문장이 아니면(실제 임대조건을
    적은 문장이면) False. 예시 문장에만 나오면 True. 금액이 아예 없으면 False.
    """
    try:
        value = int(amount or 0)
    except (TypeError, ValueError):
        return False
    if value <= 0 or not text:
        return False
    seen = False
    for sentence in _text_sentences(text):
        if value not in _won_tokens(sentence):
            continue
        seen = True
        if not _transition_rent_sentence(sentence):
            return False
    return seen


# ── 문장 하나가 상호전환 예시인 경우 (2026-12-15) ──────────────────
# 2차 가공이 쓴 '놓치기 쉬운 점'에 "…전환 이율은 연 6%입니다. 300만원을 더 내면 월 15,000원이
# 줄어듭니다."가 붙어, 상세 확인 포인트가 예시 금액으로 끝나던 글이 있었다(lh:…1154·1186).
# 금액만으로 판정하지 않는다 — "보증금 300만원 이하인 주택" 같은 실제 조건 문장이 흔하고,
# 금액·전환 동사·예시 금액이 **한 문장에 같이** 있을 때만 걷어 낸다(화면 isTransitionExampleSentence 와 같은 규칙).
_TRANSITION_DEPOSIT_TEXT = re.compile(r"300\s*만\s*원|3,000,000\s*원")
_TRANSITION_RENT_TEXT = re.compile(r"(?:15,000|8,750|1\s*만)\s*원")
_TRANSITION_VERB = re.compile(r"(?:더\s*내면|추가\s*납부|낮출\s*경우|낮추면|올리면|올릴\s*경우|전환)")


def is_transition_example_sentence(sentence: object) -> bool:
    """문장 하나가 상호전환 예시를 옮겨 적은 것인가 — "300만원을 더 내면 월 15,000원이 줄어듭니다"."""
    text = str(sentence or "")
    return bool(_TRANSITION_DEPOSIT_TEXT.search(text) and _TRANSITION_RENT_TEXT.search(text) and _TRANSITION_VERB.search(text))


def split_sentences_keep(text: object) -> list[str]:
    """문장부호를 포함한 문장 조각 — 이어 붙이면 원문이 된다(공백만 다르다)."""
    value = clean(text)
    parts: list[str] = []
    start = 0
    for end in sentence_ends(value):
        piece = value[start:end].strip()
        if piece:
            parts.append(piece)
        start = end
    tail = value[start:].strip()
    if tail:
        parts.append(tail)
    return parts


def strip_transition_example_sentences(text: object, *, limit: int = 0) -> str:
    """글에서 상호전환 예시 문장만 걷어 낸다 — 확인 포인트(함정·놓치기 쉬운 점)에 쓴다.

    걷어 내고 아무것도 남지 않으면 빈 문자열을 돌려주고, 부르는 쪽이 그 항목을 버린다.
    limit 를 주면 남은 글을 문장 경계에서 그 길이에 맞춘다(`fit_sentences`).
    """
    source = clean(text)
    if not source:
        return ""
    parts = split_sentences_keep(source)
    kept = [part for part in parts if not is_transition_example_sentence(part)]
    # 손댈 문장이 없으면 원문 그대로 — 공백 고침으로 다른 글을 바꾸지 않는다
    if len(kept) == len(parts):
        return source
    joined = " ".join(kept).strip()
    return fit_sentences(joined, limit) if limit else joined


def strip_transition_example_lead(
    text: object, *, category: object = None, has_terms: bool = False
) -> str:
    """본문 첫 줄이 전환 예시 금액으로 시작하면 그 덩이를 걷어 낸다 (화면 `stripTransitionExampleLead` 와 같다).

    2차 가공 본문은 `card_summary`(보증금·대상·마감)로 만든 한 줄인데, 금액 칸을 비우기 전에 만들어진 글은
    "보증금 300만원 · 신혼부부, 한부모가족 대상 · 12월 16일까지 접수"로 남아 첫 줄에서 같은 오해가 남는다.
    확정 금액(`has_terms`, DB 금액 칸)이 있는 글·매입·전세임대가 아닌 글·여러 문단 글은 건드리지 않는다.
    """
    body = str(text or "")
    if not body.strip() or has_terms:
        return body
    if not is_purchase_lease(category):
        return body
    paragraphs = body.split("\n")
    # 본문이 한 줄짜리일 때만 (2차 가공 요약). 여러 문단 본문은 손대지 않는다.
    filled = [index for index, line in enumerate(paragraphs) if line.strip()]
    if len(filled) != 1:
        return body
    index = filled[0]
    line = paragraphs[index].strip()
    rest = strip_transition_example_amount(line, allow_missing_monthly=True)
    if rest == line:
        return body
    paragraphs[index] = rest
    return "\n".join(paragraphs) if rest else ""


# 임대조건 문장에서 찾는 라벨 — `임대료`(일반)를 넣어 두면 "임대료 및 임대보증금(60만원)" 같은 문장에서
#   보증금을 월세로 복사한다(2026-12-19 lh:…1216). 그래도 남겨 두는 이유는 "임대료 8만원" 처럼 일반 라벨만
#   쓰는 공고가 있어서다 — 라벨과 숫자 사이에 `보증금` 이 있으면 그 매치를 버린다.
_RENT_LABEL_WORDS = ("월임대료", "월 임대료", "임대료")
_DEPOSIT_LABEL_WORDS = ("임대보증금", "보증금")

# 공고문이 **월세를 단지·주택형마다 따로 정한다**고 적은 자리 — 이때 읽힌 월세가 보증금과 같으면
#   그 값은 보증금을 월세로 옮겨 적은 것이다(lh:…1216: "보증금 60만원 · 월 60만원").
_RENT_BY_UNIT = re.compile(
    r"주택별\s*(?:임대조건|월\s*임대료|월세)"
    r"|월\s*임대료[^\n]{0,12}주택별"
    r"|임대조건[^\n]{0,12}주택별"
    r"|주택\s*내역[^\n]{0,12}참조"
    r"|월\s*세[^\n]{0,8}별도"
    r"|월\s*임대료[^\n]{0,8}별도"
)


def rent_varies_by_unit(text: object) -> bool:
    """공고문이 월세를 단지·주택형마다 따로 정한다고 적었는가 (`주택별`·`별도`·`주택내역 참조`)."""
    return bool(_RENT_BY_UNIT.search(str(text or "")))


def drop_per_unit_rent(
    deposit: tuple[int | None, int | None],
    rent: tuple[int | None, int | None],
    text: object,
) -> tuple[tuple[int | None, int | None], tuple[int | None, int | None]]:
    """공고문이 월세를 '주택별·별도'라고 적었는데 월세=보증금이면 월세를 비운다.

    지금 카드·JSON-LD·계산기 프리필이 모두 같은 값(60만원/60만원)을 쓰면서, 같은 카드의 요약문은
    "월 임대료는 주택별로 따로 정해진다"고 적었다 — 한 화면에서 두 말이 충돌했다(2026-12-19 lh:…1216).
    두 값이 다를 때는 건드리지 않는다: 보증금과 월세가 우연히 같은 공고도 실제 임대조건이다.
    """
    if not rent[0] or rent != deposit:
        return deposit, rent
    if not rent_varies_by_unit(text):
        return deposit, rent
    return deposit, (None, None)


def rent_money(text: str) -> tuple[tuple[int | None, int | None], tuple[int | None, int | None]]:
    """보증금·월세 범위 — 표를 먼저 읽고, 표가 없으면 '임대보증금 …' 문장에서 읽는다.

    2026-12-19 lh:…1216: LH 상세의 `임대조건 시중 시세 40%수준의 임대료 및 임대보증금(60만원)` 에서
    일반 라벨 `임대료` 가 ` 및 임대보증금(60만원` 을 함께 잡아 **보증금 60만원을 월세로 복사**했다
    (같은 카드 요약문은 "월 임대료는 주택별로 따로" 라고 적어 한 화면에서 두 말이 충돌했다).
    라벨과 숫자 사이에 `보증금` 이 끼어 있으면 그 매치는 버린다 — 뒤따르는 숫자는 임대료가 아니다.
    """
    deposit, rent = money_table(text)
    if deposit[0] and rent[0]:
        return drop_per_unit_rent(deposit, rent, text)
    body = clean(text)
    deposit_values = [
        value
        for label in _DEPOSIT_LABEL_WORDS
        for match in re.finditer(re.escape(label) + r"[^0-9]{0,12}((?:[\d,]+\s*억\s*)?[\d,]+\s*(?:만\s*)?원?)", body)
        # "100만원 단위로"·"300만원 추가 납부할 경우"·"(예시) … 300만원 낮출 경우" 처럼 금액이 아닌 문장은 건너뛴다
        if not _amount_is_example(body[match.end(): match.end() + 12], body[max(0, match.start() - 40): match.start()])
        for value in [won(match.group(1))]
        if value is not None and 100_000 <= value <= DEPOSIT_MAX
    ]
    rent_values = [
        value
        for label in _RENT_LABEL_WORDS
        for match in re.finditer(re.escape(label) + r"[^0-9]{0,12}((?:[\d,]+\s*억\s*)?[\d,]+\s*(?:만\s*)?원?)", body)
        # 라벨과 숫자 사이에 `보증금` 이 있으면 그 숫자는 보증금이다 — `임대료 및 임대보증금(60만원)`
        if "보증금" not in body[match.start() + len(label): match.start(1)]
        # `최대전환시 월임대료 80,020원` — 전환 조건의 월세는 기본 임대조건이 아니다 (2026-12-31 lh:…1250)
        if not _max_conversion_before(body, match.start())
        if not _amount_is_example(body[match.end(): match.end() + 12], body[max(0, match.start() - 40): match.start()])
        for value in [won(match.group(1))]
        if value is not None and 10_000 <= value <= 3_000_000
    ]
    fallback_deposit = money_range(deposit_values)
    if not (deposit[0] or fallback_deposit[0]):
        # 월임대료 칸이 없는 표(임대보증금만 있는 장기전세) — 보증금만이라도 읽는다
        fallback_deposit = deposit_only_table(text)
        if not fallback_deposit[0]:
            # SH 장기전세의 `전세금액(천원)` 표 — 계약금+잔금=전세금인 행에서 보증금 범위를 읽는다
            fallback_deposit = jeonse_table(text)
    fallback_rent = money_range(rent_values)
    if not rent[0] and not fallback_rent[0]:
        # 마지막 그물 — '보증금 · 임대료' 머리글 아래 한 줄에 금액이 나란히 있는 표 (2026-12-15 sh:314674)
        row_deposit, row_rent = rent_from_unit_table(text)
        fallback_deposit = fallback_deposit if fallback_deposit[0] else row_deposit
        fallback_rent = row_rent
    return drop_per_unit_rent(
        *drop_transition_example(
            (deposit[0] or fallback_deposit[0], deposit[1] or fallback_deposit[1]),
            (rent[0] or fallback_rent[0], rent[1] or fallback_rent[1]),
            text=text,
        ),
        text,
    )


# ── '보증금 · 임대료'가 나란히 있는 공급주택 표 ───────────────
# 2026-12-15 sh:314674 — 공고문의 공급주택 표가 머리글과 값을 서로 다른 줄에 풀어 놓아
#
#     공급대상 방개수 면적(㎡) 임대조건(원) 모집호수계 전용 공용 보증금 임대료
#     501호 0 34.29 25.83 8.46 55,000,000 511,000 1호
#
# 보증금은 잡히고 **월임대료는 비었다**(카드 '기간 확인', 계산기 동선 단절). '임대료' 머리글 뒤로
# 숫자가 이어지지 않아 라벨 규칙으로는 읽을 수 없으니, 머리글 아래 행에서 보증금·월임대료를 고른다.
_ROW_HEADER = re.compile(r"보증금[^\n]{0,20}?임대료")
# 금액만 — 호수(`501호`)·면적(`34.29`)은 금액이 아니다
# 쉼표 앞뒤 공백(`37 ,620,000`)도 같은 금액이다 — PDF 추출이 띄어 놓은 줄(2026-12-25 sh:315491)
# 2026-12-27 lh:…1226 — 면적이 소수로 풀린 `59.688000000000002`·`17.9024` 의 소수 조각
#   (`688000000000002`·`9024`)을 금액으로 세지 않는다. 소수점·숫자에 붙은 조각은 버린다.
_ROW_MONEY = re.compile(r"(?<![.\d])(?:\d{1,3}(?:[ \t]*,[ \t]*\d{3})+|\d{4,})(?![.\d])")
# SH '상세' 공급주택목록 8열 표 — 임대보증금(원)·임대료(원)·임대보증금(천원)·임대료(원) 가 두 번(60%·70%)
#   sh:315491: 한 행 `37 구로구 아이유하임 3A … 83,520,000 860,700 206,850 172,100 97,440,000 1,004,100 241,310 200,800`
#   — 기본열(보증금 원·월세 원)은 1·2번째와 5·6번째, 3·7번째는 천원 단위 보증금(전세형 상한)이다.
#   모든 숫자를 보증금 후보로 세면 70% 월세 1,004,100 을 보증금으로, 천원 보증금 241,310 을 월세로 오해한다.
_SH_LABEL = re.compile(r"(임대\s*보증금|임대\s*료)\s*\(\s*(천\s*원|원)\s*\)")


def _sh_basic_columns(header: str) -> list[int] | None:
    """SH 8열 표 머리글에서 '기본' 열(보증금이 원 단위인 쌍)의 보증금 자리 번호(0·4)."""
    labels = [(re.sub(r"\s+", "", match.group(1)), re.sub(r"\s+", "", match.group(2))) for match in _SH_LABEL.finditer(header)]
    if len(labels) < 8:
        return None
    columns = [
        index
        for index in range(len(labels) - 1)
        if labels[index] == ("임대보증금", "원") and labels[index + 1] == ("임대료", "원")
    ]
    return columns or None


def sh_detail_table(text: object) -> tuple[tuple[int | None, int | None], tuple[int | None, int | None]]:
    """SH 상세 공급주택목록 8열 표 — 60%·70% **기본열**(보증금 원·월세 원)만 읽는다."""
    lines = str(text or "").splitlines()
    deposits: list[int] = []
    rents: list[int] = []
    columns: list[int] | None = None
    for line in lines:
        if "임대보증금" in line and _SH_LABEL.search(line):
            columns = _sh_basic_columns(line)
            continue
        if not columns:
            continue
        if not _ROW_NUMBER.match(line) or "※" in line:
            continue
        if not re.search(r"\d{1,2}[A-Z]\b", line) and not _ROW_UNIT.search(line):
            continue
        tokens = list(_ROW_MONEY.finditer(line))
        if len(tokens) < 8:
            continue
        money = tokens[-8:]  # 앞의 호수(`0201`)·면적 조각을 뺀 마지막 8칸이 금액 열
        for column in columns:
            if column + 1 >= len(money):
                continue
            deposit = _num_value(money[column].group(0))
            rent = _num_value(money[column + 1].group(0))
            if 1_000_000 <= deposit <= DEPOSIT_MAX and 10_000 <= rent <= 3_000_000:
                deposits.append(deposit)
                rents.append(rent)
    return money_range(deposits), money_range(rents)


# 공급주택 표의 행은 주택형·호로 시작한다 (다른 표의 글·숫자를 임대조건으로 삼지 않게)
_ROW_UNIT = re.compile(r"\d+\s*(?:호|형)")
# 호·형 표기 없이 호실 번호로만 시작하는 행 — `201 26.59 3,000,000 308,000` (2026-12-16 sh:314905),
#   `303 아동양육 60.0000 12.7940 72.7940 3층 2 7,930,000 562,710` (lh:…1213)
_ROW_NUMBER = re.compile(r"^\s*\d{1,4}\s+\S")
# 표 안의 묶음 이름 줄 — `12호`·`1동` (행이 아니라 같은 표가 이어진다는 표시)
_ROW_GROUP = re.compile(r"^\s*\d{1,4}\s*(?:호|동|층)\s*$")


# ── 단위 표 머리글의 금액 열 배치 — 기본 조건과 최대증액·감액·전환 조건을 가른다 ──────
#   2026-12-31 lh:…1250: `임대보증금 | 월임대료 | 최대전환시 임대보증금 | 최대전환시 월 임대료` × 2묶음(8칸)
#   2027-01-01 lh:…1245: `임대보증금 | 월임대료 | 증액전환시 하한기준액 | 임대보증금 | 월임대료` × 2구분(10칸)
#   2027-01-01 lh:…1246: `임대보증금 | 월임대료 | 임대보증금 | 월임대료` × 2구분(8칸, 뒤 짝은 보증금 최대감액시)
#   열 이름만 세어 8칸을 [기본, 월세, 최대전환, 월세] × 2 로 읽으면 lh:…1245 에서 하한기준액·최대증액
#   보증금이 기본 자리에 섞이고, lh:…1246 에서 최대감액 보증금·월세가 기본 범위에 섞인다.
_UNIT_CONDITION_LABEL = re.compile(r"기본\s*임대조건|최대\s*증액|최대\s*감액|최대\s*전환|증액\s*전환|보증금\s*최대")


def _unit_amount_column(cell: str) -> tuple[str | None, bool]:
    """공급주택 표 머리글 한 칸 → ('deposit' | 'rent' | 'floor', 전환 조건 표시). 금액 열이 아니면 (None, False)."""
    text = re.sub(r"\s+", "", cell)
    text = re.sub(r"\(원\)|\[원\]|（원）", "", text)
    if not text:
        return None, False
    if "하한기준액" in text:
        return "floor", True   # 증액전환시 월세 하한 — 기본 임대조건 월세가 아니다
    # 2027-01-02 lh:…1240: `상한임대보증금 | 하한월임대료` 는 보증금을 올려 월세를 낮춘 전환 조건 — 기본 조건이 아니다
    conversion = any(word in text for word in ("최대전환", "최대증액", "최대감액", "전환시")) or "상한" in text or "하한" in text
    if text.endswith("임대보증금") or text in ("보증금", "임대보증금"):
        return "deposit", conversion
    if "월임대료" in text or text in ("임대료", "월세"):
        return "rent", conversion
    return None, False


def _unit_amount_columns(line: str) -> list[tuple[str, bool]] | None:
    """단위 표 머리글 줄의 금액 열 — `임대보증금 | 월임대료 …` 가 이어지는 구간을 글자 칸을 건너뛰며 끝까지 읽는다.

    2027-01-02 lh:…1240: 머리글이
      `기본임대보증금 | 기본월임대료 | 상한임대보증금 | 하한월임대료 | 임대료하한기준액 | 계약금 | 잔금` × 2구분
    14칸이다. 예전에는 `계약금`(금액 열이 아님)에서 읽기를 끊어 5칸만 세고, 행의 끝 5칸(2·3순위 꼬리)만 읽었다.
    금액 열이 아닌 칸은 'gap' 으로 자리(열 번호)만 지켜 두고 뒤 구분의 금액 열까지 계속 읽는다.
    """
    if "|" not in line:
        return None
    cells = [cell.strip() for cell in line.split("|")]
    begin = next((i for i, cell in enumerate(cells) if _unit_amount_column(cell)[0] == "deposit"), None)
    if begin is None:
        return None
    columns: list[tuple[str, bool]] = []
    for cell in cells[begin:]:
        kind, conversion = _unit_amount_column(cell)
        columns.append(("gap", False) if kind is None else (kind, conversion))
    if not any(kind == "rent" for kind, _ in columns):
        return None
    return columns


def _unit_group_labels(lines: list[str], index: int, count: int) -> list[str] | None:
    """표 머리글 위의 묶음(구분) 이름 줄 — 마지막 count 칸(`수급자 …` / `그외(소득 70%이하)`)."""
    if count < 2:
        return None
    for back in range(1, 6):
        at = index - back
        if at < 0:
            break
        line = lines[at]
        if "|" not in line:
            continue
        cells = [cell.strip() for cell in line.split("|")]
        if len(cells) < count or not all(cells[-count:]):
            continue
        # `기본임대조건 | 보증금 최대증액시 …` 같은 조건 이름 줄은 구분 이름이 아니다
        if all(_UNIT_CONDITION_LABEL.search(cell) for cell in cells[-count:]):
            continue
        return cells[-count:]
    return None


def _unit_table_layout(lines: list[str], index: int) -> dict[str, object] | None:
    """단위 표 머리글(lines[index])의 금액 열 배치 — 구분마다 [기본 짝, 최대전환·증액·감액 짝]."""
    columns = _unit_amount_columns(lines[index])
    if not columns:
        return None
    pairs: list[dict[str, object]] = []
    position = 0
    while position < len(columns):
        kind, conversion = columns[position]
        if kind in ("floor", "gap"):
            position += 1
            continue
        if kind == "deposit" and position + 1 < len(columns) and columns[position + 1][0] == "rent":
            pairs.append(
                {
                    "deposit": position,
                    "rent": position + 1,
                    "conversion": bool(conversion or columns[position + 1][1]),
                }
            )
            position += 2
            continue
        return None   # (보증금, 월세) 짝으로 읽히지 않는 머리글 — 다른 규칙에 맡긴다
    if not pairs:
        return None
    window = "\n".join(lines[max(0, index - 4) : index + 1])
    conversion_evidence = bool(re.search(r"최대\s*증액|최대\s*감액|최대\s*전환|하한\s*기준액", window))
    blocks: list[dict[str, dict[str, object]]] = []
    if any(bool(pair["conversion"]) for pair in pairs):
        for pair in pairs:
            if pair["conversion"]:
                if not blocks or "conversion" in blocks[-1]:
                    return None
                blocks[-1]["conversion"] = pair
            else:
                blocks.append({"basic": pair})
    elif conversion_evidence and len(pairs) >= 2 and len(pairs) % 2 == 0:
        # 열 이름에는 표시가 없어도 표 위 안내가 `최대증액/감액시` 라면 구분마다 [기본, 전환] 두 짝이다
        blocks = [{"basic": pairs[position], "conversion": pairs[position + 1]} for position in range(0, len(pairs), 2)]
    else:
        blocks = [{"basic": pair} for pair in pairs]
    return {
        "columns": len(columns),
        "blocks": blocks,
        "group_labels": _unit_group_labels(lines, index, len(blocks)),
        "has_conversion": any("conversion" in block for block in blocks),
    }


def _primary_unit_block(labels: list[str] | None, count: int) -> int | None:
    """구분이 둘 이상일 때 기준이 되는 한 묶음 — 없으면 None(모든 묶음을 합쳐 범위로).

    2027-01-01 lh:…1245: `수급자, … 차상위계층` / `그외(소득 70%이하)` → 그 외가 기본(시세 40%).
    lh:…1246: `소득80%이하` / `소득80%초과` → 80% 이하가 기본(시세 70%).
    lh:…1250 처럼 `1순위`·`2순위` 는 어느 쪽이 기본이라 할 수 없어 합쳐 범위로 둔다.
    """
    if not labels or len(labels) != count or count < 2:
        return None
    compact = [re.sub(r"\s+", "", label) for label in labels]
    for order, label in enumerate(compact):
        if "그외" in label:
            return order
    for order, label in enumerate(compact):
        if "초과" not in label and "이하" in label:
            return order
    return None


def _unit_table_rows(lines: list[str], index: int):
    """단위 표 머리글 아래의 행들 — 행을 한 번이라도 본 뒤 행 모양이 아닌 줄에서 표가 끝난다."""
    seen = False
    for row in lines[index + 1 : index + 500]:  # 표가 끝나는 줄에서 break 한다
        if not row.strip():
            continue  # 표 안의 빈 줄 — 같은 표가 이어진다(lh:…1206)
        # 2026-12-27 lh:…1226 — 임대조건이 아직 정해지지 않은 행(`임대조건 산정중(추후 안내예정)`).
        #   면적 소수 조각만 숫자로 남아 표를 닫아 버렸다(5~68호 64행 연속). 같은 표가 이어지므로 건너뛴다.
        if "산정중" in (compact := re.sub(r"\s+", "", row)) or "추후안내" in compact:
            continue
        amounts = [_num_value(token) for token in _ROW_MONEY.findall(row)]
        if not amounts and _ROW_GROUP.match(row):
            continue  # '12호'·'1동' 같은 묶음 이름 줄 — 같은 표가 이어진다(sh:314905)
        if not (_ROW_UNIT.search(row) or _ROW_NUMBER.match(row)):
            # 행이 끝나면 표도 끝난다 — 다음 표(서류·유의사항)의 숫자를 임대조건으로 삼지 않는다
            if seen:
                return
            continue
        seen = True
        yield row, amounts


# 단위 표의 보증금 하한 — 2027-01-02 lh:…1260(기숙사형 청년주택)은 기본 보증금이 60만원이라
#   1,000,000원 하한이면 기본 조건(600,000 · 월 169,000~324,000)이 버려지고 최대전환 조건만 남았다.
_UNIT_DEPOSIT_MIN = 100_000


def _is_unit_header_line(line: str) -> bool:
    """`보증금 … 임대료` 가 한 줄에 있는 **표 머리글** 인가 — 산문 줄은 머리글이 아니다.

    2027-01-02 lh:…1260: 안내문 `☞ … 정확한 임대조건(증액가능한 보증금 및 하한 임대료 등)은 계약시 확인 부탁드립니다.`
    가 `_ROW_HEADER`(`보증금…임대료`)에 걸려 표 머리글로 오인됐다. 그 줄 아래 주택 행들을 이 줄 기준으로 읽어
    최대전환 조건(보증금 1,810만~3,940만원 · 월 81,500~130,000원)만 기본 조건으로 남았다.
    · `|` 로 칸이 나뉜 줄은 표 머리글.
    · PDF 글자 추출처럼 `|` 없는 머리글(`… 보증금 임대료(월)`)은 산문 표시(접속사 `및`·쉼표·조사)가 없을 때만 머리글.
    """
    match = _ROW_HEADER.search(line)
    if not match:
        return False
    if "|" in line:
        return True
    gap = line[match.start() + len("보증금") : match.end() - len("임대료")]
    if "및" in gap or "또는" in gap or "," in line:
        return False
    rest = line[match.end() :].lstrip()
    # `임대료` 뒤에 단위 `(원)`·`(월)` 이나 같은 머리글이 다시 이어지거나, 줄이 끝나야 한다 — 조사(`를`·`는`…)가 붙으면 산문
    return not rest or rest.startswith("(") or "보증금" in rest


def _unit_row_values(row: str, columns: int) -> list[int | None] | None:
    """`|` 로 칸이 나뉜 표 행을 머리글과 같은 자리의 숫자로 읽는다 — 글자 칸이 끼어도 자리가 밀리지 않는다.

    xlsx 추출 표는 `값 | 값 | …` 한 줄이다(lh:…1240: 기본임대보증금 … 계약금 | 잔금 × 2구분).
    행의 끝 `columns` 칸을 머리글의 같은 칸 번호로 보고, 숫자로 읽히지 않는 칸(계약금의 `기본임대보증금의 10%` 등)은
    None 으로 둔다. `|` 가 없거나 칸 수가 모자라면 None — 부르는 쪽이 숫자 토큰 방식으로 돌아간다.
    """
    if "|" not in row:
        return None
    cells = [cell.strip() for cell in row.split("|")]
    if len(cells) < columns:
        return None
    values: list[int | None] = []
    for cell in cells[-columns:]:
        token = re.sub(r"[ \t,]", "", cell)
        values.append(int(token) if token.isdigit() else None)
    return values


def max_conversion_rents(text: object) -> set[int]:
    """최대전환·최대증액·최대감액·상한/하한 조건의 월세 값 — 기본 임대조건 월세가 아니다.

    2026-12-31 lh:…1250(최대전환시 80,020원) · 2027-01-01 lh:…1245(최대증액시) · lh:…1246(최대감액시).
    2027-01-02 lh:…1240(상한임대보증금·하한월임대료 — 최대 증액 시 월 15만 7,870원~23만 3,430원).
    머리글의 금액 열 배치(_unit_table_layout)에서 기본이 아닌 짝의 월세만 모은다.
    """
    lines = str(text or "").splitlines()
    out: set[int] = set()
    for index, line in enumerate(lines):
        if "|" not in line:
            continue
        layout = _unit_table_layout(lines, index)
        if not layout or not layout["has_conversion"]:
            continue
        conversions = [block["conversion"] for block in layout["blocks"] if block.get("conversion")]
        columns = int(layout["columns"])
        for row, amounts in _unit_table_rows(lines, index):
            block: list[int | None] | None = _unit_row_values(row, columns)
            if block is not None and any(
                block[int(pair["deposit"])] is None or block[int(pair["rent"])] is None for pair in conversions
            ):
                block = None   # 칸이 밀린 줄 — 숫자 토큰으로 읽는다
            if block is None:
                if len(amounts) < columns:
                    continue
                block = amounts[-columns:]
            for pair in conversions:
                deposit, rent = block[int(pair["deposit"])], block[int(pair["rent"])]
                if deposit is not None and rent is not None and _UNIT_DEPOSIT_MIN <= deposit <= DEPOSIT_MAX and 10_000 <= rent <= 3_000_000:
                    out.add(rent)
    return out


def rent_from_unit_table(text: object) -> tuple[tuple[int | None, int | None], tuple[int | None, int | None]]:
    """'보증금 … 임대료' 머리글 아래 한 행에서 보증금·월임대료를 읽는다.

    상호전환 설명 줄(`임대보증금 월임대료 상호전환 …`)은 표가 아니므로 건너뛴다 — 그 줄의 예시
    금액까지 임대조건으로 삼으면 2026-12-14 에 고쳤던 '300만원/1만원' 문제가 되돌아온다.

    2026-12-31 lh:…1250: 최대전환시 월세(80,020원)를 최저 월세로 잡던 문제 — 최대전환 월세는 후보에서 뺀다.
    2027-01-01 lh:…1245·1246: 머리글의 금액 열 이름으로 **기본 조건만** 읽는다.
      하한기준액 열·최대증액/감액 열은 버리고, 구분(수급자/그 외, 소득 80% 이하/초과)이 둘이면
      기본 구분 하나만 쓴다(그 외 → 그외(소득 70%이하) · 이하/초과 → 이하).
    """
    lines = str(text or "").splitlines()
    deposits: list[int] = []
    rents: list[int] = []
    max_conversion = _has_max_conversion_unit_header(lines)
    for index, line in enumerate(lines):
        if not _is_unit_header_line(line):
            continue
        layout = _unit_table_layout(lines, index)
        if layout and layout["has_conversion"]:
            columns = int(layout["columns"])
            blocks = list(layout["blocks"])
            primary = _primary_unit_block(layout["group_labels"], len(blocks))
            chosen = [blocks[primary]] if primary is not None else blocks
            for row, amounts in _unit_table_rows(lines, index):
                pairs: list[tuple[int, int | None]] = []
                # 2027-01-02 lh:…1240: `|` 로 칸이 나뉜 표는 머리글과 같은 자리(열 번호)로 읽는다 —
                #   계약금·잔금 같은 글자 칸이 금액 열 사이에 끼어도 자리가 밀리지 않는다.
                aligned = _unit_row_values(row, columns)
                if aligned is not None and any(
                    aligned[int(item["basic"]["deposit"])] is None or aligned[int(item["basic"]["rent"])] is None
                    for item in chosen
                ):
                    aligned = None   # 칸이 밀린 줄(빈 칸이 빠져 추출됨) — 숫자 토큰으로 돌아간다
                if aligned is not None:
                    for item in chosen:
                        pair = item["basic"]
                        deposit, rent = aligned[int(pair["deposit"])], aligned[int(pair["rent"])]
                        if _UNIT_DEPOSIT_MIN <= deposit <= DEPOSIT_MAX and 10_000 <= rent <= 3_000_000:
                            pairs.append((deposit, rent))
                elif len(amounts) < columns:
                    # `증액불가` 처럼 칸이 글자로 빠진 줄 — 숫자만 남은 순서를 (보증금, 월세) 짝으로 읽는다.
                    #   앞 기본 조건보다 보증금이 커지고 월세가 낮아지는 짝은 최대증액·감액 조건이라 뺀다.
                    position = 0
                    last_basic: tuple[int, int] | None = None
                    while position < len(amounts) - 1:
                        value, rent = amounts[position], amounts[position + 1]
                        if _UNIT_DEPOSIT_MIN <= value <= DEPOSIT_MAX and 10_000 <= rent <= 3_000_000:
                            if not (last_basic and value > last_basic[0] and rent < last_basic[1]):
                                pairs.append((value, rent))
                                last_basic = (value, rent)
                            position += 2
                            continue
                        position += 1
                else:
                    block = amounts[-columns:]
                    for item in chosen:
                        pair = item["basic"]
                        deposit, rent = block[int(pair["deposit"])], block[int(pair["rent"])]
                        if _UNIT_DEPOSIT_MIN <= deposit <= DEPOSIT_MAX and 10_000 <= rent <= 3_000_000:
                            pairs.append((deposit, rent))
                if not pairs:
                    # 금액이 있는데 유효한 쌍이 없는 줄은 다른 표라 표를 닫는다
                    if deposits and amounts:
                        break
                    continue
                for deposit, rent in pairs:
                    deposits.append(deposit)
                    if rent is not None:
                        rents.append(rent)
            continue
        # 상호전환 설명 줄은 표가 아니다 — 다만 `최대전환시 …` 열이 있는 표 머리글은 표다(2026-12-31 lh:…1250)
        if "전환" in line and not _is_max_conversion_unit_header(line):
            continue
        # `기본 | 주거급여수급자` 두 임대조건을 나란히 적은 표 머리글(2026-12-20 lh:…1166) —
        #   행마다 [기본 보증금, 기본 월세, 주거급여 보증금, 주거급여 월세] 네 칸이므로 기본(앞 두 칸)만 쓴다.
        dual_income = any("기본" in prev and "주거급여" in prev for prev in lines[max(0, index - 4) : index])
        # 2026-12-26 lh:…1206 — 87호짜리 표가 **80줄 상한**에 걸려 81~87호를 못 읽었다(최저 월세 122,950원이
        #   86호에 있었다 — 라이브는 1~80호 최솟값 137,260원). 상한을 500줄로 늘리고, 표 안의 빈 줄은
        #   같은 표가 이어지는 것으로 본다(추출본마다 빈 줄이 섞인다 — 예전에는 빈 줄에서 break 했다).
        for _row, amounts in _unit_table_rows(lines, index):
            pairs = []
            if max_conversion and not dual_income and len(amounts) >= 8:
                # 8칸 묶음 [기본 보증금, 기본 월세, 최대전환 보증금, 최대전환 월세] × 2.
                #   앞쪽 호수(`1001`) 같은 숫자는 묶음 밖이라 끝 8칸만 본다.
                #   최대전환 월세는 뺀다 — 보증금은 예전처럼 모아 기존 표기와 맞춘다(1225·1226).
                block = amounts[-8:]
                for start in (0, 4):
                    deposit, rent = block[start], block[start + 1]
                    if _UNIT_DEPOSIT_MIN <= deposit <= DEPOSIT_MAX and 10_000 <= rent <= 3_000_000:
                        pairs.append((deposit, rent))
                # 2027-01-01: 최대전환 보증금(2·6번째 칸)은 기본 임대보증금이 아니라 담지 않는다(lh:…1245·1246).
            elif dual_income:
                pairs = [
                    (amounts[start], amounts[start + 1])
                    for start in range(0, len(amounts) - 3, 4)
                    if 1_000_000 <= amounts[start] <= DEPOSIT_MAX and 10_000 <= amounts[start + 1] <= 3_000_000
                ]
            else:
                # 한 줄에 두 호실이 나란히 적힌 표도 있다 — `202 33.89 3,000,000 381,000 203 35.00 3,000,000 543,000`
                # 보증금 후보를 잡으면 바로 다음 숫자를 월세로 **짝지어 소비**한다 — 예전처럼 후보마다
                # 뒤쪽 어디서든 월세를 다시 찾으면, 이미 월세로 쓴 1,004,100 을 다음 후보의 보증금으로
                # 다시 세어 천원 보증금 241,310 을 월세로 붙잡았다(2026-12-25 sh:315491).
                position = 0
                last_basic: tuple[int, int] | None = None
                while position < len(amounts) - 1:
                    value = amounts[position]
                    rent = amounts[position + 1]
                    if 1_000_000 <= value <= DEPOSIT_MAX and 10_000 <= rent <= 3_000_000:
                        # 최대전환 열이 있는 표에서 `증액불가` 로 칸이 빠진 줄 — 앞 기본 조건보다
                        # 보증금은 커지고 월세는 낮아지는 짝은 최대전환 조건이다 (2026-12-31 lh:…1250).
                        # 2027-01-01: 그 보증금도 기본 임대보증금이 아니므로 아예 담지 않는다(lh:…1245·1246).
                        if max_conversion and last_basic and value > last_basic[0] and rent < last_basic[1]:
                            position += 2
                            continue
                        pairs.append((value, rent))
                        last_basic = (value, rent)
                        position += 2
                        continue
                    position += 1
            if not pairs:
                # 금액이 없는 단지 묶음 줄(`경기 시흥시 | … | 1형`)은 같은 표가 이어진다는 표시 — 계속 읽는다
                # (2026-12-20 lh:…1166). 금액이 있는데 유효한 쌍이 없는 줄은 다른 표라 표를 닫는다.
                if deposits and amounts:
                    break
                continue
            for deposit, rent in pairs:
                deposits.append(deposit)
                if rent is not None:
                    rents.append(rent)
    return money_range(deposits), money_range(rents)
