"""원문 전문 저장 — 조각·확인표(source.py), 첨부 전부 읽기(read_attachments), 규칙 초안은 예전과 같음."""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import attachments, pipeline, refine, source
from home_data.models import MAX_ATTACHMENT_CHARS, RULE_CHARS, NormalizedProgram
from home_data.sources import base
from home_data.sources.base import Attachment, Detail, ListEntry
from home_data.supabase import Supabase


class SplitTest(unittest.TestCase):
    TEXT = "".join(f"{n}. 무주택세대구성원으로서 소득 기준을 충족하는 자\n" + ("\n" if n % 7 == 0 else "") for n in range(3000))

    def test_joined_parts_equal_the_source(self):
        found = source.split(self.TEXT)
        self.assertGreater(len(found), 3)
        self.assertEqual("".join(found), self.TEXT)
        self.assertTrue(all(0 < len(part) <= source.PART_CHARS for part in found))
        # 줄 가운데서 끊지 않는다
        self.assertTrue(all(part.endswith("\n") for part in found))

    def test_one_long_line_is_cut_by_force(self):
        text = "머리말\n" + "가" * (source.PART_CHARS * 2 + 10) + "\n꼬리말\n"
        found = source.split(text)
        self.assertEqual("".join(found), text)
        self.assertEqual([len(part) for part in found], [4, source.PART_CHARS, source.PART_CHARS, 15])

    def test_no_text_no_parts(self):
        self.assertEqual(source.split(""), [])
        self.assertEqual(source.split(" \n\n "), [])
        self.assertEqual(source.parts("lh:1", ""), [])

    def test_receipt_binds_program_number_and_text(self):
        base_value = source.receipt("lh:1", 1, "본문")
        self.assertRegex(base_value, r"^[0-9a-f]{10}$")
        self.assertEqual(base_value, source.receipt("lh:1", 1, "본문"))
        self.assertEqual(len({base_value, source.receipt("lh:2", 1, "본문"), source.receipt("lh:1", 2, "본문"), source.receipt("lh:1", 1, "본문.")}), 4)

    def test_parts_are_numbered_from_one(self):
        found = source.parts("lh:1", self.TEXT)
        self.assertEqual([part["n"] for part in found], list(range(1, len(found) + 1)))
        self.assertEqual(found[1]["receipt"], source.receipt("lh:1", 2, found[1]["text"]))

    def test_info_and_is_full(self):
        meta = [
            {"name": "공고문.hwp", "chars": 90_211, "ok": True, "full": True},
            {"name": "스캔.pdf", "chars": 0, "ok": False, "full": True, "warning": "스캔 이미지 PDF"},
        ]
        self.assertEqual(source.info("가\n" * 10_000, meta), {
            "chars": 20_000,
            "parts": 2,
            "files": [{"name": "공고문.hwp", "chars": 90_211, "ok": True}, {"name": "스캔.pdf", "chars": 0, "ok": False, "warning": "스캔 이미지 PDF"}],
            "truncated": False,
        })
        self.assertTrue(source.info("가", [{**meta[0], "truncated": True}])["truncated"])
        self.assertTrue(source.is_full({"attachment_meta": meta}))
        self.assertTrue(source.is_full({}))  # 읽은 첨부가 없다
        self.assertFalse(source.is_full({"attachment_meta": [meta[0], {"name": "옛.hwp", "ok": True}]}))


def old_rule_text(files: list[tuple[str, str]]) -> str:
    """전문 저장 전의 extract_attachments — 앞 3개 파일, 파일당 60,000자."""
    blocks = []
    for name, text in files[:3]:
        if len(text) > 60_000:
            text = text[:60_000].rstrip() + "…"
        blocks.append(f"[{name}]\n{text}")
    return "\n\n".join(blocks)


