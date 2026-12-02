"""IndexNow — 새 글·갱신 글의 주소를 검색엔진(Bing·네이버·Yandex 등)에 알린다.

검색엔진이 사이트맵을 다시 읽을 때까지 기다리지 않고, DB 에 반영된 글의 주소를 바로 보낸다.
사이트 소유 확인은 `{SITE_URL}/{key}.txt` 파일로 한다 — `web/public/{key}.txt` 를 배포하면 된다.
키는 비밀이 아니다(주소에 그대로 노출되는 값).

  python -m home_data apply-refined --in data/refined.json          # 반영 끝에 자동 전송
  python -m home_data apply-refined --in data/refined.json --no-indexnow

환경변수
  INDEXNOW_KEY       키 파일 이름·내용 (기본값은 web/public 의 키와 같다)
  INDEXNOW_SITE_URL  사이트 주소 (기본 https://home.mmooaa.com)
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterable
from typing import Any

ENDPOINT = "https://api.indexnow.org/indexnow"
# web/public/7c9e...txt 의 내용과 같아야 한다. 바꾸면 두 파일을 함께 바꾼다.
DEFAULT_KEY = "7c9e2b4a8d1f63c05a7b9e2d4c8f1a63"
DEFAULT_SITE_URL = "https://home.mmooaa.com"
USER_AGENT = "home-data/0.1 (+https://home.mmooaa.com)"

# IndexNow 가 받는 상태 코드 — 200(처리)·202(접수)
OK_STATUS = (200, 202)


def key() -> str:
    return (os.environ.get("INDEXNOW_KEY") or DEFAULT_KEY).strip()


def site_url() -> str:
    return (os.environ.get("INDEXNOW_SITE_URL") or DEFAULT_SITE_URL).rstrip("/")


def _visible(row: dict[str, Any]) -> bool:
    return str(row.get("status") or "published") == "published" and bool(row.get("slug"))


def program_urls(rows: Iterable[dict[str, Any]], base: str | None = None) -> list[str]:
    """반영된 글 → 알릴 주소. 공고 페이지와 (서식이 있으면) 서식 다운로드 페이지."""
    root = (base or site_url()).rstrip("/")
    urls: list[str] = []
    seen: set[str] = set()

    def add(url: str) -> None:
        if url not in seen:
            seen.add(url)
            urls.append(url)

    for row in rows:
        if not _visible(row):
            continue
        slug = urllib.parse.quote(str(row.get("slug")), safe="")
        add(f"{root}/post/{slug}")
        guide = row.get("guide") or {}
        if isinstance(guide, dict) and guide.get("forms"):
            add(f"{root}/post/{slug}/download?i=0")
    return urls


def payload(urls: Iterable[str], *, base: str | None = None, key_value: str | None = None) -> dict[str, Any]:
    root = (base or site_url()).rstrip("/")
    host = urllib.parse.urlsplit(root).netloc
    return {
        "host": host,
        "key": key_value or key(),
        "keyLocation": f"{root}/{key_value or key()}.txt",
        "urlList": [url for url in urls if url.startswith("http")],
    }


def submit(
    urls: Iterable[str],
    *,
    base: str | None = None,
    key_value: str | None = None,
    timeout: float = 20,
    log: Any = None,
) -> dict[str, Any]:
    """주소 목록을 IndexNow 로 보낸다. 실패해도 예외를 던지지 않고 결과만 돌려준다.

    수집·반영은 이미 끝난 뒤라, 검색엔진 알림 실패로 그 결과를 버리지 않는다.
    """
    body = payload(urls, base=base, key_value=key_value)
    if not body["urlList"]:
        return {"submitted": 0, "status": None, "error": "보낼 주소가 없습니다"}
    request = urllib.request.Request(
        ENDPOINT,
        data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json; charset=utf-8", "User-Agent": USER_AGENT},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            status = response.status
    except urllib.error.HTTPError as error:
        error_text = ""
        try:
            error_text = error.read().decode("utf-8", errors="replace")[:200]
        except Exception:  # noqa: BLE001 — 오류 본문을 못 읽어도 상태만 보고한다
            pass
        result = {"submitted": 0, "status": error.code, "error": f"HTTP {error.code} {error_text}".strip()}
    except (urllib.error.URLError, TimeoutError) as error:
        result = {"submitted": 0, "status": None, "error": f"{type(error).__name__}: {error}"}
    else:
        result = {"submitted": len(body["urlList"]), "status": status, "error": None if status in OK_STATUS else f"HTTP {status}"}
    if log:
        log(result)
    return result
