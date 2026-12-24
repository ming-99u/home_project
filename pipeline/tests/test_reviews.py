"""블로그 후기 → 공공임대 신청자 1인칭 팁 각색·검증 (네트워크 없이)."""

from __future__ import annotations

import datetime as dt
import unittest
from unittest import mock

from home_data import reviews
from home_data.reviews import TOPICS, collect_topic, topic_of

BLOG = """
안녕하세요! 오늘은 행복주택 청약하고 당첨된 후기를 남겨볼게요 :)
이웃추가와 공감은 큰 힘이 됩니다. 블로그 이웃분들 감사합니다.

작년 3월에 SH 행복주택 공고를 보고 청약을 넣었습니다.
처음에는 서류가 뭔지 몰라서 관리사무소에 계속 전화했어요.
청약홈에서 신청하고 나서 소득 증빙 서류를 준비했는데, 건강보험 자격득실확인서와 소득금액증명원이 필요했습니다.
경쟁률이 12대 1이었는데 1순위로 당첨이 됐습니다.
보증금 6,800만원에 월세 17만원 조건으로 계약했고, 입주까지 두 달 걸렸어요.
서류는 계좌 거래내역까지 챙기라고 해서 은행에 다녀왔습니다.

다음 글에서 국민임대 후기도 올릴게요. 방문해 주셔서 감사합니다!
"""

DOCS_BLOG = """
오늘은 LH 국민임대 서류 심사 후기를 정리해 보겠습니다.

올해 국민임대 청약을 넣으면서 서류에서 한 번 떨어졌습니다.
소득 심사에서 건강보험 납부 내역이 기준보다 높게 잡혔습니다.
무주택 세대주 요건은 통과했는데 자산 항목에서 자동차 가액이 걸렸습니다.
다시 신청할 때는 계좌 거래내역과 자동차 등록증을 미리 준비했습니다.

블로그 이웃분들께 도움이 되면 좋겠습니다. 공감 부탁드려요!
"""


class RewriteTest(unittest.TestCase):
    def setUp(self):
        self.topic = topic_of("haengbok")

    def test_rewrite_has_no_blog_traces(self):
        tip = reviews.rewrite_tip(BLOG, self.topic, seed="https://m.blog.naver.com/a/1")
        self.assertEqual(tip["confidence"], "rule")
        self.assertIn(tip["voice"], reviews._VOICES)
        for word in ("블로그", "이웃", "공감", "포스팅", "요약", "출처", "http", "안녕하세요"):
            self.assertNotIn(word, tip["body"], f"{word} 가 남으면 안 된다")
        self.assertGreaterEqual(len(tip["body"]), 60)
        self.assertLessEqual(len(tip["body"]), reviews.MAX_BODY)
        self.assertLessEqual(len(tip["headline"]), reviews.MAX_HEADLINE)
        self.assertEqual(reviews.validate_tip(tip, source_text=BLOG), [])

    def test_rewrite_keeps_experience_facts(self):
        tip = reviews.rewrite_tip(BLOG, self.topic, seed="seed-1")
        # 경험 숫자·값은 옮겨 적되 문장은 새로 쓴다
        self.assertTrue(any(value in tip["body"] for value in ("12대 1", "6,800", "17만원")))
        self.assertNotIn("작년 3월에 SH 행복주택 공고를 보고 청약을 넣었습니다.", tip["body"])

    def test_voice_varies_by_seed(self):
        voices = {reviews.rewrite_tip(BLOG, self.topic, seed=f"seed-{i}")["voice"] for i in range(12)}
        self.assertGreaterEqual(len(voices), 2, "말투가 하나로 고정되면 서로 다른 사람 글로 안 보인다")
        bodies = {reviews.rewrite_tip(BLOG, self.topic, seed=f"s{i}")["body"] for i in range(6)}
        self.assertGreaterEqual(len(bodies), 3, "같은 주제라도 문장이 달라야 한다")

    def test_documents_topic(self):
        tip = reviews.rewrite_tip(DOCS_BLOG, topic_of("documents"), seed="doc-1")
        self.assertEqual(reviews.validate_tip(tip, source_text=DOCS_BLOG), [])
        self.assertTrue(any(value in tip["body"] for value in ("건강보험", "자동차", "계좌")))

    def test_validate_rejects_blog_words_and_copies(self):
        bad = {"headline": "블로그 요약", "body": "블로그에서 보고 정리했어요. " * 4}
        problems = reviews.validate_tip(bad)
        self.assertTrue(any("블로그" in p for p in problems))
        copied = {
            "headline": "행복주택",
            "body": "보증금 6,800만원에 월세 17만원 조건으로 계약했고, 입주까지 두 달 걸렸어요.",
        }
        problems = reviews.validate_tip(copied, source_text=BLOG)
        self.assertTrue(any("그대로" in p for p in problems))

    def test_validate_limits_length(self):
        problems = reviews.validate_tip({"headline": "가" * 51, "body": "저는 " + "신청했어요. " * 130})
        self.assertTrue(any("제목" in p for p in problems))
        self.assertTrue(any("본문" in p for p in problems))

    def test_validate_requires_first_person(self):
        problems = reviews.validate_tip(
            {
                "headline": "행복주택 청약",
                "body": "행복주택은 매년 상반기에 모집하며 1순위는 무주택 세대주에게 배정된다. 서류는 건강보험 자격득실확인서와 소득금액증명원을 낸다.",
            }
        )
        self.assertTrue(any("1인칭" in p for p in problems) or any("공문체" in p for p in problems))


