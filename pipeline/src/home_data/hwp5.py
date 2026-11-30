"""HWP 5.x(옛 바이너리, OLE 복합문서) 본문·표 텍스트 추출 — olefile 기반 레코드 파서.

HWP5 는 OLE 복합문서 안에 스트림으로 본문이 들어 있다.

  FileHeader          문서 속성(압축 여부·암호 여부·배포용 여부)
  BodyText/SectionN   본문 레코드 스트림(압축 시 raw deflate)
  ViewText/SectionN   배포용 문서의 본문(암호화)

각 스트림은 레코드의 연속이다. 레코드 헤더 4바이트:

  tagID  = bits 0~9      (0x10 + n)
  level  = bits 10~19    (0 = 문서, 클수록 안쪽 — 표 셀이 더 깊다)
  size   = bits 20~31    (0xFFF 이면 다음 4바이트가 실제 크기)

본문 글자는 HWPTAG_PARA_TEXT(0x10+51) 페이로드에 UTF-16LE 로 담긴다. 이 안의
제어문자(0x00~0x1F)는 길이가 다르다 — 탭·줄나눔·문단끝은 1코드유닛이고,
표·그림·각주·필드 같은 제어문자는 정보 7코드유닛을 더 가진 8코드유닛이다.
이걸 건너뛰지 않으면 표·개체 정보가 글자처럼 섞여 나온다.

표는 HWPTAG_TABLE(0x10+61) 뒤에 셀마다 HWPTAG_LIST_HEADER(0x10+56)가 오고,
그 아래 문단 레코드가 이어진다. LIST_HEADER 페이로드 앞 8바이트 뒤에
col·row·colspan·rowspan(UINT16 4개)이 있어 격자 위치를 알 수 있다.
그래서 셀을 행 단위로 `값 | 값 | 값` 으로 이어 붙인다 — 표 안의 조건·한도가
본문 문단처럼 읽힌다.

pyhwp(hwp5txt)는 본문은 잘 뽑지만 표를 `<표>` 로 비워 두므로, 표 내용까지
필요한 이 파이프라인은 이 파서를 기본으로 쓴다.
"""

from __future__ import annotations

import io
import re
import struct
import zlib
from dataclasses import dataclass, field

TAG_PARA_TEXT = 0x10 + 51
TAG_LIST_HEADER = 0x10 + 56
TAG_TABLE = 0x10 + 61

# 1코드유닛짜리 제어문자 — 나머지 0x00~0x1F 는 8코드유닛(제어문자 + 정보 7개)
CHAR_SIZED = {0x00, 0x0A, 0x0D, 0x18, 0x1E, 0x1F}

# 심볼 폰트 글리프(사용자영역·보충 사용자영역) — 화면에 안 보이는 글자라 지운다
_PRIVATE_USE = re.compile("[\ue000-\uf8ff\U000f0000-\U000ffffd\U00100000-\U0010fffd]")
_SPACES = re.compile(r"[ \u00a0]+")


@dataclass
class Hwp5Text:
    text: str = ""
    sections: int = 0
    compressed: bool = False
    warnings: list[str] = field(default_factory=list)
    paragraphs: int = 0
    tables: int = 0

    @property
    def ok(self) -> bool:
        return bool(self.text.strip())


