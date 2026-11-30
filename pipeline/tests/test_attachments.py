"""첨부 텍스트 추출 — HWPX(zip+xml)·HWPML·PDF·HWP 각 경로 (biz_project·gov_project 와 같은 파서)."""

from __future__ import annotations

import io
import pathlib
import sys
import unittest
import zipfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import attachments

FIXTURES = pathlib.Path(__file__).parent / "fixtures"

HWPX_SECTION = """<?xml version="1.0" encoding="UTF-8"?>
<hp:sec xmlns:hp="http://www.hancom.co.kr/hwpml/2011/paragraph">
  <hp:p><hp:run><hp:t>2026년 교직원 맞춤형복지제도 운영계획</hp:t></hp:run></hp:p>
  <hp:p><hp:run><hp:t>기본복지점수는 1,000점입니다.</hp:t></hp:run></hp:p>
</hp:sec>
"""


def make_hwpx(section: str = HWPX_SECTION) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as zf:
        zf.writestr("mimetype", "application/hwp+zip")
        zf.writestr("Contents/section0.xml", section)
        zf.writestr("Contents/content.hpf", "<package/>")
    return buffer.getvalue()


class KindTest(unittest.TestCase):
    def test_kind_of(self):
        self.assertEqual(attachments.kind_of("a.hwpx", make_hwpx()), "hwpx")
        self.assertEqual(attachments.kind_of("a.pdf", b"%PDF-1.7\n"), "pdf")
        self.assertEqual(attachments.kind_of("a.hwp", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1rest"), "hwp")
        self.assertEqual(attachments.kind_of("a.hwpml", b'<?xml version="1.0"?><HWPML Version="2.1">'), "hwpml")
        self.assertEqual(attachments.kind_of("a.jpg", b"\xff\xd8\xff"), "unknown")


class ExtractTest(unittest.TestCase):
    def test_hwpx(self):
        result = attachments.extract_text("지침.hwpx", make_hwpx())
        self.assertTrue(result.ok, result.warnings)
        self.assertIn("맞춤형복지제도", result.text)
        self.assertIn("1,000점", result.text)

    def test_hwpml_fixture_tables(self):
        data = (FIXTURES / "hwpml_ordinance.hwpml").read_bytes()
        result = attachments.extract_text("조례.hwpml", data)
        self.assertTrue(result.ok, result.warnings)
        self.assertIn("조례", result.text)

    def test_hwp5_fixture(self):
        data = (FIXTURES / "hwp5_form.hwp").read_bytes()
        self.assertEqual(attachments.kind_of("서식.hwp", data), "hwp")
        result = attachments.extract_text("서식.hwp", data)
        # 옛 HWP 는 글자가 일부만 나올 수 있다 — 죽지 않고 Extraction 을 돌려주는 것이 계약
        self.assertIsInstance(result.text, str)

    def test_unknown_format_is_warning_not_exception(self):
        result = attachments.extract_text("사진.jpg", b"\xff\xd8\xff")
        self.assertFalse(result.ok)
        self.assertTrue(result.warnings)


if __name__ == "__main__":
    unittest.main()
