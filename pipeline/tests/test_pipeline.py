"""파이프라인 — 슬러그·상태·가공 행 갱신·DB payload 모양."""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import pipeline
from home_data.models import NormalizedProgram


def program(**kwargs) -> NormalizedProgram:
    base = dict(
        source="gh",
        source_id="844",
        name="안양냉천 경기행복주택 입주자 모집 공고",
        url="https://apply.gh.or.kr/sb/sr/sr7150/selectPbancDetailView.do?pbancNo=844",
        category="행복주택",
        region="경기",
        district="안양시",
        provider="GH",
        agency="GH",
        complex_name="안양냉천 행복주택",
        amount="보증금 3,900만원 · 월 15만원",
        apply_start="2026-12-07",
        apply_end="2026-12-09",
        deadline="2026-12-09",
        posted_at="2026-11-25",
        deposit_min=39_000_000,
        deposit_max=39_000_000,
        rent_min=150_000,
        rent_max=150_000,
        attachment_text="임대보증금 39,000,000원 / 월임대료 150,000원",
        extra={"supply": {"단지": "안양냉천 행복주택"}},
    )
    base.update(kwargs)
    return NormalizedProgram(**base)


class SlugTest(unittest.TestCase):
    def test_slug(self):
        self.assertEqual(pipeline.slug_for("lh", "2015122300021145"), "lh-2015122300021145")
        self.assertEqual(pipeline.slug_for("GH", "844"), "gh-844")


class StatusTest(unittest.TestCase):
    def test_expired_when_ended(self):
        past = (dt.date.today() - dt.timedelta(days=3)).isoformat()
        row = pipeline.program_to_row(program(apply_end=past, deadline=past))
        self.assertEqual(row["status"], "expired")

    def test_published_when_open(self):
        future = (dt.date.today() + dt.timedelta(days=10)).isoformat()
        row = pipeline.program_to_row(program(apply_end=future, deadline=future))
        self.assertEqual(row["status"], "published")


class ClosedNoticeTest(unittest.TestCase):
    """이미 신청이 끝난 공고는 수집에서 뺀다 — 마감일 당일은 아직 접수 중, 상시는 통과."""

    def setUp(self) -> None:
        self.today = dt.date(2026, 12, 4)

    def test_past_deadline_is_closed(self):
        self.assertTrue(pipeline.is_closed_notice("2026-12-03", today=self.today))

    def test_same_day_is_still_open(self):
        self.assertFalse(pipeline.is_closed_notice("2026-12-04", today=self.today))

    def test_future_is_open(self):
        self.assertFalse(pipeline.is_closed_notice("2026-12-31", today=self.today))

    def test_always_recruit_and_unknown_pass(self):
        for value in (None, "", "  ", "상시모집", "2026년 하반기"):
            self.assertFalse(pipeline.is_closed_notice(value, today=self.today), str(value))


