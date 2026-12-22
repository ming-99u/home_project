"""첨부 공고문에서 텍스트를 꺼낸다.

정부 사이트의 공고문·서식 첨부는 형식이 섞여 온다(기업마당 printFlpthNm, 복지로 basfrmList).

  HWPX  = ZIP + OWPML(XML). 표는 행/셀 단위로 `값 | 값` 으로 이어 붙인다.
  HWPML = 옛 한글 XML(`<?xml …><HWPML Version="2.x">`). 복지로 첨부에 지금도 섞여 온다.
          BODY/SECTION/P 안의 TEXT/CHAR 가 본문, TABLE/ROW/CELL 이 표다.
  PDF   = pypdf 가 있으면 정확히 읽는다. 없으면 내장 추출기(압축 스트림 + 텍스트 연산자).
  HWP   = 옛 바이너리(OLE). hwp5 모듈의 olefile 레코드 파서가 본문과 **표 내용까지** 읽는다.
          OLE 구조가 깨졌으면 UTF-16 조각을 긁는 예비 경로로 떨어진다(부분 추출).
  XLSX  = ZIP + SpreadsheetML(XML). 행마다 `값 | 값` 으로 펼친다(openpyxl 없이 zipfile+ElementTree).
          LH 매입임대 `공급주택목록.xlsx` 처럼 보증금·월세가 엑셀에만 있는 표를 읽는다 (2026-12-22).

추출에 실패해도 예외를 던지지 않고 warnings 에 이유를 남긴다 — 수집 전체가 멈추지 않게.
이 모듈은 다른 프로젝트 모듈에 기대지 않는 순수 파서다 — gov_project·biz_project 가 같은 파일을
그대로 쓰고, 나중에 공통 저장소로 떼어 낼 수 있어야 한다. 공개 인터페이스는
`Extraction`·`kind_of`·`extract_text`·`fetch_attachment` 넷이다.
"""

from __future__ import annotations

import io
import re
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from dataclasses import dataclass, field
from xml.etree import ElementTree

from . import hwp5

USER_AGENT = "biz-data/0.2 (+https://mmooaa.com)"
# 원문은 자르지 않는다 — 폭주 방지 상한만 둔다(2026-12-08, 60,000 → 300,000). 걸리면 Extraction.truncated
MAX_TEXT_CHARS = 300_000
DEFAULT_MAX_BYTES = 8_000_000
_PRIVATE_USE = re.compile("[\ue000-\uf8ff\U000f0000-\U000ffffd\U00100000-\U0010fffd]")


@dataclass
class Extraction:
    text: str = ""
    method: str = ""
    warnings: list[str] = field(default_factory=list)
    tables: int = 0
    truncated: bool = False

    @property
    def ok(self) -> bool:
        return bool(self.text.strip())

    def to_meta(self) -> dict[str, str | int | bool]:
        return {"method": self.method, "chars": len(self.text), "ok": self.ok}


class AttachmentError(RuntimeError):
    """내려받기 실패 — 메시지에 URL 쿼리(토큰)를 남기지 않는다."""