def extract(data: bytes) -> Hwp5Text:
    """HWP5 바이트 → 본문·표 텍스트. 실패해도 예외 대신 warnings 를 남긴다."""
    try:
        import olefile  # type: ignore
    except ImportError:  # pragma: no cover - 의존성은 pyproject 에 있다
        return Hwp5Text(warnings=["olefile 이 없어 HWP 를 읽지 못했습니다(pip install olefile)."])

    if data[:8] != b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
        return Hwp5Text(warnings=["HWP(OLE) 시그니처가 아닙니다."])

    try:
        ole = olefile.OleFileIO(io.BytesIO(data))
    except Exception as error:  # noqa: BLE001 - 손상 파일
        return Hwp5Text(warnings=[f"OLE 구조를 열지 못했습니다({type(error).__name__})."])

    try:
        names = {"/".join(entry) for entry in ole.listdir()}
        if "FileHeader" not in names:
            return Hwp5Text(warnings=["HWP FileHeader 스트림이 없습니다(HWP 3.x 이거나 손상)."])

        header = ole.openstream("FileHeader").read()
        flags = struct.unpack_from("<I", header, 36)[0] if len(header) >= 40 else 0
        compressed = bool(flags & 0x01)
        encrypted = bool(flags & 0x02)
        distributed = bool(flags & 0x04)

        result = Hwp5Text(compressed=compressed)
        if encrypted:
            result.warnings.append("암호가 걸린 HWP 입니다 — 열 수 없습니다.")
            return result
        if distributed:
            result.warnings.append("배포용(보안) HWP 입니다 — ViewText 본문은 암호화되어 일부만 읽힙니다.")

        section_names = sorted(
            (name for name in names if re.fullmatch(r"BodyText/Section\d+", name)),
            key=lambda name: int(name.rsplit("Section", 1)[1]),
        )
        if not section_names and distributed:
            section_names = sorted(
                (name for name in names if re.fullmatch(r"ViewText/Section\d+", name)),
                key=lambda name: int(name.rsplit("Section", 1)[1]),
            )
        if not section_names:
            result.warnings.append("본문 스트림(BodyText/SectionN)이 없습니다.")
            return result

        blocks: list[str] = []
        for name in section_names:
            raw = ole.openstream(name).read()
            if compressed:
                raw = _inflate(raw, result)
            parsed = parse_section(raw)
            blocks.extend(parsed.blocks)
            result.paragraphs += parsed.paragraphs
            result.tables += parsed.tables
            result.warnings.extend(parsed.warnings)
        result.sections = len(section_names)
        result.text = _join(blocks)
        if not result.text:
            result.warnings.append("HWP 본문에서 글자를 찾지 못했습니다.")
        return result
    finally:
        try:
            ole.close()
        except Exception:  # noqa: BLE001
            pass


def _inflate(raw: bytes, result: Hwp5Text) -> bytes:
    """압축된 스트림 풀기 — raw deflate 우선, zlib 헤더 형식도 받는다."""
    for wbits in (-15, 15, 47):
        try:
            return zlib.decompress(raw, wbits)
        except zlib.error:
            continue
    try:  # 잘린 스트림이라도 앞부분은 살린다
        return zlib.decompressobj(-15).decompress(raw)
    except zlib.error:
        result.warnings.append("압축 스트림을 풀지 못했습니다.")
        return b""


@dataclass
class _Section:
    blocks: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    paragraphs: int = 0
    tables: int = 0


class _Table:
    __slots__ = ("cell", "cells", "cols", "level", "rows")

    def __init__(self, level: int, rows: int, cols: int):
        self.level = level
        self.rows = rows
        self.cols = cols
        self.cells: dict[tuple[int, int], str] = {}
        self.cell: tuple[int, int] | None = None

    def render(self) -> str:
        lines: list[str] = []
        for row in range(self.rows):
            values = []
            for col in range(self.cols):
                value = _SPACES.sub(" ", self.cells.get((row, col), "")).strip()
                values.append(value)
            while values and not values[-1]:
                values.pop()
            if any(values):
                lines.append(" | ".join(values))
        return "\n".join(lines)