class ReadAttachmentsTest(unittest.TestCase):
    """첨부는 전부 읽고 자르지 않는다. 규칙 초안이 읽을 글자는 예전 그대로."""

    def _read(self, files: dict[str, str | None]):
        """files: 이름 → 본문(None 이면 내려받기 실패, '' 이면 글자가 없는 파일). 받은 순서도 돌려준다."""
        fetched: list[str] = []

        def fetch(url, *, timeout=30, **_):
            name = url.rsplit("/", 1)[-1]
            fetched.append(name)
            if files[name] is None:
                raise attachments.AttachmentError("첨부 요청이 실패했습니다(HTTP 404)")
            return attachments.Downloaded(name=name, data=b"PK" + name.encode(), content_type="", url=url)

        def hwpx(data):
            text = files[data[2:].decode()]
            return attachments.Extraction(text=text, method="hwpx", warnings=[] if text else ["텍스트를 찾지 못했습니다."])

        items = [Attachment(name=name, url=f"https://x/{name}") for name in files]
        with mock.patch.object(attachments, "fetch_attachment", side_effect=fetch), mock.patch.object(
            attachments, "extract_hwpx", side_effect=hwpx
        ):
            text, meta, rule = base.read_attachments(items)
        return text, meta, rule, fetched

    def test_reads_every_file_untruncated(self):
        files = {f"붙임{n}.hwpx": f"{n}번 파일 " + "가" * 70_000 for n in range(5)}
        text, meta, _, fetched = self._read({"입주자 모집공고.hwpx": "공고 " + "나" * 100_000, **files})
        self.assertEqual(len(fetched), 6)  # 예전에는 3개만
        self.assertEqual([m["name"] for m in meta][0], "입주자 모집공고.hwpx")  # 공고문 먼저
        self.assertTrue(all(m["full"] and m["ok"] and "truncated" not in m for m in meta))
        self.assertEqual(sum(m["chars"] for m in meta), 100_003 + 5 * 70_006)
        self.assertIn("나" * 100_000, text)
        self.assertNotIn("…", text)
        self.assertEqual(source.info(text, meta)["truncated"], False)

    def test_same_document_in_two_formats_is_stored_once(self):
        text, meta, rule, fetched = self._read({"모집공고.hwpx": "한글 본문", "모집공고.pdf": "PDF 본문", "모집 안내.hwpx": "안내"})
        self.assertEqual([m["name"] for m in meta], ["모집공고.hwpx", "모집 안내.hwpx"])
        self.assertEqual(text, "[모집공고.hwpx]\n한글 본문\n\n[모집 안내.hwpx]\n안내")
        # 규칙 초안은 예전에 읽던 파일(앞 3개)을 그대로 읽는다 — 주택형 표는 형식마다 다르게 뽑힌다
        self.assertEqual(rule, "[모집공고.hwpx]\n한글 본문\n\n[모집공고.pdf]\nPDF 본문\n\n[모집 안내.hwpx]\n안내")
        self.assertEqual(fetched, ["모집공고.hwpx", "모집공고.pdf", "모집 안내.hwpx"])

    def test_failed_first_copy_falls_back_to_the_other_format(self):
        text, meta, _, _ = self._read({"모집공고.hwpx": None, "모집공고.pdf": "PDF 본문"})
        self.assertEqual(text, "[모집공고.pdf]\nPDF 본문")
        self.assertEqual([(m["name"], m["ok"], m["full"]) for m in meta], [("모집공고.hwpx", False, True), ("모집공고.pdf", True, True)])
        self.assertIn("HTTP 404", meta[0]["warning"])

    def test_unreadable_file_is_recorded_as_full_with_warning(self):
        _, meta, _, _ = self._read({"스캔 공고.hwpx": ""})
        self.assertEqual((meta[0]["ok"], meta[0]["full"], meta[0]["warning"]), (False, True, "텍스트를 찾지 못했습니다."))

    def test_file_and_total_caps_leave_truncated_mark(self):
        text, meta, _, fetched = self._read({
            "공고1.hwpx": "가" * (attachments.MAX_TEXT_CHARS + 5),
            "공고2.hwpx": "나" * attachments.MAX_TEXT_CHARS,
            "공고3.hwpx": "다" * 1_000,
            "공고4.hwpx": "라" * 1_000,
        })
        self.assertEqual(meta[0]["truncated"], True)  # 파일당 상한
        self.assertEqual(meta[1]["truncated"], True)  # 합계 상한 — 남은 자리만큼만
        self.assertEqual(sum(m["chars"] for m in meta), MAX_ATTACHMENT_CHARS)
        self.assertEqual([m["name"] for m in meta], ["공고1.hwpx", "공고2.hwpx"])
        self.assertEqual(fetched, ["공고1.hwpx", "공고2.hwpx", "공고3.hwpx"])  # 3번은 규칙 초안 몫으로만, 4번은 받지 않는다
        self.assertTrue(source.info(text, meta)["truncated"])

    def test_file_count_cap(self):
        _, meta, _, fetched = self._read({f"공고{n}.hwpx": "가" for n in range(base.MAX_FILES + 3)})
        self.assertEqual((len(meta), len(fetched)), (base.MAX_FILES, base.MAX_FILES))

    def test_rule_text_is_what_rules_read_before(self):
        files = {
            "입주자 모집공고.hwpx": "공고 " + "가" * 70_000,
            "모집 안내.hwpx": "안내 " + "나" * 10,
            "깨진 공고.hwpx": None,
            "서식.hwpx": "서식 " + "다" * 10,
        }
        text, _, rule, _ = self._read(files)
        order = ["입주자 모집공고.hwpx", "모집 안내.hwpx", "깨진 공고.hwpx"]  # 예전 pick_text_attachments(limit=3)
        self.assertEqual(rule, old_rule_text([(name, files[name]) for name in order if files[name]]))
        self.assertIn("서식 다", text)
        self.assertNotIn("서식", rule)


