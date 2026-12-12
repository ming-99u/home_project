"""2026-12-12 이용자 점검에서 나온 네 가지 — 상투 안내문·사회주택 분류·요약 금액·HWP/PDF 보완."""

from __future__ import annotations

import pathlib
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import ai_refine, attachments, normalize, pipeline, refine  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402
from home_data.sources import base  # noqa: E402
from home_data.sources.base import Attachment  # noqa: E402

LH_LEAD = (
    "□ LH에서는 마이홈센터(☏1600-1004, 내선번호 2번→3번)를 통해 모집공고의 내용과 관련하여 "
    "자세한 안내가 이루어질 수 있도록 상담을 실시하고 있습니다."
)


class BoilerplateLeadTest(unittest.TestCase):
    """LH 매입임대 카드·본문이 '□ LH에서는 마이홈센터…'로 시작하지 않는다 (lh:…1156·1157·1160)."""

    def test_lead_sentence_is_dropped_and_rest_kept(self):
        summary = f"{LH_LEAD} 서울 매입·전세임대 공고이에요. 임대조건은 보증금 300만원이에요."
        cleaned = normalize.strip_boilerplate_lead(summary)
        self.assertEqual(cleaned, "서울 매입·전세임대 공고이에요. 임대조건은 보증금 300만원이에요.")
        self.assertNotIn("마이홈센터", cleaned)

    def test_sentence_detector_sees_합니다_form(self):
        # 예전 패턴은 "상담을 실시하고 있(으나|으며)"만 봐서 "…있습니다"를 놓쳤다
        self.assertTrue(normalize.is_boilerplate_summary(LH_LEAD))

    def test_only_boilerplate_leaves_empty(self):
        self.assertEqual(normalize.strip_boilerplate_lead(LH_LEAD), "")

    def test_plain_summary_is_untouched(self):
        text = "서울 강서구 화곡동 사회주택 1호의 입주자를 모집합니다. 보증금 5,500만원입니다."
        self.assertEqual(normalize.strip_boilerplate_lead(text), text)

    def test_row_summary_and_body_lose_the_lead(self):
        program = NormalizedProgram(
            source="lh",
            source_id="2015122300021156",
            name="20261211_서울 청년 매입임대 예비입주자 모집공고",
            summary=f"{LH_LEAD} 서울 매입·전세임대 공고이에요.",
        )
        program.extra = {"body_text": f"{LH_LEAD} 서울 매입·전세임대 공고이에요."}
        row = pipeline.program_to_row(program)
        self.assertNotIn("마이홈센터", row["summary"])
        self.assertNotIn("마이홈센터", row["content_html"])
        self.assertIn("서울 매입·전세임대 공고이에요", row["content_html"])


