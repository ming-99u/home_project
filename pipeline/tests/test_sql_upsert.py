"""SQL 검증 — `home_upsert_program` 의 'unchanged' 경로가 기간·분류·첨부를 맞추는지.

왜 이 테스트가 있나 (2026-12-10)
  content_hash 는 제목·기간·요약·주소로 계산되지만 `program_to_row` 가 신청 기간을 보정하기 **전에**
  계산된다. 기간을 첨부 공고문·해설에서 채운 글은 지문이 그대로라 upsert 가 'unchanged' 로 빠지고
  apply_end 가 저장되지 않았다(2026-12-09 옥류서원 sh:314244 — 마감이 지난 글이 /open 에 남았다).
  파이프라인의 `_reconcile_open_state` 가 그 구멍을 따로 메우고 있었지만 apply_start·deadline 은 빠졌다.
  이제 007 마이그레이션이 DB 함수에서 직접 맞춘다.

두 겹으로 본다 (DB 없이도 CI 가 돈다).
  1) 정적 검사 — 항상 돈다. 가장 마지막 마이그레이션(007)의 'unchanged' 분기에 정정 대상 칸이
     `coalesce(nullif(payload->>'…', ''), …)` 가드와 함께 있는지, 2차 가공 칸(amount·target·guide)은
     건드리지 않는지, 그리고 그 판이 001·006 보다 뒤에 있는지 확인한다.
  2) 실제 DB 검사 — `SQL_TEST_DATABASE_URL` 이 있을 때만 돈다. 일회용 DB 를 하나 만들어
     001~007 을 올리고, 같은 지문으로 다시 넣었을 때 값이 바뀌는지 / 빈 값으로 지워지지 않는지 본다.
     CI 의 `sql` job 이 postgres 서비스 컨테이너로 이 검사를 돌린다(아래 BEHAVIOUR_SQL).

직접 돌리는 법

    SQL_TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/postgres \\
      PYTHONPATH=src python -m unittest tests.test_sql_upsert -v

  ⚠ 주소는 **일회용 클러스터**를 가리켜야 한다 — 테스트가 그 안에 DB 를 새로 만들고 지운다.
"""

from __future__ import annotations

import os
import pathlib
import re
import shutil
import subprocess
import unittest
import urllib.parse
import uuid

SQL_DIR = pathlib.Path(__file__).resolve().parents[1] / "sql"
SCHEMA = SQL_DIR / "001_home_schema.sql"
# 함수 본문을 마지막으로 다시 만드는 마이그레이션 — 여기가 지금 DB 에 들어가는 판이다.
LATEST = "008_upsert_skip_noop.sql"

# 'unchanged' 분기에서 새 값이 있을 때만 맞추는 칸.
SYNCED_TEXT = [
    "category",
    "region",
    "district",
    "complex_name",
    "apply_method",
    "apply_start",
    "apply_end",
    "deadline",
    "contact",
    "provider_name",
    "managing_agency",
]
# 2차 가공(AI·규칙 해설)이 쓰는 칸 — upsert 가 덮으면 해설이 지워진다.
REFINE_OWNED = ["amount", "target", "guide", "pitfalls", "checklist_docs"]


def unchanged_branch(sql: str) -> str:
    """`home_upsert_program` 의 'unchanged' 분기(지문이 같을 때 도는 update 문)만 잘라 낸다."""
    start = sql.index("if coalesce(v_existing.content_hash, '') = v_hash")
    end = sql.index("return 'unchanged'", start)
    return sql[start:end]