# 실제 공고문처럼 — 앞쪽에 자격, 5만 자 근처에 임대조건 표, 6만 자 뒤에 다른 금액(예전 규칙이 못 보던 자리)
HEAD = (
    "서울가좌 행복주택 입주자 모집\n"
    "전년도 도시근로자 가구원수별 가구당 월평균소득의 70% 이하인 자\n"
    "무주택세대구성원인 자로서 총자산가액 34,500만원 이하이고, 자동차가액이 4,542만원 이하\n"
    "1세대 1주택 신청을 원칙으로 하며, 중복 신청하는 경우 전부 무효처리 합니다.\n"
    "제출서류: 주민등록등본, 가족관계증명서, 소득증빙서류\n"
)
FILLER = "공급 일정과 신청 방법은 청약센터 공지사항에서 다시 확인하시기 바랍니다.\n"
NOTICE = (
    HEAD
    + FILLER * 1200  # ≈ 4.8만 자
    + "주택형 | 세대수 | 임대보증금 | 월임대료\n26.34 | 600 | 39,900,000 | 150,000\n36.51 | 200 | 45,000,000 | 120,000\n"
    + "임대보증금 39,900,000원 / 월임대료 150,000원\n"
    + FILLER * 500  # 6만 자를 넘긴다
    + "임대보증금 99,000,000원 / 월임대료 990,000원\n"
)
FILES = [("입주자 모집공고.hwpx", NOTICE), ("모집 안내.hwpx", "신청자격: 무주택 청년\n"), ("서식1.hwpx", "서식\n"), ("서식2.hwpx", "붙임 서식\n")]


def _program(**kwargs) -> NormalizedProgram:
    values = dict(
        source="gh", source_id="844", name="서울가좌 행복주택 입주자 모집 공고", url="https://apply.gh.or.kr/844",
        category="행복주택", region="서울", provider="GH", agency="GH", apply_start="2026-12-07", apply_end="2026-12-09",
        deadline="2026-12-09", posted_at="2026-11-25",
    )
    values.update(kwargs)
    return NormalizedProgram(**values)