class SocialHousingTest(unittest.TestCase):
    """유니버설하우징 화곡(sh-314746) — 제목의 사회주택이 본문의 국민임대에 밀리지 않는다."""

    TITLE = "(유니버설하우징협동조합) 토지임대부 사회주택 유니버설하우징협동조합 화곡 입주자 모집공고"
    BODY = "SH 서울주택도시공사 국민임대 공급 안내 국민임대 신청 자격 국민임대 임대조건 국민임대"

    def test_category(self):
        self.assertEqual(normalize.classify(self.TITLE, self.BODY), "장기전세·안심주택")

    def test_money_falls_back_to_the_summary(self):
        """요약문에만 있는 보증금·월세가 임대조건 칸으로 넘어온다."""
        program = NormalizedProgram(
            source="sh",
            source_id="314746",
            name=self.TITLE,
            summary=(
                "서울 강서구 화곡동 사회주택 1호(전용 21㎡ 원룸)의 입주자를 모집합니다. "
                "보증금 5,500만원에 월 62만원으로 시세의 80% 수준이고, 최장 10년 거주할 수 있습니다."
            ),
            attachment_text="입주자 모집공고문 (별첨 참조)",
        )
        refined = refine.refine_program(program)
        rent = refined["guide"]["rent"]
        self.assertEqual(rent["deposit"], "5,500만원")
        self.assertEqual(rent["monthly"], "62만원 (월)")

    def test_summary_money_ignores_non_amounts(self):
        deposit, rent = normalize.summary_money("신청은 12월 14일부터 21일까지 접수합니다.")
        self.assertEqual((deposit, rent), ((None, None), (None, None)))

    def test_ai_summary_fills_structured_columns(self):
        """AI 가 쓴 요약의 금액이 비어 있는 deposit_min·rent_min·amount 로 넘어간다."""
        row = {
            "id": "sh:314746",
            "status": "published",
            "content_hash": "h1",
            "attachment_hash": "a1",
            "attachment_text": "가" * 800,
            "deposit_min": None,
            "deposit_max": None,
            "rent_min": None,
            "rent_max": None,
            "amount": "",
            "guide": {"quick": {"who": "무주택자", "when": "12월 21일까지", "where": "구글폼"}, "rent": {}},
        }
        db = _FakeDb([row])
        payload = {
            "items": [
                {
                    "id": "sh:314746",
                    "content_hash": "h1",
                    "receipts": ["r"],
                    "summary": "서울 강서구 화곡동 사회주택의 입주자를 모집합니다. 보증금 5,500만원에 월 62만원입니다.",
                    "guide": {"quick": {"who": "무주택자", "when": "12월 21일까지", "where": "구글폼"}},
                }
            ]
        }
        with mock.patch.object(ai_refine, "receipt_problems", return_value=[]):
            result = ai_refine.apply(db, payload)
        self.assertEqual(result["counts"]["applied"], 1)
        saved = db.rows["sh:314746"]
        self.assertEqual((saved["deposit_min"], saved["deposit_max"]), (55_000_000, 55_000_000))
        self.assertEqual((saved["rent_min"], saved["rent_max"]), (620_000, 620_000))
        self.assertEqual(saved["amount"], "보증금 5,500만원 · 월 62만원")

    def test_ai_summary_keeps_existing_money(self):
        row = {
            "id": "sh:1",
            "status": "published",
            "content_hash": "h1",
            "attachment_hash": "a1",
            "attachment_text": "가" * 800,
            "deposit_min": 10_000_000,
            "deposit_max": 20_000_000,
            "rent_min": 100_000,
            "rent_max": 200_000,
            "amount": "보증금 1,000만원~2,000만원 · 월 10만원~20만원",
            "guide": {"quick": {"who": "청년", "when": "상시", "where": "온라인"}, "rent": {}},
        }
        db = _FakeDb([row])
        payload = {
            "items": [
                {
                    "id": "sh:1",
                    "content_hash": "h1",
                    "receipts": ["r"],
                    "summary": "보증금 5,500만원에 월 62만원입니다.",
                    "guide": {"quick": {"who": "청년", "when": "상시", "where": "온라인"}},
                }
            ]
        }
        with mock.patch.object(ai_refine, "receipt_problems", return_value=[]):
            ai_refine.apply(db, payload)
        saved = db.rows["sh:1"]
        self.assertEqual((saved["deposit_min"], saved["deposit_max"]), (10_000_000, 20_000_000))
        self.assertEqual(saved["rent_min"], 100_000)


class ReconcileMoneyTest(unittest.TestCase):
    """매일 도는 규칙 경로도 요약의 금액으로 빈 임대조건 칸을 채운다 (sh:314746)."""

    def test_unchanged_row_gets_money_from_its_summary(self):
        state = {
            "id": "sh:314746",
            "content_hash": "h1",
            "summary": "서울 강서구 화곡동 사회주택의 입주자를 모집합니다. 보증금 5,500만원에 월 62만원입니다.",
            "deposit_min": None,
            "deposit_max": None,
            "rent_min": None,
            "rent_max": None,
            "amount": "",
        }
        db = _FakeDb([dict(state, status="published")])
        counts = {"patched": 0}
        pipeline._reconcile_money(db, {"id": "sh:314746"}, state, counts)
        saved = db.rows["sh:314746"]
        self.assertEqual((saved["deposit_min"], saved["deposit_max"]), (55_000_000, 55_000_000))
        self.assertEqual((saved["rent_min"], saved["rent_max"]), (620_000, 620_000))
        self.assertEqual(saved["amount"], "보증금 5,500만원 · 월 62만원")
        self.assertEqual(counts["patched"], 1)

    def test_money_is_not_overwritten_and_not_invented(self):
        filled = {
            "id": "sh:1",
            "content_hash": "h1",
            "summary": "보증금 5,500만원에 월 62만원입니다.",
            "deposit_min": 10_000_000,
            "deposit_max": 10_000_000,
            "rent_min": 100_000,
            "rent_max": 100_000,
            "amount": "보증금 1,000만원 · 월 10만원",
        }
        db = _FakeDb([dict(filled, status="published")])
        counts = {"patched": 0}
        pipeline._reconcile_money(db, {"id": "sh:1"}, filled, counts)
        self.assertEqual(db.rows["sh:1"]["deposit_min"], 10_000_000)
        self.assertEqual(counts["patched"], 0)

        empty = {**filled, "id": "sh:2", "summary": "보증금 없이 월세만 있는 공고입니다.", "deposit_min": None, "rent_min": None, "amount": ""}
        db2 = _FakeDb([dict(empty, status="published")])
        pipeline._reconcile_money(db2, {"id": "sh:2"}, empty, {"patched": 0})
        self.assertIsNone(db2.rows["sh:2"]["deposit_min"], "요약에 금액이 없으면 아무것도 만들지 않는다")


