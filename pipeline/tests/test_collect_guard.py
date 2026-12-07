"""하루 한 번만 수집한다 — 오늘(KST) 이미 정상 수집한 소스는 건너뛴다 (2026-12-06).

지키려는 것
  1) 수동 실행 뒤 예약 크론이 또 돌아도 LH·SH·GH 를 두 번 두드리지 않는다
  2) 저장 시각은 UTC 로 적히므로 **KST 날짜**로 비교한다 (06:30 KST = 21:30 UTC 전날)
  3) 실패만 하고 끝난 소스(`last_error`)는 막지 않는다 — 다시 받아야 한다
  4) 정말 한 번 더 받아야 할 때는 `--force` 로 지나간다
  5) 상태 파일이 없거나 깨졌으면 그냥 수집한다 (막는 쪽으로 실패하지 않는다)
"""

from __future__ import annotations

import contextlib
import datetime as dt
import io
import json
import pathlib
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import cli, collect_guard, pipeline  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402
from home_data.sources.base import Detail, ListEntry  # noqa: E402

TODAY = dt.date(2026, 12, 6)
# 2026-12-05 21:30 UTC = 2026-12-06 06:30 KST — 예약 크론이 도는 시각
TODAY_UTC = "2026-12-05T21:30:00+00:00"
YESTERDAY_UTC = "2026-12-05T03:00:00+00:00"
CODE = "lh"


class FakeSource:
    label = "LH"

    def __init__(self) -> None:
        self.calls = 0

    def list(self):
        self.calls += 1
        return [ListEntry(source_id="1", title="2026년 매입임대주택 입주자 모집")]

    def detail(self, entry):
        return Detail(title=entry.title, body_text="신청기간 2026.12.01 ~ 2027.06.30")

    def to_program(self, entry, detail):
        return NormalizedProgram(
            source=CODE,
            source_id=entry.source_id,
            name=entry.title,
            url="https://apply.lh.or.kr/",
            apply_end="2027-06-30",
        )