class StaticSqlTest(unittest.TestCase):
    """SQL 글자를 검사한다 — DB 없이 CI 에서 돈다."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.sql = (SQL_DIR / LATEST).read_text(encoding="utf-8")
        cls.branch = unchanged_branch(cls.sql)

    def test_latest_migration_is_the_newest_file(self) -> None:
        files = sorted(path.name for path in SQL_DIR.glob("*.sql"))
        self.assertEqual(files[-1], LATEST, "함수를 다시 만드는 마이그레이션은 가장 뒤 숫자여야 한다")

    def test_latest_migration_supersedes_earlier_function_bodies(self) -> None:
        # 001·006·007 도 함수를 만든다 — 008 뒤에 실행되는 파일이 또 만들면 어느 판이 이기는지 알 수 없다.
        for path in sorted(SQL_DIR.glob("*.sql")):
            if path.name == LATEST:
                continue
            if path.name > LATEST:
                with self.subTest(file=path.name):
                    self.assertNotIn("function public.home_upsert_program", path.read_text(encoding="utf-8"))

    def test_parsed_fields_are_synced_when_changed(self) -> None:
        for field in SYNCED_TEXT:
            with self.subTest(field=field):
                pattern = rf"\b{field}\s*=\s*coalesce\(nullif\(payload->>'{field}', ''\), {field}\)"
                self.assertRegex(
                    self.branch,
                    pattern,
                    f"'unchanged' 분기에도 {field} 를 새 값이 있을 때만 맞춰야 한다",
                )

    def test_empty_values_never_wipe_stored_ones(self) -> None:
        # 지문이 같은데 못 읽은 값(NULL·'')으로 덮으면 화면이 빈다.
        assigns = re.findall(r"^\s*([a-z_]+)\s*=\s*(.+?),?$", self.branch, flags=re.MULTILINE)
        self.assertTrue(assigns)
        skip = {"views", "updated_at", "attachments", "attachment_meta", "deposit_min", "deposit_max", "rent_min", "rent_max"}
        for column, expression in assigns:
            if column in skip:
                continue  # views 는 greatest, 첨부는 배열 여부(case when), 금액은 bigint coalesce 로 따로 본다
            with self.subTest(column=column):
                self.assertNotRegex(
                    expression,
                    r"=\s*nullif\(payload->>",
                    f"{column} 은 nullif 로 그대로 덮지 말고 coalesce 가드로 감싸야 한다",
                )

    def test_no_update_when_nothing_changed(self) -> None:
        # 2027-01-01 — 같은 글을 다시 올릴 때마다 첨부 본문(행당 약 91KB)을 다시 써서 디스크 IO 경고가 났다.
        self.assertIn("if v_changed then", self.branch, "바뀐 칸이 없으면 UPDATE 를 건너뛰어야 한다")
        self.assertLess(self.branch.index("v_changed :="), self.branch.index("update public.home_programs"))
        for column in ("attachments", "attachment_text", "attachment_meta"):
            with self.subTest(column=column):
                self.assertRegex(
                    self.branch,
                    rf"\b{column}\s*=\s*case when .*is distinct from {column} then .* else {column} end",
                    f"{column} 은 값이 같으면 저장된 값을 그대로 둬야 한다(TOAST 를 다시 쓰지 않게)",
                )

    def test_refine_owned_fields_are_untouched(self) -> None:
        for field in REFINE_OWNED:
            with self.subTest(field=field):
                self.assertNotRegex(
                    self.branch,
                    re.compile(rf"^\s*{field}\s*=", re.MULTILINE),
                    f"{field} 는 2차 가공 칸이다 — 'unchanged' 분기에서 덮지 않는다",
                )


# ── 실제 DB 검사 — SQL_TEST_DATABASE_URL 이 있을 때만 ────────────────────────
BEHAVIOUR_SQL = r"""
-- 1) 새 글 — 기간·분류·첨부를 모두 싣고 넣는다 (max_new 0 = 상한 없음)
do $$
declare r text;
begin
  r := public.home_upsert_program(jsonb_build_object(
    'id', 'sql:1', 'source', 'lh', 'source_id', '1', 'name', 'SQL 검증 공고',
    'url', 'https://example.test/1', 'content_hash', 'h1',
    'category', '국민임대', 'region', '서울', 'district', '강남구', 'complex_name', '검증단지',
    'apply_start', '2026-01-01', 'apply_end', '2026-01-31', 'deadline', '2026-01-31',
    'apply_method', '온라인', 'provider_name', 'LH', 'managing_agency', 'LH 서울', 'contact', '1600-0000',
    'deposit_min', 10000000, 'rent_min', 200000,
    'attachments', jsonb_build_array(jsonb_build_object('name', 'a.hwp', 'url', 'https://example.test/a.hwp')),
    'attachment_text', '본문 1', 'attachment_meta', jsonb_build_array(jsonb_build_object('name', 'a.hwp')),
    'attachment_hash', 'ah1'
  ), 0);
  if r <> 'inserted' then raise exception 'insert 결과가 inserted 가 아니다: %', r; end if;
end $$;

-- 2) 2차 가공이 쓴 칸을 흉내 낸다 — upsert 가 덮으면 안 되는 값
update public.home_programs set amount = '정정된 금액', target = '정정된 대상',
       guide = '{"refined_by":"ai"}'::jsonb where id = 'sql:1';

