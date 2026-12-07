"""계산기 기준값 — 파일 검증·병합·DB 반영(home_calc_rules)."""

from __future__ import annotations

import json
import pathlib
import sys
import tempfile
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import calc_rules


class FakeDb:
    """Supabase 대신 쓰는 기록기 — 어떤 slug·payload 가 들어갔는지만 남긴다."""

    def __init__(self, existing: dict | None = None):
        self.existing = existing or {}
        self.written: list[dict] = []

    def calc_rule(self, slug: str):
        return self.existing.get(slug)

    # 검색 알림 전 공개 상태 확인(AI 가공 게이트) — 이 테스트는 반영된 글이 없다
    def program_states(self, ids=None):
        return []

    # 정정공고 승계(2026-12-05) — 이 테스트는 기준값만 본다: 승계할 후보가 없다
    def amendment_candidates(self):
        return []

    def supersede_program(self, ids, by_slug, by_name):
        return 0

    def upsert_calc_rule(self, slug, payload, *, effective_from=None, verified_at=None, note=None):
        self.written.append(
            {
                "slug": slug,
                "payload": payload,
                "effective_from": effective_from,
                "verified_at": verified_at,
                "note": note,
            }
        )


class LoadRulesTests(unittest.TestCase):
    def test_default_file_has_both_rules(self):
        rules = calc_rules.load_rules()
        self.assertEqual(sorted(rules), ["deposit", "eligibility"])
        self.assertEqual(rules["deposit"]["defaultRateToMonthly"], 3.5)
        self.assertEqual(rules["eligibility"]["urbanWorkerIncome"]["4"], 8_802_202)
        self.assertEqual(len(rules["eligibility"]["rules"]), 4)

    def test_comments_are_stripped(self):
        rules = calc_rules.load_rules()
        for body in rules.values():
            self.assertNotIn("_comment", body)
            self.assertNotIn("$comment", body)

    def test_missing_slug_is_rejected(self):
        raw = json.loads(calc_rules.DEFAULT_PATH.read_text(encoding="utf-8"))
        raw.pop("eligibility")
        with self.assertRaises(calc_rules.CalcRulesError):
            calc_rules.validate(raw)

    def test_bad_number_is_rejected(self):
        raw = json.loads(calc_rules.DEFAULT_PATH.read_text(encoding="utf-8"))
        raw["deposit"]["defaultRateToMonthly"] = "3.5"
        with self.assertRaises(calc_rules.CalcRulesError):
            calc_rules.validate(raw)

    def test_missing_income_row_is_rejected(self):
        raw = json.loads(calc_rules.DEFAULT_PATH.read_text(encoding="utf-8"))
        del raw["eligibility"]["urbanWorkerIncome"]["4"]
        with self.assertRaises(calc_rules.CalcRulesError):
            calc_rules.validate(raw)

    def test_broken_json_reports_path(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / "calc-rules.json"
            path.write_text("{", encoding="utf-8")
            with self.assertRaises(calc_rules.CalcRulesError):
                calc_rules.load_rules(path)


class MergeTests(unittest.TestCase):
    def test_object_merge_keeps_other_keys(self):
        merged = calc_rules.merge_payload(
            {"deposit": {"defaultRateToMonthly": 3.5, "defaultRateToDeposit": 7}},
            {"deposit": {"defaultRateToMonthly": 4.0}},
        )
        self.assertEqual(merged["deposit"], {"defaultRateToMonthly": 4.0, "defaultRateToDeposit": 7})

    def test_rule_rows_merge_by_id(self):
        base = {"rules": [{"id": "national", "assetLimit": 1}, {"id": "permanent", "assetLimit": 2}]}
        merged = calc_rules.merge_payload(base, {"rules": [{"id": "permanent", "assetLimit": 3}]})
        self.assertEqual(merged["rules"][0]["assetLimit"], 1)
        self.assertEqual(merged["rules"][1]["assetLimit"], 3)


class SyncTests(unittest.TestCase):
    def test_dry_run_writes_nothing(self):
        db = FakeDb()
        done = calc_rules.sync_rules(db, calc_rules.load_rules(), dry_run=True)
        self.assertEqual(len(done), 2)
        self.assertTrue(all(not entry["wrote"] for entry in done))
        self.assertEqual(db.written, [])

    def test_apply_writes_both_slugs_with_dates(self):
        db = FakeDb()
        calc_rules.sync_rules(db, calc_rules.load_rules())
        by_slug = {row["slug"]: row for row in db.written}
        self.assertEqual(sorted(by_slug), ["deposit", "eligibility"])
        self.assertEqual(by_slug["eligibility"]["verified_at"], "2026-11-30")
        self.assertEqual(by_slug["eligibility"]["effective_from"], "2026-01-01")
        self.assertEqual(by_slug["eligibility"]["note"], "2026년 11월 공고 기준")

    def test_merge_uses_existing_payload(self):
        db = FakeDb(existing={"deposit": {"payload": {"defaultRateToMonthly": 9.9, "legacyField": "옛 값"}}})
        done = calc_rules.sync_rules(db, calc_rules.load_rules(), merge=True)
        deposit = done[0]
        self.assertTrue(deposit["merged"])
        written = db.written[0]["payload"]
        # 파일 값이 이기고, DB 에만 있던 칸은 남는다
        self.assertEqual(written["defaultRateToMonthly"], 3.5)
        self.assertEqual(written["legacyField"], "옛 값")

    def test_apply_without_db_raises(self):
        with self.assertRaises(calc_rules.SupabaseError):
            calc_rules.sync_rules(None, calc_rules.load_rules())


class CliTests(unittest.TestCase):
    def test_dry_run_prints_counts(self):
        from home_data import cli

        code = cli.main(["rules", "--dry-run"])
        self.assertEqual(code, 0)

    def test_unknown_slug_exits_with_error(self):
        from home_data import cli

        self.assertEqual(cli.main(["rules", "--dry-run", "--slug", "nope"]), 2)


class ApplyRefinedIntegrationTests(unittest.TestCase):
    """수집·반영(apply-refined)이 끝나면 기준값도 같은 실행에서 맞춰지는지."""

    def _run(self, argv: list[str]):
        import json
        import tempfile

        from home_data import cli, pipeline

        db = FakeDb()
        original_env = cli.Supabase.from_env
        original_apply = pipeline.apply_rows
        cli.Supabase.from_env = classmethod(lambda cls: db)
        pipeline.apply_rows = lambda rows, db, **kwargs: {"uploaded": len(rows), "errors": 0}
        try:
            with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as handle:
                json.dump([{"id": "lh:1"}], handle, ensure_ascii=False)
                path = handle.name
            code = cli.main(["apply-refined", "--in", path, *argv])
        finally:
            cli.Supabase.from_env = original_env
            pipeline.apply_rows = original_apply
        return code, db

    def test_apply_refined_syncs_calc_rules(self):
        code, db = self._run([])
        self.assertEqual(code, 0)
        self.assertEqual(sorted(row["slug"] for row in db.written), ["deposit", "eligibility"])

    def test_no_rules_skips_sync(self):
        code, db = self._run(["--no-rules"])
        self.assertEqual(code, 0)
        self.assertEqual(db.written, [])


if __name__ == "__main__":
    unittest.main()