class CollectSkipClosedTest(unittest.TestCase):
    """collect — 마감된 공고는 상세·첨부를 받지 않고, 자리(limit)도 쓰지 않는다."""

    class FakeSource:
        code = "gh"
        agency = "GH"
        label = "가짜 GH"

        def __init__(self, entries, ends):
            self.entries = entries
            self.ends = ends
            self.details = []

        def list(self):
            return list(self.entries)

        def detail(self, entry):
            from home_data.sources.base import Detail

            self.details.append(entry.source_id)
            return Detail(title=entry.title, body_text=f"신청기간 2026.11.01 ~ {self.ends[entry.source_id]}")

        def to_program(self, entry, detail):
            from home_data import normalize

            start, end = normalize.parse_period(detail.body_text)
            return program(
                source_id=entry.source_id,
                name=entry.title,
                apply_start=start,
                apply_end=end,
                deadline=entry.deadline,
            )

    def setUp(self) -> None:
        self.today = dt.date(2026, 12, 4)

    def _day(self, offset: int) -> str:
        return (self.today + dt.timedelta(days=offset)).isoformat()

    def _run(self, entries, ends, **kwargs):
        fake = self.FakeSource(entries, ends)
        original = pipeline.adapter
        pipeline.adapter = lambda code, timeout=40: fake  # type: ignore[assignment]
        try:
            rows = pipeline.collect(sources=["gh"], with_text=False, today=self.today, **kwargs)
        finally:
            pipeline.adapter = original  # type: ignore[assignment]
        return fake, rows

    def _entries(self):
        from home_data.sources.base import ListEntry

        return (
            [
                ListEntry(source_id="1", title="마감된 공고", deadline=self._day(-3)),
                ListEntry(source_id="2", title="진행 중 공고", deadline=self._day(10)),
                ListEntry(source_id="3", title="마감일 모르는 공고"),
            ],
            {"1": self._day(-3), "2": self._day(10), "3": self._day(-1)},
        )

    def test_list_deadline_is_filtered_before_detail(self):
        entries, ends = self._entries()
        fake, rows = self._run(entries, ends)
        self.assertNotIn("1", fake.details)  # 목록 마감일로 먼저 걸러 상세를 안 받는다
        self.assertEqual([row["source_id"] for row in rows], ["2"])

    def test_body_period_catches_what_list_missed(self):
        entries, ends = self._entries()
        fake, rows = self._run(entries, ends)
        self.assertIn("3", fake.details)  # 목록엔 마감일이 없어 상세는 받아 본다
        self.assertNotIn("3", [row["source_id"] for row in rows])  # 본문 기간이 지나 저장하지 않는다

    def test_limit_counts_only_open_notices(self):
        from home_data.sources.base import ListEntry

        entries = [ListEntry(source_id=str(i), title=f"마감 공고 {i}", deadline=self._day(-5)) for i in range(5)]
        entries.append(ListEntry(source_id="9", title="진행 중 공고", deadline=self._day(20)))
        ends = {entry.source_id: self._day(20) for entry in entries}
        _fake, rows = self._run(entries, ends, limit=1)
        self.assertEqual([row["source_id"] for row in rows], ["9"])

    def test_include_closed_keeps_them(self):
        entries, ends = self._entries()
        _fake, rows = self._run(entries, ends, skip_closed=False)
        self.assertEqual(sorted(row["source_id"] for row in rows), ["1", "2", "3"])
        by_id = {row["source_id"]: row for row in rows}
        self.assertEqual(by_id["1"]["status"], "expired")  # 마감된 공고는 'expired' 로 남는다


class TodayTest(unittest.TestCase):
    def test_today_kst_is_date(self):
        self.assertIsInstance(pipeline.today_kst(), dt.date)