-- 3) 같은 지문(h1)에 기간·분류·첨부만 바뀐 payload → 'unchanged' 지만 값은 맞춰져야 한다
do $$
declare r text; v public.home_programs;
begin
  r := public.home_upsert_program(jsonb_build_object(
    'id', 'sql:1', 'content_hash', 'h1',
    'category', '행복주택', 'region', '경기', 'district', '수원시', 'complex_name', '새단지',
    'apply_start', '2026-02-01', 'apply_end', '2026-02-28', 'deadline', '2026-02-28',
    'apply_method', '방문 접수', 'provider_name', 'SH', 'managing_agency', 'SH 경기', 'contact', '1600-1111',
    'deposit_min', 20000000, 'rent_min', 300000,
    'attachments', jsonb_build_array(jsonb_build_object('name', 'b.hwp', 'url', 'https://example.test/b.hwp')),
    'attachment_text', '본문 2', 'attachment_meta', jsonb_build_array(jsonb_build_object('name', 'b.hwp')),
    'attachment_hash', 'ah2'
  ), 0);
  if r <> 'unchanged' then raise exception '같은 지문인데 unchanged 가 아니다: %', r; end if;
  select * into v from public.home_programs where id = 'sql:1';
  if v.category <> '행복주택' then raise exception 'category 미갱신: %', v.category; end if;
  if v.region <> '경기' then raise exception 'region 미갱신: %', v.region; end if;
  if v.district <> '수원시' then raise exception 'district 미갱신: %', v.district; end if;
  if v.complex_name <> '새단지' then raise exception 'complex_name 미갱신: %', v.complex_name; end if;
  if v.apply_start <> '2026-02-01' then raise exception 'apply_start 미갱신: %', v.apply_start; end if;
  if v.apply_end <> '2026-02-28' then raise exception 'apply_end 미갱신: %', v.apply_end; end if;
  if v.deadline <> '2026-02-28' then raise exception 'deadline 미갱신: %', v.deadline; end if;
  if v.apply_method <> '방문 접수' then raise exception 'apply_method 미갱신: %', v.apply_method; end if;
  if v.attachment_hash <> 'ah2' then raise exception 'attachment_hash 미갱신: %', v.attachment_hash; end if;
  if v.attachment_text <> '본문 2' then raise exception 'attachment_text 미갱신: %', v.attachment_text; end if;
  if jsonb_array_length(v.attachments) <> 1 or v.attachments->0->>'name' <> 'b.hwp' then
    raise exception 'attachments 미갱신: %', v.attachments;
  end if;
  if v.deposit_min <> 20000000 or v.rent_min <> 300000 then
    raise exception '보증금·월세 미갱신: % / %', v.deposit_min, v.rent_min;
  end if;
  -- 2차 가공 칸은 그대로 — 해설을 지우면 안 된다
  if v.amount <> '정정된 금액' then raise exception 'amount 를 덮었다: %', v.amount; end if;
  if v.target <> '정정된 대상' then raise exception 'target 을 덮었다: %', v.target; end if;
  if v.guide->>'refined_by' <> 'ai' then raise exception 'guide 를 덮었다: %', v.guide; end if;
end $$;

-- 4) 같은 지문에 빈 값만 온 payload(이번에 못 읽음) → 저장된 값을 지우면 안 된다
do $$
declare r text; v public.home_programs;
begin
  r := public.home_upsert_program(jsonb_build_object(
    'id', 'sql:1', 'content_hash', 'h1',
    'region', '', 'district', '', 'complex_name', '', 'apply_method', '',
    'apply_start', '', 'apply_end', '', 'deadline', '',
    'contact', '', 'provider_name', '', 'managing_agency', '',
    'attachment_text', '', 'attachment_hash', ''
  ), 0);
  if r <> 'unchanged' then raise exception '빈 값 payload 인데 unchanged 가 아니다: %', r; end if;
  select * into v from public.home_programs where id = 'sql:1';
  if v.region <> '경기' then raise exception '빈 값으로 region 이 지워졌다: %', v.region; end if;
  if v.district <> '수원시' then raise exception '빈 값으로 district 가 지워졌다: %', v.district; end if;
  if v.apply_start <> '2026-02-01' then raise exception '빈 값으로 apply_start 가 지워졌다: %', v.apply_start; end if;
  if v.apply_end <> '2026-02-28' then raise exception '빈 값으로 apply_end 가 지워졌다: %', v.apply_end; end if;
  if v.deadline <> '2026-02-28' then raise exception '빈 값으로 deadline 이 지워졌다: %', v.deadline; end if;
  if v.contact <> '1600-1111' then raise exception '빈 값으로 contact 가 지워졌다: %', v.contact; end if;
  if v.attachment_hash <> 'ah2' then raise exception '빈 값으로 attachment_hash 가 지워졌다: %', v.attachment_hash; end if;
  if v.attachment_text <> '본문 2' then raise exception '빈 값으로 attachment_text 가 지워졌다: %', v.attachment_text; end if;
end $$;