def kind_of(filename: str, data: bytes) -> str:
    name = (filename or "").lower()
    if data[:2] == b"PK":
        if name.endswith(".hwpx"):
            return "hwpx"
        if name.endswith(".xlsx") or name.endswith(".docx") or name.endswith(".pptx"):
            return "ooxml"
        return "hwpx"
    if data[:5] == b"%PDF-":
        return "pdf"
    if data[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return "hwp"
    # 복지로는 파일 이름 없이 내려 주기도 해서 확장자가 아니라 내용으로 알아본다 (`<HWPML Version="2.1">`)
    if b"<HWPML" in data[:8192]:
        return "hwpml"
    if name.endswith(".hwpx"):
        return "hwpx"
    if name.endswith(".hwp"):
        return "hwp"
    if name.endswith(".hwpml") or name.endswith(".hml"):
        return "hwpml"
    if name.endswith(".pdf"):
        return "pdf"
    return "unknown"


def extract_text(filename: str, data: bytes, *, max_chars: int = MAX_TEXT_CHARS) -> Extraction:
    kind = kind_of(filename, data)
    if kind == "hwpx":
        result = extract_hwpx(data)
    elif kind == "hwpml":
        result = extract_hwpml(data)
    elif kind == "pdf":
        result = extract_pdf(data)
    elif kind == "hwp":
        result = extract_hwp(data)
    elif kind == "ooxml":
        if (filename or "").lower().endswith(".xlsx") or _ooxml_is_xlsx(data):
            result = extract_xlsx(data)
        else:
            return Extraction(warnings=[f"공고문이 아닌 문서 형식입니다(엑셀·워드·PPT): {filename}"])
    else:
        return Extraction(warnings=[f"지원하지 않는 형식입니다: {filename or '(이름 없음)'}"])
    if len(result.text) > max_chars:
        result.text = result.text[:max_chars].rstrip() + "…"
        result.truncated = True
        result.warnings.append(f"텍스트가 길어 {max_chars:,}자에서 잘랐습니다.")
    return result


# ── 내려받기 ─────────────────────────────────────────────────
@dataclass
class Downloaded:
    name: str
    data: bytes
    content_type: str
    url: str


def fetch_attachment(
    url: str,
    *,
    max_bytes: int = DEFAULT_MAX_BYTES,
    timeout: float = 30,
    referer: str | None = None,
) -> Downloaded:
    """첨부 URL 을 용량·타임아웃 가드 아래 내려받는다.

    * http(s) 만 허용
    * Content-Length 가 한도를 넘으면 받지 않고 실패
    * 스트림을 읽는 도중에도 한도를 넘으면 중단
    * HTML 이 오면(토큰 만료·로그인 페이지) 실패로 본다 — 파일로 착각하지 않게
    """
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("http", "https"):
        raise AttachmentError(f"http(s) 주소가 아닙니다: {parts.scheme or '(없음)'}")
    safe = urllib.parse.urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))
    headers = {"User-Agent": USER_AGENT, "Accept": "application/octet-stream, */*;q=0.8", "Accept-Language": "ko-KR,ko;q=0.9,en;q=0.8"}
    if referer:
        headers["Referer"] = referer
    request = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            declared = response.headers.get("Content-Length")
            if declared and declared.isdigit() and int(declared) > max_bytes:
                raise AttachmentError(f"첨부 용량이 큽니다({int(declared):,} bytes > {max_bytes:,}) — {safe}")
            chunks: list[bytes] = []
            total = 0
            while True:
                chunk = response.read(64 * 1024)
                if not chunk:
                    break
                total += len(chunk)
                if total > max_bytes:
                    raise AttachmentError(f"첨부 용량이 큽니다({max_bytes:,} bytes 초과) — {safe}")
                chunks.append(chunk)
            data = b"".join(chunks)
            content_type = (response.headers.get_content_type() or "").lower()
            name = _filename_from(response.headers.get("Content-Disposition"), url)
    except AttachmentError:
        raise
    except urllib.error.HTTPError as error:
        raise AttachmentError(f"첨부 요청이 실패했습니다(HTTP {error.code}) — {safe}") from error
    except (urllib.error.URLError, TimeoutError, OSError) as error:
        raise AttachmentError(f"첨부 요청이 실패했습니다({type(error).__name__}) — {safe}") from error

    if not data:
        raise AttachmentError(f"빈 응답입니다 — {safe}")
    head = data[:2048].lstrip().lower()
    if head.startswith(b"<!doctype html") or head.startswith(b"<html"):
        raise AttachmentError(f"파일 대신 HTML 이 왔습니다(토큰 만료 가능) — {safe}")
    return Downloaded(name=name, data=data, content_type=content_type, url=url)


