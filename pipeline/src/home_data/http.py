"""HTTP 호출 — 표준 라이브러리만 쓴다(설치 없이 테스트가 돌게).

* 타임아웃 기본 30초, 5xx·타임아웃은 2회까지 재시도(지수 백오프)
* 교육청 게시판은 Referer·Accept-Language 를 보는 곳이 있어 headers 로 넘길 수 있다
* 인증키가 들어간 URL 은 예외 메시지에서 가린다 — 로그에 키가 남지 않게
"""

from __future__ import annotations

import http.cookiejar
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

USER_AGENT = "home-data/0.1 (+https://home.mmooaa.com)"
REDACT_KEYS = ("crtfcKey", "serviceKey", "auth", "key")

DEFAULT_HEADERS = {
    "User-Agent": USER_AGENT,
    "Accept": "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8",
    "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8",
}


class ApiError(RuntimeError):
    pass


def _redact(url: str) -> str:
    parts = urllib.parse.urlsplit(url)
    query = urllib.parse.parse_qsl(parts.query, keep_blank_values=True)
    safe = [(k, "***" if k in REDACT_KEYS else v) for k, v in query]
    return urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, urllib.parse.urlencode(safe), ""))


def build_url(url: str, params: dict[str, Any] | None = None) -> str:
    if not params:
        return url
    query = urllib.parse.urlencode({k: v for k, v in params.items() if v is not None}, doseq=True)
    return f"{url}{'&' if '?' in url else '?'}{query}"


def get_text(
    url: str,
    params: dict[str, Any] | None = None,
    *,
    timeout: float = 30,
    retries: int = 2,
    headers: dict[str, str] | None = None,
) -> str:
    target = build_url(url, params)
    last: Exception | None = None
    for attempt in range(retries + 1):
        request = urllib.request.Request(target, headers={**DEFAULT_HEADERS, **(headers or {})})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                charset = response.headers.get_content_charset() or "utf-8"
                return response.read().decode(charset, errors="replace")
        except urllib.error.HTTPError as error:
            last = error
            if error.code < 500:
                raise ApiError(f"HTTP {error.code} — {_redact(target)}") from error
        except (urllib.error.URLError, TimeoutError) as error:
            last = error
        if attempt < retries:
            time.sleep(1.5**attempt)
    raise ApiError(f"요청이 실패했습니다({type(last).__name__}) — {_redact(target)}")


def cookie_opener() -> tuple[urllib.request.OpenerDirector, http.cookiejar.CookieJar]:
    """쿠키를 들고 다니는 opener — 게시판이 첫 응답에 심은 세션 쿠키로 다시 부를 때 쓴다."""
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)), jar


def get_text_checked(
    url: str,
    params: dict[str, Any] | None = None,
    *,
    timeout: float = 30,
    retries: int = 1,
    headers: dict[str, str] | None = None,
    opener: urllib.request.OpenerDirector | None = None,
) -> tuple[int, str, str]:
    """GET 한 번 → (상태 코드, 리다이렉트를 따라간 최종 주소, 본문).

    `get_text` 는 실패하면 예외만 던지고 끝나서, 게시판이 307 로 차단 페이지(`/error/error.html`)로
    보내거나 목록이 0행이 됐을 때 **어디로 보내졌는지**가 로그에 남지 않았다(2026-12-13 SH·GH
    "목록 0건"만 남았다). 상태·최종 주소를 돌려줘 소스가 그 사실을 기록하게 한다.
    opener 를 주면 그 opener 의 쿠키 항아리를 쓴다(첫 응답 쿠키로 다시 부를 때).
    """
    target = build_url(url, params)
    request = urllib.request.Request(target, headers={**DEFAULT_HEADERS, **(headers or {})})
    last: Exception | None = None
    for attempt in range(retries + 1):
        try:
            open_fn = opener.open if opener is not None else urllib.request.urlopen
            with open_fn(request, timeout=timeout) as response:
                charset = response.headers.get_content_charset() or "utf-8"
                return response.status, response.geturl(), response.read().decode(charset, errors="replace")
        except urllib.error.HTTPError as error:
            last = error
            if error.code < 500:
                raise ApiError(f"HTTP {error.code} — {_redact(target)}") from error
        except (urllib.error.URLError, TimeoutError) as error:
            last = error
        if attempt < retries:
            time.sleep(1.5**attempt)
    raise ApiError(f"요청이 실패했습니다({type(last).__name__}) — {_redact(target)}")


def head_status(url: str, *, timeout: float = 20) -> int:
    """살아 있는 소스인지 확인만 한다 — HEAD 가 막힌 곳은 GET 으로 한 글자만 받는다."""
    request = urllib.request.Request(url, headers=DEFAULT_HEADERS, method="HEAD")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.status
    except urllib.error.HTTPError as error:
        return error.code
    except (urllib.error.URLError, TimeoutError) as error:
        raise ApiError(f"연결 실패({type(error).__name__}) — {_redact(url)}") from error


def get_json(url: str, params: dict[str, Any] | None = None, **kwargs: Any) -> Any:
    text = get_text(url, params, **kwargs)
    try:
        return json.loads(text)
    except json.JSONDecodeError as error:
        raise ApiError(f"JSON 이 아닌 응답입니다 — {text[:200]!r}") from error