class StateTest(unittest.TestCase):
    def test_kst_date_converts_utc_timestamp(self):
        self.assertEqual(collect_guard.kst_date(TODAY_UTC), TODAY)
        self.assertEqual(collect_guard.kst_date(YESTERDAY_UTC), dt.date(2026, 12, 5))
        self.assertEqual(collect_guard.kst_date("2026-12-06"), TODAY)
        self.assertIsNone(collect_guard.kst_date(None))
        self.assertIsNone(collect_guard.kst_date("어제"))

    def test_already_collected_today_reads_last_success(self):
        state = {"sources": {CODE: {"last_success": TODAY_UTC}}}
        self.assertTrue(collect_guard.already_collected_today(state, CODE, TODAY))
        self.assertFalse(collect_guard.already_collected_today(state, "sh", TODAY))
        self.assertFalse(
            collect_guard.already_collected_today({"sources": {CODE: {"last_success": YESTERDAY_UTC}}}, CODE, TODAY)
        )
        self.assertFalse(
            collect_guard.already_collected_today({"sources": {CODE: {"last_error": "HTTP 500"}}}, CODE, TODAY)
        )

    def test_load_tolerates_missing_and_broken_file(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(collect_guard.load(pathlib.Path(tmp) / "none.json"), {"version": 1, "sources": {}})
            broken = pathlib.Path(tmp) / "broken.json"
            broken.write_text("{not json", encoding="utf-8")
            self.assertEqual(collect_guard.load(broken), {"version": 1, "sources": {}})

    def test_mark_writes_utc_and_keeps_history(self):
        state = collect_guard.mark(
            {"version": 1, "sources": {}}, CODE, ok=True, at=dt.datetime(2026, 12, 6, 6, 30, tzinfo=collect_guard.KST), count=2
        )
        self.assertEqual(state["sources"][CODE]["last_success"], "2026-12-05T21:30:00+00:00")
        state = collect_guard.mark(state, CODE, ok=False, error="HTTP 500")
        self.assertEqual(state["sources"][CODE]["last_error"], "HTTP 500")
        self.assertEqual(state["sources"][CODE]["last_success"], "2026-12-05T21:30:00+00:00")


class CollectOnceTest(unittest.TestCase):
    def _run(self, args: list[str]) -> int:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            return cli.main(args)

    def _args(self, tmp: str, state: pathlib.Path) -> list[str]:
        return [
            "collect",
            "--source",
            CODE,
            "--no-text",
            "--out",
            str(pathlib.Path(tmp) / "programs.json"),
            "--state",
            str(state),
        ]

    def test_pipeline_skips_source_collected_today(self):
        fake = FakeSource()
        with tempfile.TemporaryDirectory():
            with mock.patch("home_data.pipeline.adapter", return_value=fake):
                report: dict = {}
                rows = pipeline.collect(
                    sources=[CODE],
                    with_text=False,
                    today=TODAY,
                    state={"version": 1, "sources": {CODE: {"last_success": TODAY_UTC}}},
                    report=report,
                )
            self.assertEqual(rows, [])
            self.assertEqual(fake.calls, 0, "오늘 이미 수집했으면 사이트를 부르지 않는다")
            self.assertEqual(report["skipped"], [CODE])

    def test_pipeline_force_collects_again(self):
        fake = FakeSource()
        with mock.patch("home_data.pipeline.adapter", return_value=fake):
            rows = pipeline.collect(
                sources=[CODE],
                with_text=False,
                today=TODAY,
                force=True,
                state={"version": 1, "sources": {CODE: {"last_success": TODAY_UTC}}},
            )
        self.assertEqual(fake.calls, 1)
        self.assertEqual(len(rows), 1)

    def test_cli_skips_and_writes_empty_snapshot(self):
        fake = FakeSource()
        with tempfile.TemporaryDirectory() as tmp:
            state = pathlib.Path(tmp) / "state.json"
            collect_guard.save(state, {"version": 1, "sources": {CODE: {"last_success": TODAY_UTC}}})
            # CLI 는 실제 오늘(KST)을 본다 — 날짜를 고정하지 않으면 2026-12-06 이 지난 뒤로는 이 테스트가 깨진다
            with mock.patch("home_data.pipeline.adapter", return_value=fake), mock.patch(
                "home_data.pipeline.today_kst", return_value=TODAY
            ):
                code = self._run(self._args(tmp, state))
            self.assertEqual(code, 0, "건너뛴 실행은 실패가 아니다")
            self.assertEqual(fake.calls, 0)
            out = json.loads((pathlib.Path(tmp) / "programs.json").read_text(encoding="utf-8"))
            self.assertEqual(out, [], "빈 스냅샷을 남겨 다음 단계(반영)가 돌게 한다")

    def test_cli_force_collects_again(self):
        fake = FakeSource()
        with tempfile.TemporaryDirectory() as tmp:
            state = pathlib.Path(tmp) / "state.json"
            collect_guard.save(state, {"version": 1, "sources": {CODE: {"last_success": TODAY_UTC}}})
            with mock.patch("home_data.pipeline.adapter", return_value=fake):
                code = self._run([*self._args(tmp, state), "--force"])
            self.assertEqual(code, 0)
            self.assertEqual(fake.calls, 1)

    def test_success_is_recorded_after_collect(self):
        fake = FakeSource()
        with tempfile.TemporaryDirectory() as tmp:
            state = pathlib.Path(tmp) / "state.json"
            with mock.patch("home_data.pipeline.adapter", return_value=fake):
                code = self._run(self._args(tmp, state))
            self.assertEqual(code, 0)
            self.assertTrue(collect_guard.already_collected_today(collect_guard.load(state), CODE))

    def test_failed_source_is_recorded_and_retried(self):
        class BoomSource(FakeSource):
            def list(self):
                raise ConnectionError("HTTP 500")

        with tempfile.TemporaryDirectory() as tmp:
            state = pathlib.Path(tmp) / "state.json"
            with mock.patch("home_data.pipeline.adapter", return_value=BoomSource()):
                code = self._run(self._args(tmp, state))
            self.assertEqual(code, 1, "아무것도 못 받았으면 실패로 끝난다")
            saved = collect_guard.load(state)
            self.assertIn("HTTP 500", str(saved["sources"][CODE].get("last_error")))
            self.assertFalse(collect_guard.already_collected_today(saved, CODE), "실패한 소스는 막지 않는다")