-- 5) 지문이 다르면 예전처럼 'updated' 경로 — 기간은 payload 그대로(빈 값이면 비운다)
do $$
declare r text; v public.home_programs;
begin
  r := public.home_upsert_program(jsonb_build_object(
    'id', 'sql:1', 'content_hash', 'h2', 'apply_end', '', 'category', '영구임대'
  ), 0);
  if r <> 'updated' then raise exception '지문이 다른데 updated 가 아니다: %', r; end if;
  select * into v from public.home_programs where id = 'sql:1';
  if v.apply_end is not null then raise exception 'updated 경로는 payload 대로 비워야 한다: %', v.apply_end; end if;
  if v.category <> '영구임대' then raise exception 'updated 경로 category 미갱신: %', v.category; end if;
end $$;

-- 6) views 는 줄지 않는다
do $$
declare v1 int; v2 int;
begin
  perform public.home_upsert_program(jsonb_build_object('id', 'sql:1', 'content_hash', 'h2', 'views', 5), 0);
  select views into v1 from public.home_programs where id = 'sql:1';
  perform public.home_upsert_program(jsonb_build_object('id', 'sql:1', 'content_hash', 'h2', 'views', 2), 0);
  select views into v2 from public.home_programs where id = 'sql:1';
  if v1 <> 5 or v2 <> 5 then raise exception 'views 가 % → % 로 흔들렸다', v1, v2; end if;
end $$;

-- 7) 같은 지문·같은 값으로 다시 올리면 행을 다시 쓰지 않는다 (2027-01-01 디스크 IO)
do $$
declare r text; x1 tid; x2 tid; p jsonb;
begin
  p := jsonb_build_object(
    'id', 'sql:1', 'content_hash', 'h2', 'views', 5, 'category', '영구임대',
    'attachments', jsonb_build_array(jsonb_build_object('name', 'c.hwp')),
    'attachment_text', repeat('긴 본문 ', 5000), 'attachment_hash', 'ah3');
  perform public.home_upsert_program(p, 0);
  select ctid into x1 from public.home_programs where id = 'sql:1';
  r := public.home_upsert_program(p, 0);
  if r <> 'unchanged' then raise exception '같은 payload 인데 unchanged 가 아니다: %', r; end if;
  select ctid into x2 from public.home_programs where id = 'sql:1';
  if x1 <> x2 then raise exception '바뀐 것이 없는데 행을 다시 썼다(ctid % → %)', x1, x2; end if;
end $$;

delete from public.home_programs where id = 'sql:1';
"""


def _psql(url: str, args: list[str], stdin: str | None = None) -> str:
    proc = subprocess.run(
        ["psql", url, "--quiet", "-v", "ON_ERROR_STOP=1", *args],
        input=stdin,
        capture_output=True,
        text=True,
        timeout=180,
    )
    if proc.returncode != 0:
        raise AssertionError(f"psql 실패: {' '.join(args)}\n{proc.stderr.strip()[:4000]}")
    return proc.stdout


class LiveDatabaseTest(unittest.TestCase):
    """일회용 DB 에 스키마를 올려 실제 동작을 본다 — SQL_TEST_DATABASE_URL 이 있을 때만."""

    @classmethod
    def setUpClass(cls) -> None:
        cls.admin = os.environ.get("SQL_TEST_DATABASE_URL", "").strip()
        if not cls.admin:
            raise unittest.SkipTest("SQL_TEST_DATABASE_URL 없음 — 정적 검사만 돈다")
        if not shutil.which("psql"):
            raise unittest.SkipTest("psql 없음")
        parsed = urllib.parse.urlsplit(cls.admin)
        cls.name = f"home_sql_{uuid.uuid4().hex[:10]}"
        try:
            _psql(cls.admin, ["-c", f'create database "{cls.name}"'])
        except AssertionError as error:  # 만들어야 할 권한이 없는 주소(운영 DB 등)면 조용히 넘어가지 않는다
            raise unittest.SkipTest(f"일회용 DB 를 만들 수 없다(CREATEDB 권한 필요): {error}") from error
        cls.child = urllib.parse.urlunsplit(parsed._replace(path=f"/{cls.name}"))
        for role in ("anon", "authenticated", "service_role"):
            _psql(
                cls.admin,
                ["-c", f"do $$ begin if not exists (select 1 from pg_roles where rolname = '{role}') "
                       f"then create role {role}; end if; end $$;"],
            )
        for path in sorted(SQL_DIR.glob("*.sql")):
            _psql(cls.child, ["-f", str(path)])

    @classmethod
    def tearDownClass(cls) -> None:
        if getattr(cls, "child", None):
            _psql(cls.admin, ["-c", f'drop database if exists "{cls.name}"'])

    def test_unchanged_branch_syncs_parsed_fields(self) -> None:
        _psql(self.child, ["-f", "-"], stdin=BEHAVIOUR_SQL)


if __name__ == "__main__":
    unittest.main()