class CollectTest(unittest.TestCase):
    def test_collect_filters_and_reads(self):
        topic = topic_of("haengbok")

        def fake_search(query, display=10):
            return [
                {
                    "title": "행복주택 청약 당첨 후기",
                    "link": "https://blog.naver.com/aaa/1",
                    "description": "",
                    "blogger": "aaa",
                    "postdate": "20260301",
                },
                {
                    "title": "협찬 받은 행복주택 청약 후기",
                    "link": "https://blog.naver.com/bbb/2",
                    "description": "협찬",
                    "blogger": "bbb",
                    "postdate": "20260301",
                },
                {
                    "title": "2020년 행복주택 옛날 글",
                    "link": "https://blog.naver.com/ccc/3",
                    "description": "",
                    "blogger": "ccc",
                    "postdate": "20200101",
                },
                {
                    "title": "무관한 글",
                    "link": "https://blog.naver.com/ddd/4",
                    "description": "",
                    "blogger": "ddd",
                    "postdate": "20260301",
                },
            ]

        def fake_fetch(url, max_chars=3500):
            if "ddd" in url:
                return {
                    "url": url,
                    "text": "오늘 날씨가 좋아서 산책을 했다. 점심은 김치찌개를 먹었다. 저녁에는 책을 읽었다.",
                    "chars": 60,
                }
            return {"url": url, "text": BLOG, "chars": len(BLOG)}

        found = collect_topic(topic, today=dt.date(2026, 12, 2), search=fake_search, fetch=fake_fetch)
        self.assertEqual(found["searched"], 4)
        urls = [c["url"] for c in found["candidates"]]
        self.assertEqual(len(urls), 1, "협찬·2년 넘은 글·무관한 글은 빠진다")
        self.assertIn("aaa", urls[0])
        reasons = " ".join(item["reason"] for item in found["excluded"])
        self.assertIn("협찬", reasons)
        self.assertIn("2년", reasons)
        self.assertIn("무관", reasons)

    def test_pick_program(self):
        topic = topic_of("haengbok")
        programs = [
            {"id": "lh:1", "name": "2026년 행복주택 입주자 모집공고", "attachment_text": "보증금"},
            {"id": "lh:2", "name": "국민임대 예비입주자 모집", "attachment_text": "소득"},
        ]
        self.assertEqual(reviews.pick_program(topic, programs)["id"], "lh:1")
        self.assertIsNone(reviews.pick_program(topic, [{"id": "sh:9", "name": "상가 임대차 안내"}]))
        self.assertEqual(reviews.pick_program(topic_of("national-rental"), programs)["id"], "lh:2")

    def test_topic_gate_uses_program_name(self):
        """주제 유형이 공고 이름에 없으면 붙이지 않는다 (2026-12-08).

        첨부 본문에 "10년"이 한 번 나온 매입임대 공고에 '10년 공공임대' 후기가 붙었다.
        """
        long_term = topic_of("long-term-rental")
        wrong = [
            {"id": "sh:1", "name": "2026년 청년 매입임대주택 입주자 모집", "attachment_text": "10년 거주 후 분양전환"},
        ]
        self.assertIsNone(reviews.pick_program(long_term, wrong))
        right = [
            {"id": "lh:3", "name": "2026년 10년 공공임대주택(국민임대) 입주자 모집", "attachment_text": "분양전환"},
        ]
        self.assertEqual(reviews.pick_program(long_term, right)["id"], "lh:3")

    def test_one_topic_per_program(self):
        """같은 공고는 이미 다른 주제가 가져갔으면 건너뛴다 — 한 카드에 여러 사연이 섞이지 않게."""
        programs = [
            {"id": "lh:1", "name": "2026년 행복주택 입주자 모집공고", "attachment_text": "서류 소득"},
        ]
        self.assertEqual(reviews.pick_program(topic_of("haengbok"), programs)["id"], "lh:1")
        self.assertIsNone(reviews.pick_program(topic_of("haengbok"), programs, used={"lh:1"}))

    def test_build_review_hides_source_from_payload_body(self):
        topic = topic_of("haengbok")
        item = {"title": "행복주택 청약 후기", "link": "https://blog.naver.com/aaa/1", "postdate": "20260301"}
        tip = reviews.rewrite_tip(BLOG, topic, seed="x")
        row = reviews.build_review(
            topic=topic, item=item, text=BLOG, tip=tip, program={"id": "lh:1", "name": "행복주택 모집", "slug": "lh-1"}
        )
        self.assertEqual(row["source_key"], reviews.source_key(item["link"]))
        self.assertEqual(row["program_id"], "lh:1")
        self.assertEqual(row["source_date"], "2026-03-01")
        self.assertTrue(row["headline"] and row["body"])

    def test_topics_cover_brief(self):
        codes = {t.code for t in TOPICS}
        for needed in (
            "haengbok",
            "national-rental",
            "maeip-rental",
            "jeonse-rental",
            "youth-safe",
            "long-term-rental",
            "documents",
        ):
            self.assertIn(needed, codes)