class HwpPdfPreferenceTest(unittest.TestCase):
    """gh-864 — 같은 이름의 hwp·pdf 가 있으면 글꼴이 깨진 hwp 대신 pdf 를 읽는다."""

    def _read(self, files: dict[str, str]):
        fetched: list[str] = []
        marker = {".pdf": b"%PDF-1.4", ".hwp": b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"}

        def fetch(url, *, timeout=30, **_):
            name = url.rsplit("/", 1)[-1]
            fetched.append(name)
            head = marker.get(pathlib.Path(name).suffix.lower(), b"PK")
            return attachments.Downloaded(name=name, data=head + b"\n" + name.encode(), content_type="", url=url)

        def body(data):
            return files[data.split(b"\n", 1)[1].decode()]

        def hwpx(data):
            return attachments.Extraction(text=body(data), method="hwpx")

        def hwp(data):
            return attachments.Extraction(text=body(data), method="hwp")

        def pdf(data):
            return attachments.Extraction(text=body(data), method="pdf")

        items = [Attachment(name=name, url=f"https://x/{name}") for name in files]
        with mock.patch.object(attachments, "fetch_attachment", side_effect=fetch), mock.patch.object(
            attachments, "extract_hwpx", side_effect=hwpx
        ), mock.patch.object(attachments, "extract_hwp", side_effect=hwp), mock.patch.object(
            attachments, "extract_pdf", side_effect=pdf
        ):
            text, meta, _ = base.read_attachments(items)
        return text, meta, fetched

    def test_broken_hwp_is_replaced_by_the_pdf(self):
        broken = "□ 배포용 문서입니다 " + "\ue000" * 120  # 글꼴이 없어 사용자 정의 문자만 남은 hwp
        good = "입주자 모집공고 " + "보증금 3,000만원, 월 임대료 15만원. " * 40
        text, meta, _ = self._read({"모집공고.hwp": broken, "모집공고.pdf": good})
        self.assertIn("입주자 모집공고", text)
        self.assertNotIn("\ue000", text)
        self.assertEqual(meta[0]["method"], "pdf")
        self.assertEqual(meta[0]["replaced_by"], "모집공고.pdf")
        self.assertTrue(any("부실" in warning for warning in meta[0]["warnings"]))

    def test_good_hwp_is_kept(self):
        good = "입주자 모집공고 " + "보증금 3,000만원, 월 임대료 15만원. " * 40
        text, meta, fetched = self._read({"모집공고.hwp": good, "모집공고.pdf": "짧음"})
        # 전문에 싣는 문서는 먼저 읽힌 hwp 하나 — pdf 는 규칙 초안용으로만 읽고 갈아타지 않는다
        self.assertEqual([m["name"] for m in meta], ["모집공고.hwp"])
        self.assertNotIn("replaced_by", meta[0])
        self.assertIn("입주자 모집공고", text)


class _FakeDb:
    def __init__(self, rows: list[dict]):
        self.rows = {row["id"]: row for row in rows}
        self.applied: list[dict] = []

    def programs_by_ids(self, ids):
        return [dict(self.rows[i]) for i in ids if i in self.rows]

    def apply_refined(self, payload):
        row = self.rows.get(payload["id"])
        if row is None:
            return "missing"
        if payload.get("content_hash") != row.get("content_hash"):
            return "stale"
        for key in ("guide", "pitfalls", "checklist_docs"):
            if key in payload:
                row[key] = payload[key]
        self.applied.append(payload)
        return "applied"

    def patch_program(self, program_id, fields, *, content_hash):
        row = self.rows.get(program_id)
        if row is None or row.get("content_hash") != content_hash:
            return False
        row.update(fields)
        return True

    def amendment_candidates(self):
        return []


if __name__ == "__main__":
    unittest.main()