class RowTest(unittest.TestCase):
    def test_row_has_rental_fields(self):
        row = pipeline.program_to_row(program(), refined={"guide": {"rent": {}}, "pitfalls": [], "checklist_docs": []})
        self.assertEqual(row["provider_name"], "GH")
        self.assertEqual(row["managing_agency"], "GH")
        self.assertEqual(row["complex_name"], "안양냉천 행복주택")
        self.assertEqual(row["deposit_min"], 39_000_000)
        self.assertEqual(row["rent_max"], 150_000)
        self.assertEqual(row["slug"], "gh-844")

    def test_upsert_payload_keys(self):
        row = pipeline.program_to_row(program())
        payload = pipeline.upsert_payload(row)
        for key in ("id", "slug", "provider_name", "complex_name", "deposit_min", "rent_min", "content_hash"):
            self.assertIn(key, payload)
        self.assertEqual(payload["id"], "gh:844")

    def test_upsert_payload_keeps_db_attachment_meta_when_text_was_not_read(self):
        """--no-text 수집(refine.yml)이 DB 의 원문 전문 상태(attachment_meta)를 빈 목록으로 덮지 않는다."""
        row = {**pipeline.program_to_row(program()), "attachment_text": "", "attachment_meta": []}
        self.assertNotIn("attachment_meta", pipeline.upsert_payload(row))
        read = {**row, "attachment_text": "공고문", "attachment_meta": [{"name": "a.pdf", "chars": 3}]}
        self.assertEqual(pipeline.upsert_payload(read)["attachment_meta"], [{"name": "a.pdf", "chars": 3}])

    def test_roundtrip_row_to_program(self):
        row = pipeline.program_to_row(program())
        back = pipeline.row_to_program(row)
        self.assertEqual(back.agency, "GH")
        self.assertEqual(back.deposit_max, 39_000_000)
        self.assertEqual(back.extra["supply"]["단지"], "안양냉천 행복주택")

    def test_nul_characters_never_reach_the_db(self):
        """해설·서류 목록에 \x00 이 섞여도 행 전체가 저장을 거부받지 않는다 (2026-12-09 errors 2)."""
        refined = {
            "guide": {"quick": {"who": "무주택\x00세대주"}, "rent": {}},
            "pitfalls": [{"title": "당첨자\x00발표", "detail": "\x00확인"}],
            "checklist_docs": ["주민등록등본\x00"],
        }
        row = pipeline.program_to_row(program(), refined=refined)
        dumped = repr(row)
        self.assertNotIn("\\x00", dumped)
        self.assertEqual(row["guide"]["quick"]["who"], "무주택세대주")
        self.assertEqual(row["checklist_docs"], ["주민등록등본"])

    def test_period_falls_back_to_the_notice_file(self):
        """본문에 기간이 없어도 공고문·해설의 '언제'에 있으면 apply_end 를 채운다 — 옥류서원 사례."""
        fresh = program(source="sh", source_id="314244", apply_start=None, apply_end=None, deadline=None)
        row = pipeline.program_to_row(
            fresh,
            refined={"guide": {"quick": {"when": "신청서 접수 2026.12.02~12.07(이메일만)"}}},
        )
        self.assertEqual(row["apply_end"], "2026-12-07")
        self.assertEqual(row["status"], "expired", "이미 끝난 접수는 공개 상태로 두지 않는다")


class RefreshPeriodTests(unittest.TestCase):
    """공고문 모집일정 표로 비어 있는 접수 시작일을 채운다 (2026-12-12 lh:…1156).

    LH 목록은 마감일만 주어 접수 시작일이 비었고, 그 바람에 모집 일정 표의 접수 기간에
    다른 칸(서류제출대상자 발표일)이 들어가 마감일과 어긋났다.
    """

    NOTICE = (
        "■ 모집일정\n"
        "입주자 모집 공고 | ⇨ | 신청접수 (PC,모바일) | ⇨ | 서류심사 대상자 발표 | ⇨ | 서류제출 (온라인) | ⇨ | 자격검증 "
        "| ⇨ | 예비입주자 순번 발표 | ⇨ | 계약체결 (순번 | ⇨ | 입주\n"
        "12.3.(목) | 12.14(월) ~ 12.16(수) | 12.18(금) | 12.21(월) ~ 12.23(수) | 12.24(목) ~ 4.13(화) | 4.14(수) "
        "| 별도 안내 | 계약일부터 60일 이내"
    )

    def test_fills_missing_start(self):
        fresh = program(
            source="lh",
            source_id="2015122300021156",
            apply_start=None,
            apply_end="2026-12-16",
            deadline="2026-12-16",
            posted_at="2026-12-04",
            attachment_text=self.NOTICE,
        )
        pipeline._refresh_period(fresh)
        self.assertEqual(fresh.apply_start, "2026-12-14")
        self.assertEqual(fresh.apply_end, "2026-12-16", "이미 읽은 마감일은 그대로 둔다")

    def test_keeps_read_values(self):
        fresh = program(
            source="lh",
            source_id="2015122300021201",
            apply_start="2026-12-15",
            apply_end="2026-12-16",
            attachment_text=self.NOTICE,
        )
        pipeline._refresh_period(fresh)
        self.assertEqual((fresh.apply_start, fresh.apply_end), ("2026-12-15", "2026-12-16"))

    def test_other_sources_untouched(self):
        # 2026-12-15: SH 도 공고문 모집일정을 본다(sh:314674 — 두 자리 연도·모집일정 블록).
        # 계속 손대지 않는 소스(GH)로 확인한다.
        fresh = program(source="gh", apply_start=None, apply_end="2026-12-09", attachment_text=self.NOTICE)
        pipeline._refresh_period(fresh)
        self.assertIsNone(fresh.apply_start)

    def test_sh_notice_block_is_read(self):
        """SH 공고문 — 머리글이 줄마다, 날짜(두 자리 연도)가 한 줄에 풀린 모집일정 (2026-12-15 sh:314674)."""
        notice = (
            "Ⅰ. 모집일정\n모집공고\n⇨\n서류접수\n⇨\n자격심사\n⇨\n주택개방\n⇨\n대상자발표\n⇨\n계약체결\n"
            "26.12.14 26.12.14~26.12.15 26.12.16 ~ 개별안내 개별안내 개별안내\n"
            "* 상기 일정은 사업진행 일정에 따라 변경될 수 있습니다.\n"
        )
        fresh = program(
            source="sh", source_id="314674", apply_start=None, apply_end=None, deadline=None,
            posted_at="2026-12-14", attachment_text=notice,
        )
        pipeline._refresh_period(fresh)
        self.assertEqual((fresh.apply_start, fresh.apply_end), ("2026-12-14", "2026-12-15"))