class ReviewQualityTests(unittest.TestCase):
    """고정 문구·중복 제거 (2026-12-05)."""

    def test_no_fixed_closing_phrase(self):
        tip = reviews.rewrite_tip(BLOG, topic_of("haengbok"), seed="https://m.blog.naver.com/a/1")
        for phrase in ("재확인 권장", "공고문을 한 번 더 확인하는 게 안전해요", "공고문 한 번 더 보는 게 안전하다"):
            self.assertNotIn(phrase, tip["body"])

    def test_strip_boilerplate_from_old_rows(self):
        self.assertEqual(
            reviews.strip_boilerplate("계약은 두 달 걸렸어요. 금액·기한은 공고문 재확인 권장."),
            "계약은 두 달 걸렸어요.",
        )
        self.assertEqual(reviews.strip_boilerplate("그냥 문장이에요."), "그냥 문장이에요.")

    def test_dedupe_same_source_and_near_identical(self):
        one = {"source_key": "k1", "headline": "A", "body": "서류 준비하면서 알게 된 점을 적어 둡니다. " * 3}
        same_source = {**one, "headline": "B"}
        near = {"source_key": "k2", "headline": "C", "body": one["body"].replace("적어 둡니다", "적어둠")}
        other = {"source_key": "k3", "headline": "D", "body": "전혀 다른 경험입니다. 보증금 5,000만원에 월세 20만원이었고 계약은 금방 끝났어요."}
        kept, dropped = reviews.dedupe_tips([one, same_source, near, other])
        self.assertEqual([item["headline"] for item in kept], ["A", "D"])
        self.assertEqual(len(dropped), 2)


class NaverSpecTest(unittest.TestCase):
    """NAVER API HUB 스펙(2027-01-25 16:00 KST~): display 최대 20 — 넘으면 오류, sort=date 없음."""

    def _params(self, **kwargs):
        seen: dict = {}

        def fake_get_json(url, params=None, **rest):
            seen.update(params or {})
            return {"items": []}

        with mock.patch.object(reviews.http, "get_json", fake_get_json), mock.patch.object(
            reviews, "_credentials", return_value=("id", "secret")
        ):
            reviews.search_blog("행복주택 청약 후기", **kwargs)
        return seen

    def test_display_capped_at_20_and_sort_sim(self):
        seen = self._params(display=50, sort="date")
        self.assertEqual(seen["display"], 20)
        self.assertEqual(seen["sort"], "sim")
        self.assertNotIn("start", seen)

    def test_default_display_unchanged(self):
        seen = self._params()
        self.assertEqual(seen["display"], 10)
        self.assertEqual(seen["sort"], "sim")


if __name__ == "__main__":
    unittest.main()