class RuleDraftUnchangedTest(unittest.TestCase):
    """긴 원문에서 규칙 초안(해설·금액)이 전문 저장 전과 같다 — 초안의 숫자 칸은 그대로 공개된다."""

    class FakeSource:
        code, agency, label = "gh", "GH", "가짜 GH"

        def list(self):
            return [ListEntry(source_id="844", title="서울가좌 행복주택 입주자 모집 공고")]

        def detail(self, entry):
            return Detail(title=entry.title, attachments=[Attachment(name=name, url=f"https://x/{name}") for name, _ in FILES])

        def to_program(self, entry, detail):
            return _program(attachments=[{"name": a.name, "url": a.url} for a in detail.attachments])

    def _collect(self) -> dict:
        texts = dict(FILES)
        with mock.patch.object(pipeline, "adapter", lambda code, timeout=40: self.FakeSource()), mock.patch.object(
            attachments, "fetch_attachment",
            side_effect=lambda url, *, timeout=30, **_: attachments.Downloaded(
                name=url.rsplit("/", 1)[-1], data=b"PK" + url.rsplit("/", 1)[-1].encode(), content_type="", url=url
            ),
        ), mock.patch.object(
            attachments, "extract_hwpx", side_effect=lambda data: attachments.Extraction(text=texts[data[2:].decode()], method="hwpx")
        ):
            return pipeline.collect(sources=["gh"], today=dt.date(2026, 12, 7))[0]

    def test_collect_stores_full_source_but_rule_draft_is_the_same(self):
        self.assertGreater(len(NOTICE), 60_000)
        row = self._collect()
        full = "\n\n".join(f"[{name}]\n{text}" for name, text in FILES)
        # 초안은 앞 3개 파일·파일당 6만 자(rule_text)로 만든다 — 다만 금액 칸은 잘리지 않은 전문에서 읽는다(2027-01-02)
        links = [{"name": name, "url": f"https://x/{name}"} for name, _ in FILES]
        before = _program(attachment_text=old_rule_text(FILES), attachments=links)
        pipeline._refresh_money(before, text=full)
        # 2026-12-21: GH 도 첨부 공고문의 자격 칸에서 대상 계층을 다시 잡는다 (gh:930 고령자 오태깅)
        pipeline._refresh_target(before)
        expected = refine.refine_program(before)
        self.assertEqual({k: v for k, v in row["guide"].items() if k != "attachment_hash"}, expected["guide"])
        self.assertEqual(row["pitfalls"], expected["pitfalls"])
        for key in ("deposit_min", "deposit_max", "rent_min", "rent_max", "amount", "summary", "target"):
            self.assertEqual(row[key], getattr(before, key), key)
        self.assertEqual(row["guide"]["units"][0]["deposit"], "39,900,000원")  # 4만 자 뒤의 표도 예전처럼 읽는다
        self.assertNotIn("99,000,000", str(row["guide"]))  # 해설 초안은 6만 자 뒤를 보지 않는다
        # 금액 칸은 전문에서 읽는다 — 6만 자 뒤의 임대보증금 99,000,000원·월 990,000원까지 (lh:…1246 회귀)
        self.assertEqual((row["deposit_min"], row["deposit_max"], row["rent_min"], row["rent_max"]), (39_900_000, 99_000_000, 150_000, 990_000))
        self.assertEqual(row["amount"], "보증금 3,990만원~9,900만원 · 월 15만원~99만원")
        # 저장은 전문 — 뒤쪽 금액·4번째 파일까지, 해시도 전문 기준
        self.assertEqual(row["attachment_text"], full)
        self.assertEqual(row["attachment_hash"], _program(attachment_text=full).attachment_hash())
        self.assertEqual(row["guide"]["attachment_hash"], row["attachment_hash"])
        self.assertTrue(source.is_full(row))
        self.assertEqual(len(row["attachment_meta"]), 4)

    def test_refine_rows_reads_what_was_stored_before(self):
        # `refine` 명령은 저장된 원문으로 초안을 다시 만든다 — 예전에는 4만 자에서 잘려 저장돼 있었다
        full = "\n\n".join(f"[{name}]\n{text}" for name, text in FILES)
        row = pipeline.program_to_row(_program(attachment_text=full))
        self.assertEqual(row["attachment_text"], full)
        stored_before = full[:RULE_CHARS].rstrip() + "…"
        expected = refine.refine_program(_program(attachment_text=stored_before))
        refined, _ = pipeline.refine_rows([row])
        self.assertEqual({k: v for k, v in refined[0]["guide"].items() if k != "attachment_hash"}, expected["guide"])
        self.assertEqual(refined[0]["attachment_text"], full)


class ReadInSmallRequestsTest(unittest.TestCase):
    def test_full_rows_are_read_five_at_a_time(self):
        calls: list[str] = []

        class Fake(Supabase):
            def __init__(self) -> None:
                super().__init__("https://example.supabase.co", "service-key")

            def _request(self, method, path, payload=None, *, prefer=None):  # type: ignore[override]
                calls.append(path)
                return []

        Fake().programs_by_ids([f"lh:{n}" for n in range(12)])
        self.assertEqual([path.count("lh%3A") for path in calls], [5, 5, 2])
        self.assertIn("attachment_meta", Supabase.STATE_SELECT)


if __name__ == "__main__":
    unittest.main()
