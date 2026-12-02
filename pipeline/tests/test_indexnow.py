"""IndexNow — 반영된 글 주소를 검색엔진에 알리는지 (주소·본문·실패 처리)."""

from __future__ import annotations

import io
import json
import pathlib
import sys
import unittest
import urllib.error
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import indexnow


def row(**kwargs):
    base = {
        "slug": "lh-2015122300021145",
        "status": "published",
        "guide": {"forms": [{"name": "공고문.pdf", "url": "https://apply.lh.or.kr/lhFile.do?fileid=1"}]},
    }
    base.update(kwargs)
    return base


class ProgramUrlsTest(unittest.TestCase):
    def test_post_and_download_urls(self):
        urls = indexnow.program_urls([row()], base="https://home.mmooaa.com")
        self.assertEqual(
            urls,
            [
                "https://home.mmooaa.com/post/lh-2015122300021145",
                "https://home.mmooaa.com/post/lh-2015122300021145/download?i=0",
            ],
        )

    def test_skips_expired_and_duplicates(self):
        urls = indexnow.program_urls(
            [row(), row(), row(status="expired"), row(slug="", status="published")],
            base="https://home.mmooaa.com",
        )
        self.assertEqual(len(urls), 2, urls)

    def test_no_download_without_forms(self):
        urls = indexnow.program_urls([row(guide={})], base="https://home.mmooaa.com")
        self.assertEqual(urls, ["https://home.mmooaa.com/post/lh-2015122300021145"])

    def test_slug_is_url_encoded(self):
        urls = indexnow.program_urls([row(slug="lh-공고 1", guide={})], base="https://home.mmooaa.com")
        self.assertEqual(urls, ["https://home.mmooaa.com/post/lh-%EA%B3%B5%EA%B3%A0%201"])


class PayloadTest(unittest.TestCase):
    def test_host_key_and_location(self):
        body = indexnow.payload(
            ["https://home.mmooaa.com/post/lh-1"], base="https://home.mmooaa.com", key_value="abcd1234"
        )
        self.assertEqual(body["host"], "home.mmooaa.com")
        self.assertEqual(body["key"], "abcd1234")
        self.assertEqual(body["keyLocation"], "https://home.mmooaa.com/abcd1234.txt")
        self.assertEqual(body["urlList"], ["https://home.mmooaa.com/post/lh-1"])

    def test_default_key_matches_public_file(self):
        """키 파일(web/public/<key>.txt)의 내용과 기본 키가 같아야 소유 확인이 된다."""
        workspace = pathlib.Path(__file__).resolve().parents[2]
        key_file = workspace / "web" / "public" / f"{indexnow.DEFAULT_KEY}.txt"
        self.assertTrue(key_file.exists(), key_file)
        self.assertEqual(key_file.read_text(encoding="utf-8").strip(), indexnow.DEFAULT_KEY)


class SubmitTest(unittest.TestCase):
    def test_success_posts_json(self):
        seen = {}

        class Response:
            status = 200

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def fake_urlopen(request, timeout=None):
            seen["url"] = request.full_url
            seen["body"] = json.loads(request.data.decode("utf-8"))
            return Response()

        with mock.patch("home_data.indexnow.urllib.request.urlopen", fake_urlopen):
            result = indexnow.submit(["https://home.mmooaa.com/post/lh-1"], key_value="abcd1234")
        self.assertEqual(result["submitted"], 1)
        self.assertEqual(result["status"], 200)
        self.assertIsNone(result["error"])
        self.assertEqual(seen["url"], indexnow.ENDPOINT)
        self.assertEqual(seen["body"]["urlList"], ["https://home.mmooaa.com/post/lh-1"])

    def test_empty_list_does_not_call(self):
        with mock.patch("home_data.indexnow.urllib.request.urlopen") as urlopen:
            result = indexnow.submit([])
        urlopen.assert_not_called()
        self.assertEqual(result["submitted"], 0)
        self.assertIn("주소", result["error"])

    def test_http_error_is_reported_not_raised(self):
        error = urllib.error.HTTPError(
            indexnow.ENDPOINT, 403, "Forbidden", {}, io.BytesIO(b"invalid key")
        )
        with mock.patch("home_data.indexnow.urllib.request.urlopen", side_effect=error):
            result = indexnow.submit(["https://home.mmooaa.com/post/lh-1"])
        self.assertEqual(result["submitted"], 0)
        self.assertEqual(result["status"], 403)
        self.assertIn("403", result["error"])


if __name__ == "__main__":
    unittest.main()