def parse_section(raw: bytes) -> _Section:
    """레코드 스트림 하나를 문단·표 블록으로 바꾼다(테스트에서 직접 부른다)."""
    section = _Section()
    stack: list[_Table] = []
    current: list[str] = []

    def flush_paragraph() -> None:
        nonlocal current
        text = _clean_paragraph("".join(current))
        current = []
        if not text:
            return
        target = stack[-1] if stack else None
        if target and target.cell is not None:
            previous = target.cells.get(target.cell, "")
            target.cells[target.cell] = (previous + "\n" + text) if previous else text
        else:
            section.blocks.append(text)
        section.paragraphs += 1

    def close_tables(level: int) -> None:
        while stack and level < stack[-1].level:
            # 표를 닫기 전에 마지막 셀 문단을 안쪽 셀로 넣는다
            flush_paragraph()
            table = stack.pop()
            target = stack[-1] if stack else None
            rendered = table.render()
            if rendered:
                if target and target.cell is not None:
                    previous = target.cells.get(target.cell, "")
                    target.cells[target.cell] = (previous + "\n" + rendered) if previous else rendered
                else:
                    section.blocks.append(rendered)
            section.tables += 1

    for tag, level, payload in _records(raw, section):
        close_tables(level)
        if tag == TAG_PARA_TEXT:
            # PARA_TEXT 한 레코드가 한 문단이다 — 이어지는 레코드는 새 문단
            if current:
                flush_paragraph()
            current.append(_para_text(payload))
        elif tag == TAG_TABLE:
            flush_paragraph()
            rows, cols = _table_size(payload)
            stack.append(_Table(level, rows, cols))
        elif tag == TAG_LIST_HEADER and stack and level == stack[-1].level:
            # 셀 시작 — 셀 문단 텍스트는 여기로 모인다
            flush_paragraph()
            stack[-1].cell = _cell_address(payload)
    flush_paragraph()
    close_tables(0)
    return section


def _records(raw: bytes, section: _Section):
    index = 0
    size = len(raw)
    while index + 4 <= size:
        header = struct.unpack_from("<I", raw, index)[0]
        index += 4
        tag = header & 0x3FF
        level = (header >> 10) & 0x3FF
        length = (header >> 20) & 0xFFF
        if length == 0xFFF:
            if index + 4 > size:
                break
            length = struct.unpack_from("<I", raw, index)[0]
            index += 4
        if index + length > size:
            section.warnings.append("레코드가 스트림 끝에서 잘렸습니다.")
            length = size - index
        yield tag, level, raw[index : index + length]
        index += length


def _table_size(payload: bytes) -> tuple[int, int]:
    if len(payload) < 8:
        return 0, 0
    rows = struct.unpack_from("<H", payload, 4)[0]
    cols = struct.unpack_from("<H", payload, 6)[0]
    return (rows if 0 < rows <= 500 else 0), (cols if 0 < cols <= 100 else 0)


def _cell_address(payload: bytes) -> tuple[int, int] | None:
    if len(payload) < 12:
        return None
    col = struct.unpack_from("<H", payload, 8)[0]
    row = struct.unpack_from("<H", payload, 10)[0]
    return row, col


def _para_text(payload: bytes) -> str:
    usable = payload[: len(payload) // 2 * 2]
    units = struct.unpack(f"<{len(usable) // 2}H", usable)
    out: list[str] = []
    index = 0
    total = len(units)
    while index < total:
        code = units[index]
        if code == 0x0D or code == 0x0A:
            out.append("\n")
            index += 1
        elif code == 0x09:
            out.append("\t")
            index += 8
        elif code == 0x1E or code == 0x1F:
            out.append(" ")
            index += 1
        elif code < 0x20:
            # 탭·줄나눔·문단끝 외 제어문자: 대부분 8코드유닛(제어문자 + 정보 7개)
            index += 1 if code in CHAR_SIZED else 8
        elif 0xD800 <= code <= 0xDFFF:
            # 서로게이트 쌍(보충면 글자) — 짝이 맞으면 합친다
            if index + 1 < total and 0xDC00 <= units[index + 1] <= 0xDFFF:
                out.append(chr(0x10000 + ((code - 0xD800) << 10) + (units[index + 1] - 0xDC00)))
                index += 2
            else:
                index += 1
        else:
            out.append(chr(code))
            index += 1
    return "".join(out)


def _clean_paragraph(text: str) -> str:
    text = _PRIVATE_USE.sub("", text)
    lines = []
    for line in text.split("\n"):
        line = _SPACES.sub(" ", line).strip()
        if line:
            lines.append(line)
    return "\n".join(lines)


def _join(blocks: list[str]) -> str:
    text = "\n".join(block.strip("\n") for block in blocks if block.strip())
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()