class RefineRowsTest(unittest.TestCase):
    def test_refine_rows_adds_guide(self):
        rows = [pipeline.program_to_row(program())]
        refined, changed = pipeline.refine_rows(rows)
        self.assertEqual(len(refined), 1)
        self.assertGreaterEqual(changed, 0)
        self.assertIn("guide", refined[0])
        self.assertIsInstance(refined[0]["pitfalls"], list)


class ApplyRowsTest(unittest.TestCase):
    """apply_rows — 하루 신규 상한(건너뜀)과 마감 내림을 호출부까지 전달하는지."""

    class FakeDb:
        def __init__(self, results, closed=0):
            self.results = list(results)
            self.closed = closed
            self.upserts = []
            self.refined = 0
            self.close_calls = 0

        def program_states(self, ids=None):
            return []  # 전부 새 글

        def upsert_program(self, payload, max_new=30):
            self.upserts.append((payload["id"], max_new))
            return self.results.pop(0) if self.results else "updated"

        def apply_refined(self, payload):
            self.refined += 1
            return "applied"

        def close_expired(self):
            self.close_calls += 1
            return self.closed

    def _rows(self, count):
        return [pipeline.upsert_payload(pipeline.program_to_row(program(source_id=str(900 + i)))) for i in range(count)]

    def test_max_new_is_passed_to_every_row(self):
        db = self.FakeDb(["inserted", "updated", "unchanged"])
        pipeline.apply_rows(self._rows(3), db, max_new=7)
        self.assertEqual([m for _, m in db.upserts], [7, 7, 7])

    def test_skipped_row_is_not_refined(self):
        db = self.FakeDb(["inserted", "skipped", "updated"])
        counts = pipeline.apply_rows(self._rows(3), db)
        self.assertEqual(counts["skipped"], 1)
        self.assertEqual(counts["inserted"], 1)
        self.assertEqual(db.refined, 2)  # 건너뛴 새 글은 해설도 반영하지 않는다

    def test_default_cap_is_30(self):
        db = self.FakeDb(["inserted"])
        pipeline.apply_rows(self._rows(1), db)
        self.assertEqual(db.upserts[0][1], 30)

    def test_closed_sweep_runs_after_apply(self):
        db = self.FakeDb(["inserted"], closed=4)
        counts = pipeline.apply_rows(self._rows(1), db)
        self.assertEqual(db.close_calls, 1)
        self.assertEqual(counts["closed"], 4)

    def test_close_can_be_skipped(self):
        db = self.FakeDb(["inserted"], closed=4)
        counts = pipeline.apply_rows(self._rows(1), db, close_expired=False)
        self.assertEqual(db.close_calls, 0)
        self.assertEqual(counts["closed"], 0)

    def test_dry_run_touches_nothing(self):
        db = self.FakeDb([], closed=4)
        counts = pipeline.apply_rows(self._rows(2), db, dry_run=True)
        self.assertEqual(db.upserts, [])
        self.assertEqual(db.close_calls, 0)
        self.assertEqual(counts["uploaded"], 2)