def _filename_from(disposition: str | None, url: str) -> str:
    if disposition:
        match = re.search(r"filename\*\s*=\s*UTF-8''([^;]+)", disposition, re.IGNORECASE)
        if match:
            return urllib.parse.unquote(match.group(1)).strip('"')
        match = re.search(r'filename\s*=\s*"?([^";]+)"?', disposition, re.IGNORECASE)
        if match:
            raw = match.group(1).strip().strip('"')
            # 일부 서버는 파일 이름을 퍼센트 인코딩해 보낸다 (%EC%95%88%EC%96%91…)
            if "%" in raw:
                decoded = urllib.parse.unquote(raw)
                if decoded != raw:
                    return decoded
            try:  # 서버가 EUC-KR 로 보내는 경우가 있다
                return raw.encode("latin-1").decode("utf-8")
            except (UnicodeEncodeError, UnicodeDecodeError):
                return raw
    path = urllib.parse.urlsplit(url).path
    return path.rsplit("/", 1)[-1] or "attachment.bin"


# ── HWPX ────────────────────────────────────────────────────
_HWPX_TEXT = re.compile(r"<(?:hp:)?t(?:\s[^>]*)?>(.*?)</(?:hp:)?t>", re.DOTALL)


def _local(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def extract_hwpx(data: bytes) -> Extraction:
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        return Extraction(warnings=["HWPX 압축을 열지 못했습니다."])

    sections = sorted(name for name in archive.namelist() if re.match(r"Contents/section\d+\.xml$", name))
    if not sections:
        return Extraction(warnings=["HWPX 안에 section XML 이 없습니다."])

    blocks: list[str] = []
    tables = 0
    warnings: list[str] = []
    for name in sections:
        raw = archive.read(name)
        try:
            root = ElementTree.fromstring(raw)
        except ElementTree.ParseError:
            # 잘린 XML 이어도 본문 텍스트는 정규식으로 건질 수 있다
            text = _HWPX_TEXT.sub(lambda m: m.group(1), raw.decode("utf-8", errors="replace"))
            blocks.append(_strip_tags(text))
            warnings.append("HWPX XML 이 깨져 글자만 긁었습니다.")
            continue
        count = _render_hwpx(root, blocks)
        tables += count

    text = _join(blocks)
    if not text:
        warnings.append("HWPX 에서 텍스트를 찾지 못했습니다.")
    return Extraction(text=text, method="hwpx", warnings=warnings, tables=tables)


def _paragraph_text(element) -> str:
    """문단의 글자만 — 안에 든 표(셀)의 글자는 표 렌더링에서 따로 다룬다."""
    parts: list[str] = []
    for child in element:
        tag = _local(child.tag)
        if tag == "tbl":
            continue
        if tag == "t":
            parts.append(child.text or "")
        else:
            parts.append(_paragraph_text(child))
    return "".join(parts)


def _render_hwpx(element, blocks: list[str]) -> int:
    """OWPML 트리를 문서 순서대로 훑어 문단과 표(행=셀 | 셀)를 블록으로 만든다."""
    tag = _local(element.tag)
    if tag == "tbl":
        tables = 1
        for row in element:
            if _local(row.tag) != "tr":
                continue
            cells = []
            for cell in row:
                if _local(cell.tag) != "tc":
                    continue
                cell_texts: list[str] = []
                for child in cell:
                    if _local(child.tag) in ("subList", "p", "tbl"):
                        tables += _render_hwpx(child, cell_texts)
                cells.append(" ".join(text for text in cell_texts if text).strip())
            while cells and not cells[-1]:
                cells.pop()
            if any(cells):
                blocks.append(" | ".join(cells))
        return tables
    if tag == "p":
        line = _clean_line(_paragraph_text(element))
        if line:
            blocks.append(line)
        # 문단 안에 들어 있는 표는 문단 글자 뒤에 따로 붙인다
        tables = 0
        for child in element.iter():
            if child is not element and _local(child.tag) == "tbl":
                tables += _render_hwpx(child, blocks)
        return tables
    tables = 0
    for child in element:
        tables += _render_hwpx(child, blocks)
    return tables


# ── XLSX (SpreadsheetML) ────────────────────────────────────
_XLSX_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"


def _ooxml_is_xlsx(data: bytes) -> bool:
    """OOXML ZIP 안에 xl/ 시트가 있는가 — 이름이 .xlsx 가 아니어도 엑셀이면 읽는다."""
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return any(name.startswith("xl/") for name in archive.namelist())
    except zipfile.BadZipFile:
        return False


def extract_xlsx(data: bytes) -> Extraction:
    """엑셀(xlsx) — sharedStrings 와 시트 XML 만 읽어 행마다 `값 | 값` 줄로 펼친다.

    2026-12-22 lh:…1231(경남 4차 신혼·신생아 매입임대Ⅰ): 보증금·월세는 첨부
    `공급주택목록(정정).xlsx` 에만 있었는데 ooxml 로 분류돼 통째로 버려졌다.
    외부 라이브러리(openpyxl) 없이 zipfile+ElementTree 로 읽는다 — HWPX 파서와 같은 방식.
    """
    try:
        archive = zipfile.ZipFile(io.BytesIO(data))
    except zipfile.BadZipFile:
        return Extraction(warnings=["XLSX 압축을 열지 못했습니다."])
    names = archive.namelist()
    shared: list[str] = []
    if "xl/sharedStrings.xml" in names:
        try:
            root = ElementTree.fromstring(archive.read("xl/sharedStrings.xml"))
            for item in root.findall(f"{_XLSX_NS}si"):
                shared.append("".join(node.text or "" for node in item.iter(f"{_XLSX_NS}t")))
        except ElementTree.ParseError:
            pass
    sheets = sorted(name for name in names if re.match(r"xl/worksheets/sheet\d+\.xml$", name))
    if not sheets:
        return Extraction(warnings=["XLSX 안에 시트 XML 이 없습니다."])

    blocks: list[str] = []
    failures = 0
    for name in sheets:
        try:
            root = ElementTree.fromstring(archive.read(name))
        except ElementTree.ParseError:
            failures += 1
            continue
        for row in root.findall(f".//{_XLSX_NS}sheetData/{_XLSX_NS}row"):
            cells: list[str] = []
            for cell in row.findall(f"{_XLSX_NS}c"):
                kind = cell.get("t")
                value_node = cell.find(f"{_XLSX_NS}v")
                if kind == "inlineStr":
                    value = "".join(node.text or "" for node in cell.iter(f"{_XLSX_NS}t"))
                elif value_node is not None and value_node.text is not None:
                    value = value_node.text
                    if kind == "s":
                        try:
                            value = shared[int(value)]
                        except (ValueError, IndexError):
                            continue
                    elif kind == "b":
                        value = "TRUE" if value == "1" else "FALSE"
                else:
                    continue
                value = _clean_line(re.sub(r"\s+", " ", str(value)))
                if value:
                    cells.append(value)
            if cells:
                blocks.append(" | ".join(cells))
    text = _join(blocks)
    warnings: list[str] = []
    if failures:
        warnings.append(f"XLSX 시트 {failures}개를 읽지 못했습니다.")
    if not text:
        warnings.append("XLSX 에서 텍스트를 찾지 못했습니다.")
    return Extraction(text=text, method="xlsx", warnings=warnings, tables=len(blocks))


# ── HWPML (옛 한글 XML) ──────────────────────────────
# 복지로 첨부에는 HWP5·HWPX·PDF 에 섞여 HWPML(`<?xml …?><!DOCTYPE HWPML […]><HWPML Version="2.1">`)이 온다.
# 구조: <BODY><SECTION><P><TEXT><CHAR>글자</CHAR></TEXT>…</P>… , 표는 <TABLE><ROW><CELL>.
# DTD 안에 엔티티 선언(&nbsp; 등)이 붙어 있어 ElementTree 가 실패할 수 있으므로,
# 실패하면 CHAR 요소를 정규식으로 훑는 예비 경로로 내려간다(부분 추출).
_HWPML_CHAR = re.compile(r"<CHAR(?:\s[^>]*)?>(.*?)</CHAR>", re.DOTALL)
_HWPML_ENTITY = re.compile(r"&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);")
_HWPML_NAMED = {"nbsp": " ", "amp": "&", "lt": "<", "gt": ">", "quot": '"', "apos": "'"}


def _unescape_hwpml(text: str) -> str:
    def repl(match: re.Match[str]) -> str:
        name = match.group(1)
        try:
            if name.startswith(("#x", "#X")):
                return chr(int(name[2:], 16))
            if name.startswith("#"):
                return chr(int(name[1:]))
        except (ValueError, OverflowError):
            return match.group(0)
        return _HWPML_NAMED.get(name, match.group(0))

    return _HWPML_ENTITY.sub(repl, text)


def extract_hwpml(data: bytes) -> Extraction:
    text = data.decode("utf-8", errors="replace").lstrip("\ufeff")
    if "<HWPML" not in text[:8192]:
        return Extraction(warnings=["HWPML 문서가 아닙니다."])

    try:
        root = ElementTree.fromstring(text)
    except ElementTree.ParseError:
        root = None

    if root is not None:
        blocks: list[str] = []
        tables = 0
        sections = [element for element in root.iter() if _local(element.tag) == "SECTION"]
        # SECTION 이 없는 문서(조각 XML)라도 BODY 부터 훑으면 본문을 건진다
        for element in sections or [root]:
            tables += _render_hwpml(element, blocks)
        body = _join(blocks)
        warnings = [] if body else ["HWPML 에서 텍스트를 찾지 못했습니다."]
        return Extraction(text=body, method="hwpml", warnings=warnings, tables=tables)

    # 깨진 XML — 본문 글자(CHAR)만 순서대로 긁는다. 표 구분은 잃는다
    chars = [_unescape_hwpml(_strip_tags(raw)) for raw in _HWPML_CHAR.findall(text)]
    lines = [_clean_line(chunk) for chunk in chars]
    body = _join([line for line in lines if line])
    warnings = ["HWPML XML 이 깨져 글자만 긁었습니다(부분 추출)."]
    if not body:
        warnings.append("HWPML 에서 텍스트를 찾지 못했습니다.")
    return Extraction(text=body, method="builtin-hwpml", warnings=warnings)


def _hwpml_char_text(element) -> str:
    """문단 글자만 — 안에 든 표(TABLE)의 글자는 표 렌더링에서 따로 다룬다."""
    parts: list[str] = []

    def walk(node) -> None:
        for child in node:
            tag = _local(child.tag)
            if tag == "TABLE":
                continue
            if tag == "CHAR":
                parts.append(child.text or "")
            walk(child)

    walk(element)
    return "".join(parts)


def _hwpml_cell_paragraphs(cell) -> list[str]:
    """표 셀 안의 문단 글자 — 셀 안에 또 표가 있으면 그 글자는 빼고 문단만 모은다."""
    out: list[str] = []
    for child in cell:
        tag = _local(child.tag)
        if tag == "TABLE":
            continue
        if tag == "P":
            line = _clean_line(_hwpml_char_text(child))
            if line:
                out.append(line)
        else:
            out.extend(_hwpml_cell_paragraphs(child))
    return list(dict.fromkeys(out))


def _render_hwpml(element, blocks: list[str]) -> int:
    """HWPML 트리를 문서 순서대로 훑어 문단과 표(행=셀 | 셀)를 블록으로 만든다."""
    tag = _local(element.tag)
    if tag == "TABLE":
        tables = 1
        for row in element:
            if _local(row.tag) != "ROW":
                continue
            cells: list[str] = []
            for cell in row:
                if _local(cell.tag) != "CELL":
                    continue
                texts = _hwpml_cell_paragraphs(cell)
                if not texts:  # CELL 바로 아래 글자만 있는 문서
                    line = _clean_line(_hwpml_char_text(cell))
                    if line:
                        texts.append(line)
                cells.append(" ".join(dict.fromkeys(texts)))
            while cells and not cells[-1]:
                cells.pop()
            if any(cells):
                blocks.append(" | ".join(cells))
        return tables
    if tag == "P":
        line = _clean_line(_hwpml_char_text(element))
        if line:
            blocks.append(line)
        tables = 0
        for child in element.iter():
            if child is not element and _local(child.tag) == "TABLE":
                tables += _render_hwpml(child, blocks)
        return tables
    tables = 0
    for child in element:
        tables += _render_hwpml(child, blocks)
    return tables


# ── PDF ─────────────────────────────────────────────────────
def extract_pdf(data: bytes) -> Extraction:
    try:
        from pypdf import PdfReader  # type: ignore
    except ImportError:
        return _extract_pdf_builtin(data)

    try:
        reader = PdfReader(io.BytesIO(data))
        pages = [(page.extract_text() or "").strip() for page in reader.pages]
    except Exception as error:  # 손상된 PDF — 내장 추출기로 한 번 더
        fallback = _extract_pdf_builtin(data)
        fallback.warnings.append(f"pypdf 로 읽지 못했습니다({type(error).__name__}).")
        return fallback

    text = _join(pages)
    warnings = []
    if len(text.strip()) < 20:
        warnings.append("PDF 텍스트가 거의 없습니다 — 스캔 이미지 PDF일 수 있습니다.")
    return Extraction(text=text, method="pypdf", warnings=warnings)


def _extract_pdf_builtin(data: bytes) -> Extraction:
    """pypdf 없이 — FlateDecode 스트림을 풀어 Tj/TJ 문자열만 모은다(한글 폰트는 깨질 수 있음)."""
    import zlib

    texts: list[str] = []
    for match in re.finditer(rb"stream\r?\n(.*?)endstream", data, re.DOTALL):
        chunk = match.group(1).strip(b"\r\n")
        try:
            chunk = zlib.decompress(chunk)
        except zlib.error:
            pass
        for raw in re.findall(rb"\((?:\\\\.|[^()\\\\])*\)", chunk):
            value = raw[1:-1]
            value = re.sub(rb"\\\\([()\\\\])", rb"\1", value)
            try:
                texts.append(value.decode("utf-8"))
            except UnicodeDecodeError:
                texts.append(value.decode("latin-1", errors="replace"))
    text = " ".join(part.strip() for part in texts if part.strip())
    return Extraction(
        text=text.strip(),
        method="builtin-pdf",
        warnings=["pypdf 가 없어 내장 추출기를 썼습니다 — 한글 글자가 깨질 수 있습니다."],
    )


# ── HWP (옛 바이너리) ────────────────────────────────────────
_HANGUL = re.compile(r"[가-힣]")


def extract_hwp(data: bytes) -> Extraction:
    result = hwp5.extract(data)
    if result.ok:
        warnings = list(result.warnings)
        if result.tables:
            warnings.append(f"표 {result.tables}개를 행 단위로 펼쳐 읽었습니다.")
        return Extraction(text=result.text, method="hwp5", warnings=warnings, tables=result.tables)

    fallback = _extract_hwp_fragments(data)
    fallback.warnings = list(result.warnings) + fallback.warnings
    return fallback


def _extract_hwp_fragments(data: bytes) -> Extraction:
    """OLE 구조가 깨져 레코드를 못 읽을 때 — UTF-16LE 한글 조각을 긁어 모은다(부분 추출)."""
    text = data.decode("utf-16-le", errors="ignore")
    runs = re.findall(r"[가-힣A-Za-z0-9()\[\]{}.,%~·\-\s]{6,}", text)
    cleaned = [re.sub(r"\s{2,}", " ", run).strip() for run in runs]
    cleaned = [run for run in cleaned if len(_HANGUL.findall(run)) >= 2]
    joined = "\n".join(dict.fromkeys(cleaned))
    warnings = ["HWP 본문을 레코드 단위로 읽지 못해 글자 조각만 긁었습니다(부분 추출)."]
    if not joined.strip():
        warnings.append("HWP 에서 텍스트를 찾지 못했습니다.")
    return Extraction(text=joined.strip(), method="builtin-hwp", warnings=warnings)


# ── 공통 정리 ────────────────────────────────────────────────
def _clean_line(text: str) -> str:
    text = _PRIVATE_USE.sub("", text)
    text = text.replace("\u00a0", " ").replace("\u3000", " ")
    text = re.sub(r"[ \t]+", " ", text)
    return text.strip()


def _join(blocks: list[str]) -> str:
    text = "\n".join(_clean_line(block) for block in blocks if block and block.strip())
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def _strip_tags(text: str) -> str:
    return re.sub(r"<[^>]+>", "", text)