class ReconcileOpenStateTest(unittest.TestCase):
    """upsert 가 'unchanged' 로 빠진 글도 마감일·마감 상태는 저장값에 맞춘다 — 2026-12-09 옥류서원."""

    class StateDb:
        def __init__(self, state, *, patched=True):
            self.state = state
            self.patched = patched
            self.patches = []
            self.refined = 0
            self.close_calls = 0

        def program_states(self, ids=None):
            return [dict(self.state)]

        def upsert_program(self, payload, max_new=30):
            return "unchanged"

        def apply_refined(self, payload):
            self.refined += 1
            return "applied"

        def close_expired(self):
            self.close_calls += 1
            return 0

        def patch_program(self, program_id, fields, *, content_hash):
            self.patches.append((program_id, dict(fields), content_hash))
            return self.patched

    def _state(self, **kwargs):
        base = {
            "id": "sh:314244",
            "slug": "sh-314244",
            "status": "published",
            "views": 0,
            "apply_end": None,
            "deadline": None,
            "content_hash": "hash-before-period",
        }
        base.update(kwargs)
        return base

    def _ended_row(self):
        """본문에는 기간이 없고 공고문·해설에만 있는 글 — 행에는 마감이 채워지고 해시는 그대로다."""
        fresh = program(source="sh", source_id="314244", apply_start=None, apply_end=None, deadline=None)
        return pipeline.program_to_row(
            fresh, refined={"guide": {"quick": {"when": "신청서 접수 2026.12.02~12.07(이메일만)"}}}
        )

    def test_ended_notice_patches_period_and_status(self):
        db = self.StateDb(self._state())
        counts = pipeline.apply_rows([self._ended_row()], db)
        self.assertEqual(counts["patched"], 1)
        self.assertEqual(len(db.patches), 1)
        program_id, fields, content_hash = db.patches[0]
        self.assertEqual(program_id, "sh:314244")
        self.assertEqual(fields, {"apply_end": "2026-12-07", "status": "expired"})
        # 저장된 해시를 조건으로 건다 — 그사이 원문이 바뀌었으면 쓰지 않는다
        self.assertEqual(content_hash, "hash-before-period")

    def test_open_notice_is_not_patched(self):
        db = self.StateDb(self._state(apply_end="2026-12-09", deadline="2026-12-09"))
        counts = pipeline.apply_rows([pipeline.program_to_row(program())], db)
        self.assertEqual(db.patches, [])
        self.assertEqual(counts["patched"], 0)

    def test_patch_skipped_when_source_changed(self):
        """그사이 원문이 바뀌어 조건부 쓰기가 거절되면 아무것도 세지 않는다."""
        db = self.StateDb(self._state(), patched=False)
        counts = pipeline.apply_rows([self._ended_row()], db)
        self.assertEqual(len(db.patches), 1)
        self.assertEqual(counts["patched"], 0)

    def test_stored_value_already_matches(self):
        """이미 마감·종료로 저장된 글은 다시 쓰지 않는다(매일 같은 쓰기 방지)."""
        db = self.StateDb(
            self._state(apply_end="2026-12-07", deadline="2026-12-07", status="expired")
        )
        counts = pipeline.apply_rows([self._ended_row()], db)
        self.assertEqual(db.patches, [])
        self.assertEqual(counts["patched"], 0)


class RetiredListTest(unittest.TestCase):
    """retired.json — 규칙 변경 전에 들어간 글 내리기 목록."""

    def test_reads_ids_from_file(self):
        import json
        import tempfile

        from home_data.cli import _retired_ids

        with tempfile.TemporaryDirectory() as folder:
            path = pathlib.Path(folder) / "retired.json"
            path.write_text(
                json.dumps({"retired": [{"id": "sh:314317"}, "lh:0000061214", {"slug": "no-id"}]}),
                encoding="utf-8",
            )
            self.assertEqual(_retired_ids(path), ["sh:314317", "lh:0000061214"])

    def test_missing_file_is_empty(self):
        from home_data.cli import _retired_ids

        self.assertEqual(_retired_ids(pathlib.Path("없는파일.json")), [])

    def test_retire_patch_shape(self):
        """retire_programs 는 id 목록으로 status='expired' PATCH 를 보내고 내려간 건수를 돌려준다."""
        from home_data.supabase import Supabase

        calls: list[tuple[str, str, dict, str | None]] = []

        class Fake(Supabase):
            def __init__(self) -> None:  # noqa: D401 — URL·키 없이 호출 모양만 본다
                super().__init__("https://example.supabase.co", "service-key")

            def _request(self, method, path, payload=None, *, prefer=None):  # type: ignore[override]
                calls.append((method, path, payload or {}, prefer))
                return [{"id": "sh:314317"}]

        self.assertEqual(Fake().retire_programs(["sh:314317", "lh:0000061214"]), 1)
        method, path, payload, prefer = calls[0]
        self.assertEqual(method, "PATCH")
        self.assertIn("id=in.(sh:314317,lh:0000061214)", path)
        self.assertEqual(payload["status"], "expired")
        self.assertEqual(prefer, "return=representation")

    def test_retire_skips_empty(self):
        from home_data.supabase import Supabase

        self.assertEqual(Supabase("https://example.supabase.co", "k").retire_programs([]), 0)



class AmendmentSupersedeTests(unittest.TestCase):
    """정정공고가 공개 중이면 원 공고를 내린다 (2026-12-05)."""

    ROWS = [
        {
            "id": "lh:2015122300021075",
            "slug": "lh-2015122300021075",
            "name": "대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대 입주자격완화",
            "source": "lh",
            "region": "대전",
            "district": "",
            "complex_name": "대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대",
            "posted_at": "2026-11-16",
        },
        {
            "id": "lh:2015122300021111",
            "slug": "lh-2015122300021111",
            "name": "[정정공고]대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대 입주자격완화",
            "source": "lh",
            "region": "대전",
            "district": "",
            "complex_name": "[정정공고]대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대",
            "posted_at": "2026-11-20",
        },
        {
            "id": "gh:844",
            "slug": "gh-844",
            "name": "안양냉천 경기행복주택 입주자 모집 공고",
            "source": "gh",
            "region": "경기",
            "district": "안양시",
            "complex_name": "안양냉천 행복주택",
            "posted_at": "2026-12-01",
        },
    ]

    def test_original_retired_with_pointer(self):
        from home_data import pipeline

        calls: list[tuple[list[str], str, str]] = []

        class FakeDb:
            def supersede_program(self, ids, by_slug, by_name):
                calls.append((ids, by_slug, by_name))
                return len(ids)

        retired = pipeline.supersede_amendments(self.ROWS, FakeDb())
        self.assertEqual(retired, ["lh:2015122300021075"])
        self.assertEqual(calls[0][0], ["lh:2015122300021075"])
        self.assertEqual(calls[0][1], "lh-2015122300021111")

    def test_other_agency_not_grouped(self):
        """다른 공사의 같은 제목 정정공고가 원 공고를 내리면 안 된다."""
        from home_data import pipeline

        class FakeDb:
            def supersede_program(self, ids, by_slug, by_name):  # pragma: no cover - 불리면 안 된다
                raise AssertionError("공사가 다르면 같은 공고가 아니다")

        rows = [
            {**self.ROWS[0], "id": "lh:1", "source": "lh"},
            {**self.ROWS[1], "id": "sh:1", "source": "sh", "region": "대전"},
        ]
        self.assertEqual(pipeline.supersede_amendments(rows, FakeDb()), [])

    def test_no_amendment_nothing_retired(self):
        from home_data import pipeline

        class FakeDb:
            def supersede_program(self, ids, by_slug, by_name):  # pragma: no cover - 불리면 안 된다
                raise AssertionError("정정공고가 없으면 부르지 않는다")

        self.assertEqual(pipeline.supersede_amendments([self.ROWS[2]], FakeDb()), [])

    def test_empty_complex_borrows_sibling(self):
        """정정 글의 단지 칸이 비어도 원 공고의 단지로 한 묶음이 된다 (2026-12-06 유성타워)."""
        from home_data import pipeline

        rows = [self.ROWS[0], {**self.ROWS[1], "complex_name": ""}]
        groups = pipeline.amendment_groups(rows)
        self.assertEqual(len(groups), 1, "단지 빈칸이 키를 가르면 목록에 두 장이 남는다")

    def test_empty_complex_not_guessed_when_two_sites(self):
        """같은 이름의 단지가 둘이면 어느 쪽인지 모르므로 비워 둔다 — 추측해서 합치지 않는다."""
        from home_data import pipeline

        rows = [
            {**self.ROWS[0], "id": "lh:a", "complex_name": "가 단지 국민임대"},
            {**self.ROWS[0], "id": "lh:b", "complex_name": "나 단지 국민임대"},
            {**self.ROWS[1], "id": "lh:c", "complex_name": ""},
        ]
        groups = pipeline.amendment_groups(rows)
        self.assertEqual(len(groups), 3)

    def test_round_suffix_does_not_split_amendment(self):
        """제목 끝 게시일 병기(`(12.07/12.10 공고)`)가 붙은 원·정정 글이 한 묶음이 된다 (2026-12-11 부천 행복주택)."""
        from home_data import pipeline

        calls: list[list[str]] = []

        class FakeDb:
            def supersede_program(self, ids, by_slug, by_name):
                calls.append(ids)
                return len(ids)

        rows = [
            {
                "id": "lh:2015122300021172",
                "slug": "lh-2015122300021172",
                "name": "20261207_부천시 행복주택 예비입주자 모집공고 (12.07 공고)",
                "source": "lh",
                "region": "경기",
                "district": "부천시",
                "complex_name": "부천시 행복주택",
                "posted_at": "2026-12-07",
            },
            {
                "id": "lh:2015122300021191",
                "slug": "lh-2015122300021191",
                "name": "[정정공고]20261207_부천시 행복주택 예비입주자 모집공고 (12.10 공고)",
                "source": "lh",
                "region": "경기",
                "district": "부천시",
                "complex_name": "부천시 행복주택",
                "posted_at": "2026-12-10",
            },
        ]
        self.assertEqual(pipeline.supersede_amendments(rows, FakeDb()), ["lh:2015122300021172"])
        self.assertEqual(calls, [["lh:2015122300021172"]])

    def test_rent_numbers_fill_empty_money(self):
        """DB 금액 칸이 비어도 해설의 guide.rent 값으로 채운다 (2026-12-06 `lh:…1166`)."""
        from home_data import pipeline
        from home_data.models import NormalizedProgram

        program = NormalizedProgram(source="lh", source_id="1166", name="[경기남부] 집주인 임대주택", url="https://example.com")
        refined = {"guide": {"rent": {"deposit": "238만원 ~ 1,700만원", "monthly": "20만원 ~ 22만원 (월)"}}}
        pipeline._fill_numbers_from_guide(program, refined)
        self.assertEqual((program.deposit_min, program.deposit_max), (2_380_000, 17_000_000))
        self.assertEqual((program.rent_min, program.rent_max), (200_000, 220_000))
        self.assertEqual(program.amount, "보증금 238만원~1,700만원 · 월 20만원~22만원")

    def test_rent_numbers_do_not_overwrite(self):
        from home_data import pipeline
        from home_data.models import NormalizedProgram

        program = NormalizedProgram(
            source="lh", source_id="1", name="공고", url="https://example.com", deposit_min=5_000_000, deposit_max=9_000_000
        )
        pipeline._fill_numbers_from_guide(program, {"guide": {"rent": {"deposit": "238만원 ~ 1,700만원"}}})
        self.assertEqual((program.deposit_min, program.deposit_max), (5_000_000, 9_000_000))

    def test_upsert_payload_normalizes_category_and_name(self):
        from home_data import pipeline

        payload = pipeline.upsert_payload(
            {
                "id": "lh:1",
                "name": "(정정공고)(정정공고)대전광역시 유성구 국민임대",
                "category": "통합공공임대",
            }
        )
        self.assertEqual(payload["category"], "국민임대")
        self.assertEqual(payload["name"], "(정정공고)대전광역시 유성구 국민임대")


if __name__ == "__main__":
    unittest.main()
