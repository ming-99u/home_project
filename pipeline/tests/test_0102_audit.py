"""2027-01-02 점검 — 공공임대모아 돈 파서·수집 회귀 (`reports/moa-4sites-audit-2027-01-02.md` 1-1·1-12).

* **lh:2015122300021240** ([인천지역본부] 26년 8차 청년 매입임대주택) — xlsx 공급주택목록 머리글이 14칸이다:
    `기본임대보증금 | 기본월임대료 | 상한임대보증금 | 하한월임대료 | 임대료하한기준액 | 계약금 | 잔금` × 2구분(청년 1순위 / 청년 2·3순위).
  예전에는 `계약금`(금액 열이 아님)에서 읽기를 끊어 5칸만 세고 행의 끝 5칸(2·3순위 꼬리)만 읽어
  월 482,920~583,430원(2·3순위)만 남았다. 바른 값: 보증금 1,000,000~2,000,000원 · 월 394,370~583,430원
  (1순위 보증금 100만원·월 394,370~475,610 / 2·3순위 보증금 200만원·월 482,920~583,430).
* **lh:2015122300021260** ([경기 군포·안산시] 26년 3차 기숙사형 청년주택) — xlsx 위 안내문
  `☞ … 정확한 임대조건(증액가능한 보증금 및 하한 임대료 등)은 계약시 확인`(idx 269)이 `보증금…임대료` 로 걸려
  표 머리글로 오인됐다. 그 줄 아래 주택 행을 최대전환 조건으로 읽고, 1,000,000원 보증금 하한이 기본 조건
  (보증금 60만원·월 169,000원)을 버려 최대전환 월세(81,500~130,000원)가 기본으로 나갔다.
  바른 값: 보증금 600,000원 · 월 169,000~324,000원(최대 전환 시 보증금 18,100,000~39,400,000원·월 81,500~130,000원).
* **lh:2015122300021246** ([경기남부] 신혼·신생아 매입임대주택Ⅱ 전세형) — 1/1 교정값(보증금 108,778,000~187,372,000원 ·
  월 181,870~307,080원)이 1/2 재수집에서 12,316,000원~·월 528,490원으로 되돌아갔다. 수집이 금액을 규칙 초안용으로
  잘린 글(rule_text, 파일당 60,000자)에서 다시 읽은 탓 — 주택목록 xlsx 가 63,163자다. 이제 금액은 전문(full_text)에서 읽는다.
* **GH 상세 타임아웃** — 상세 7건 중 6건이 URLError 로 40초×3회(~2분)씩 기다려 수집이 25분 걸렸다.
  상세는 20초·재시도 1회, 연속 2건 실패면 그 수집에서는 남은 GH 상세를 건너뛴다.

fixture 는 2027-01-01 수집 원문(`attachment_text` 전문)에서 머리줄과 극값 행을 그대로 옮겼다
(1240: 8호 508·57호 509·1호 501, 1260: 1호·4호·9호·10호).
"""

from __future__ import annotations

import datetime as dt
import pathlib
import sys
import unittest
from unittest import mock

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import attachments, normalize, pipeline, refine  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402
from home_data.sources import gh  # noqa: E402
from home_data.sources.base import Attachment, Detail, ListEntry, fill_amount  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIXTURES = pathlib.Path(__file__).resolve().parent / "fixtures"
FIX_SQL = ROOT / "tools" / "fix_0102_home_1240_1246_1260_amounts.sql"


def _fixture(name: str) -> str:
    return (FIXTURES / name).read_text(encoding="utf-8")


class Lh1240TwoGroupConversionTableTest(unittest.TestCase):
    """14칸 머리글 — `계약금 | 잔금` 글자 칸을 건너뛰고 두 구분(1순위 / 2·3순위)의 기본 조건을 모두 읽는다."""

    def setUp(self) -> None:
        self.text = _fixture("lh1240_units.txt")
        self.lines = self.text.splitlines()
        self.header = next(i for i, line in enumerate(self.lines) if "기본임대보증금 | 기본월임대료" in line)

    def test_layout_reads_fourteen_columns_with_gaps(self):
        layout = normalize._unit_table_layout(self.lines, self.header)
        self.assertEqual(layout["columns"], 14)
        self.assertEqual(layout["group_labels"], ["청년 1순위", "청년 2·3순위"])
        self.assertTrue(layout["has_conversion"])
        self.assertEqual(len(layout["blocks"]), 2)
        # 1순위: 기본 0·1, 상한임대보증금·하한월임대료(전환) 2·3 / 2·3순위: 기본 7·8, 전환 9·10
        self.assertEqual(layout["blocks"][0]["basic"], {"deposit": 0, "rent": 1, "conversion": False})
        self.assertEqual(layout["blocks"][0]["conversion"], {"deposit": 2, "rent": 3, "conversion": True})
        self.assertEqual(layout["blocks"][1]["basic"], {"deposit": 7, "rent": 8, "conversion": False})
        self.assertEqual(layout["blocks"][1]["conversion"], {"deposit": 9, "rent": 10, "conversion": True})

    def test_prose_line_is_not_a_unit_header(self):
        prose = self.lines[1]
        self.assertIn("상한임대보증금 및 하한월임대료", prose)
        self.assertFalse(normalize._is_unit_header_line(prose))
        self.assertTrue(normalize._is_unit_header_line(self.lines[self.header]))

    def test_both_groups_are_read(self):
        self.assertEqual(normalize.rent_from_unit_table(self.text), ((1_000_000, 2_000_000), (394_370, 583_430)))
        self.assertEqual(normalize.rent_money(self.text), ((1_000_000, 2_000_000), (394_370, 583_430)))

    def test_conversion_columns_are_not_basic(self):
        deposit, rent = normalize.rent_money(self.text)
        # 상한임대보증금(48,300,000~72,000,000)·하한월임대료(157,870~233,430)는 기본 조건이 아니다
        for value in (48_300_000, 58_000_000, 59_900_000, 72_000_000):
            self.assertNotIn(value, deposit)
        for value in (157_870, 167_480, 190_610, 193_420, 233_430):
            self.assertNotIn(value, rent)
        conversion = normalize.max_conversion_rents(self.text)
        self.assertIn(157_870, conversion)   # 1순위 최대 증액 시 최저 월세
        self.assertIn(233_430, conversion)   # 2·3순위 최대 증액 시 최고 월세
        self.assertNotIn(394_370, conversion)
        self.assertNotIn(583_430, conversion)

    def test_amount_text(self):
        self.assertEqual(
            fill_amount(*normalize.rent_from_unit_table(self.text)),
            "보증금 100만원~200만원 · 월 39만 4,370원~58만 3,430원",
        )


class Lh1260GymnasiumSmallDepositTest(unittest.TestCase):
    """안내문을 머리글로 오인하지 않고, 보증금 60만원 기본 조건(월 169,000~324,000원)을 읽는다."""

    def setUp(self) -> None:
        self.text = _fixture("lh1260_units.txt")
        self.lines = self.text.splitlines()
        self.header = next(i for i, line in enumerate(self.lines) if "최대전환시 임대보증금" in line)

    def test_notice_line_is_not_a_unit_header(self):
        notice = self.lines[0]
        self.assertIn("정확한 임대조건(증액가능한 보증금 및 하한 임대료 등)", notice)
        self.assertFalse(normalize._is_unit_header_line(notice))
        self.assertTrue(normalize._is_unit_header_line(self.lines[self.header]))

    def test_layout_is_four_columns(self):
        layout = normalize._unit_table_layout(self.lines, self.header)
        self.assertEqual(layout["columns"], 6)  # 금액 4칸 + 뒤의 난방방식·냉방방식(글자 칸)
        self.assertIsNone(layout["group_labels"])
        self.assertTrue(layout["has_conversion"])
        self.assertEqual(layout["blocks"][0]["basic"], {"deposit": 0, "rent": 1, "conversion": False})
        self.assertEqual(layout["blocks"][0]["conversion"], {"deposit": 2, "rent": 3, "conversion": True})

    def test_basic_condition_is_600000_and_169000(self):
        self.assertEqual(normalize.rent_from_unit_table(self.text), ((600_000, 600_000), (169_000, 324_000)))
        self.assertEqual(normalize.rent_money(self.text), ((600_000, 600_000), (169_000, 324_000)))

    def test_max_conversion_monthly_is_not_basic(self):
        deposit, rent = normalize.rent_money(self.text)
        self.assertNotIn(81_500, rent)   # 최대 전환 시 최저 월세
        self.assertNotIn(130_000, rent)
        self.assertNotIn(18_100_000, deposit)
        conversion = normalize.max_conversion_rents(self.text)
        self.assertEqual(conversion, {81_500, 104_500, 111_500, 130_000})

    def test_amount_text(self):
        self.assertEqual(
            fill_amount(*normalize.rent_from_unit_table(self.text)),
            "보증금 60만원 · 월 16만 9,000원~32만 4,000원",
        )


# ── lh:…1246 회귀 — 수집 중 금액은 잘리지 않은 전문에서 읽는다 ──────────────────────────────
def _contract_row(n: int, deposit: int, rent: int, cut_deposit: int, cut_rent: int, deposit2: int, rent2: int, cut2_deposit: int, cut2_rent: int) -> str:
    return (
        f"{n} | 군포시 | 군포금정 | 경기도 군포시 금정로 5(금정동) (금정역 개성로니엘2, 금정동78-1) | "
        f"경기도 군포시 금정동 일반번지 78-1 | {200 + n} | 79.5622 | 20.1242 | 99.6864 | 3 | 2층 | Y | 오피스텔 | 개별난방 | 개별냉방 | "
        f"{deposit} | {rent} | {cut_deposit} | {cut_rent} | {deposit2} | {rent2} | {cut2_deposit} | {cut2_rent}"
    )


# 1246 과 같은 8열 머리글(80% 이하/초과 × 기본/최대감액). 표 행만으로 6만 자를 넘기고, 극값 행을 그 뒤에 둔다.
NOTICE_1246_HEADER = "\n".join(
    [
        "* 최대감액시 임대조건은 신청자 편의상 안내하는 것으로, 일부 오차가 발생할 수 있으니 계약 시 정확히 확인하시기 바랍니다.",
        "순번 | 지자체 | 주택군명 | 주택정보 | 신혼부부2(전세형) 소득80%이하 | 신혼부부2(전세형) 소득80%초과",
        "기본임대조건 | 보증금 최대감액시(10만원 단위) | 기본임대조건 | 보증금 최대감액시(10만원 단위)",
        "주소 | 지번 | 동 | 호 | 전용 면적 | 주거공용 면적 | 면적계 | 방수 | 층수 | 승강기 유무 | 주택유형 | 난방 공급형태 | 냉방방식 | "
        "임대보증금 | 월임대료 | 임대보증금 | 월임대료 | 임대보증금 | 월임대료 | 임대보증금 | 월임대료",
    ]
)


def _notice_1246() -> str:
    rows = [_contract_row(n, 160000000, 250000, 16000000, 600000, 190000000, 280000, 19000000, 650000) for n in range(1, 300)]
    rows.append(_contract_row(301, 108778000, 181870, 10878000, 467410, 124318000, 202590, 12518000, 528670))
    rows.append(_contract_row(302, 187372000, 307080, 18772000, 798830, 214139000, 342770, 21439000, 904810))
    return NOTICE_1246_HEADER + "\n" + "\n".join(rows) + "\n"


NOTICE_1246 = _notice_1246()
ATTACHMENT_1246 = "1.신혼·신생아Ⅱ(전세형)입주자모집공고문.hwpx"
# 규칙 초안용 글 — 파일당 60,000자에서 자른다(2027-01-02 이전 수집이 금액을 읽던 글)
RULE_1246 = f"[{ATTACHMENT_1246}]\n" + NOTICE_1246[:60_000].rstrip() + "…"
FULL_1246 = f"[{ATTACHMENT_1246}]\n{NOTICE_1246}"


class RefreshMoneyFullTextTest(unittest.TestCase):
    """금액 재읽기가 rule_text(60,000자 절단)가 아니라 전문(full_text)을 읽는다 — 1246 회귀."""

    def test_notice_is_longer_than_rule_limit_and_cut_hides_the_extremes(self):
        self.assertGreater(len(NOTICE_1246), 60_000)
        self.assertNotIn("108778000", RULE_1246)
        self.assertNotIn("307080", RULE_1246)

    def test_cut_text_gives_the_regressed_values(self):
        program = NormalizedProgram(source="lh", source_id="2015122300021246", name="공고", url="https://x", category="매입·전세임대")
        program.attachment_text = RULE_1246
        pipeline._refresh_money(program)
        # 잘린 글에서 읽은 옛(틀린) 값 — 1/2 라이브 회귀값과 같은 모양
        self.assertEqual((program.deposit_min, program.deposit_max, program.rent_min, program.rent_max), (160_000_000, 160_000_000, 250_000, 250_000))

    def test_full_text_gives_the_correct_values(self):
        program = NormalizedProgram(source="lh", source_id="2015122300021246", name="공고", url="https://x", category="매입·전세임대")
        program.attachment_text = RULE_1246  # 저장 전에는 잘린 글을 들고 있다
        pipeline._refresh_money(program, text=FULL_1246)
        self.assertEqual(
            (program.deposit_min, program.deposit_max, program.rent_min, program.rent_max),
            (108_778_000, 187_372_000, 181_870, 307_080),
        )
        self.assertEqual(program.amount, "보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원")
        self.assertNotIn(12_316_000, (program.deposit_min, program.deposit_max))
        self.assertNotIn(528_490, (program.rent_min, program.rent_max))

    def test_collect_reads_money_from_full_text(self):
        """수집 경로가 _refresh_money 에 전문을 넘긴다 — 저장 원문·해시도 전문, 초안은 rule_text 그대로."""

        class FakeSource:
            code, agency, label = "gh", "GH", "가짜 GH"

            def list(self):
                return [ListEntry(source_id="900", title="신혼·신생아 매입임대주택Ⅱ(전세형) 입주자 모집 공고")]

            def detail(self, entry):
                return Detail(title=entry.title, attachments=[Attachment(name=ATTACHMENT_1246, url=f"https://x/{ATTACHMENT_1246}")])

            def to_program(self, entry, detail):
                return NormalizedProgram(
                    source="gh",
                    source_id="900",
                    name=entry.title,
                    url="https://apply.gh.or.kr/900",
                    category="매입·전세임대",
                    region="경기",
                    provider="GH",
                    agency="GH",
                    apply_start="2027-01-11",
                    apply_end="2027-01-13",
                    deadline="2027-01-13",
                    posted_at="2026-12-30",
                    attachments=[{"name": a.name, "url": a.url} for a in detail.attachments],
                )

        def fake_fetch(url, *, timeout=30, **_):
            return attachments.Downloaded(name=url.rsplit("/", 1)[-1], data=b"PK" + b"x", content_type="", url=url)

        def fake_extract(data):
            return attachments.Extraction(text=NOTICE_1246, method="hwpx")

        with mock.patch.object(pipeline, "adapter", lambda code, timeout=40: FakeSource()), mock.patch.object(
            attachments, "fetch_attachment", side_effect=fake_fetch
        ), mock.patch.object(attachments, "extract_hwpx", side_effect=fake_extract):
            rows = pipeline.collect(sources=["gh"], today=dt.date(2027, 1, 2))
        self.assertEqual(len(rows), 1)
        row = rows[0]
        self.assertEqual((row["deposit_min"], row["deposit_max"], row["rent_min"], row["rent_max"]), (108_778_000, 187_372_000, 181_870, 307_080))
        self.assertEqual(row["amount"], "보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원")
        # 저장은 전문 — 해시도 전문 기준
        self.assertEqual(row["attachment_text"], FULL_1246)
        self.assertEqual(row["attachment_hash"], NormalizedProgram(source="gh", source_id="900", name="x", url="u", category="매입·전세임대", attachment_text=FULL_1246).attachment_hash())
        # 해설 초안은 지금처럼 잘린 글을 본다 — 6만 자 뒤의 금액(307,080원)은 초안에 없다
        guide = refine.refine_program(
            NormalizedProgram(source="gh", source_id="900", name="x", url="u", category="매입·전세임대", attachment_text=RULE_1246)
        )["guide"]
        self.assertNotIn("307,080", str(guide))


class GhDetailTimeoutTest(unittest.TestCase):
    """GH 상세는 20초·재시도 1회, 연속 2건 실패면 그 수집의 남은 상세를 건너뛴다 (1-12)."""

    def _entry(self) -> ListEntry:
        return ListEntry(source_id="949", title="수원 창업특화주택 입주자 모집 공고", url="https://apply.gh.or.kr/detail?pbancNo=949")

    def test_detail_uses_shorter_timeout_and_one_retry(self):
        seen: list[dict] = []

        def fake(url, *args, **kwargs):  # noqa: ANN002, ANN003
            seen.append(kwargs)
            return _fixture("gh_sr7155_detail.html")

        with mock.patch.object(gh.http, "get_text", side_effect=fake):
            detail = gh.GhSource().detail(self._entry())
        self.assertTrue(detail.attachments)
        self.assertEqual(seen, [{"timeout": 20.0, "retries": 1}])

    def test_smaller_source_timeout_is_kept(self):
        seen: list[dict] = []

        def fake(url, *args, **kwargs):  # noqa: ANN002, ANN003
            seen.append(kwargs)
            return _fixture("gh_sr7155_detail.html")

        with mock.patch.object(gh.http, "get_text", side_effect=fake):
            gh.GhSource(timeout=8).detail(self._entry())
        self.assertEqual(seen[0]["timeout"], 8.0)

    def test_two_consecutive_failures_suspend_the_rest(self):
        calls: list[str] = []

        def fake(url, *args, **kwargs):  # noqa: ANN002, ANN003
            calls.append(url)
            raise gh.http.ApiError("요청이 실패했습니다(URLError)")

        source = gh.GhSource()
        with mock.patch.object(gh.http, "get_text", side_effect=fake):
            for _ in range(2):
                with self.assertRaises(gh.http.ApiError):
                    source.detail(self._entry())
            with self.assertRaises(gh.http.ApiError) as caught:
                source.detail(self._entry())
        self.assertTrue(source.detail_suspended)
        self.assertEqual(len(calls), 2)  # 세 번째는 요청하지 않는다
        self.assertIn("건너뜁니다", str(caught.exception))
        self.assertTrue(any("연속 실패" in note for note in source.notes))

    def test_success_resets_the_failure_count(self):
        state = {"fail": True}

        def fake(url, *args, **kwargs):  # noqa: ANN002, ANN003
            if state["fail"]:
                raise gh.http.ApiError("요청이 실패했습니다(URLError)")
            return _fixture("gh_sr7155_detail.html")

        source = gh.GhSource()
        with mock.patch.object(gh.http, "get_text", side_effect=fake):
            with self.assertRaises(gh.http.ApiError):
                source.detail(self._entry())
            state["fail"] = False
            source.detail(self._entry())
            state["fail"] = True
            with self.assertRaises(gh.http.ApiError):
                source.detail(self._entry())
        self.assertFalse(source.detail_suspended)


class Fix0102SqlTest(unittest.TestCase):
    """교정 SQL — 세 행의 바른 값·가드·content_html 문구·멱등."""

    def setUp(self) -> None:
        self.text = FIX_SQL.read_text(encoding="utf-8")

    def test_sql_targets_all_three_rows_and_correct_values(self):
        for needle in (
            "public.home_programs",
            # 1240 — 1순위+2·3순위 합친 기본 조건
            "lh:2015122300021240",
            "rent_min = 394370",
            "rent_max = 583430",
            "보증금 100만원~200만원 · 월 39만 4,370원~58만 3,430원",
            "39만 4,370원 ~ 58만 3,430원 (월)",
            "보증금 100만원~200만원 · 월 48만 2,920원~58만 3,430원",
            # 1246 — 80% 이하 기본 조건 (1/1 교정값 복원)
            "lh:2015122300021246",
            "deposit_min = 108778000",
            "deposit_max = 187372000",
            "rent_min = 181870",
            "rent_max = 307080",
            "보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원",
            "1억 877만 8,000원 ~ 1억 8,737만 2,000원",
            "18만 1,870원 ~ 30만 7,080원 (월)",
            "보증금 1,231만 6,000원~1억 8,737만 2,000원 · 월 18만 1,870원~52만 8,490원",
            # 1260 — 기본 보증금 60만원·월 169,000~324,000
            "lh:2015122300021260",
            "rent_min = 169000",
            "rent_max = 324000",
            "보증금 60만원 · 월 16만 9,000원~32만 4,000원",
            "16만 9,000원 ~ 32만 4,000원 (월)",
            "월 8만 1,500원~13만원",
            # content_html·guide
            "content_html = replace(",
            "{rent,monthly}",
            "{quick,amount}",
            "begin;",
            "commit;",
        ):
            self.assertIn(needle, self.text)

    def test_sql_has_pre_apply_select(self):
        self.assertIn("적용 전 확인(SELECT)", self.text)
        self.assertIn("WHERE id IN ('lh:2015122300021240', 'lh:2015122300021246', 'lh:2015122300021260')", self.text)

    def test_sql_is_idempotent_and_non_destructive(self):
        sql = "\n".join(line for line in self.text.splitlines() if not line.lstrip().startswith("--")).lower()
        for forbidden in ("delete ", "drop ", "truncate ", "alter table"):
            self.assertNotIn(forbidden, sql)
        # 아직 틀린 값일 때만 고친다
        self.assertIn("and (rent_min = 482920 or amount like '%48만 2,920원~58만 3,430원%')", sql)
        self.assertIn("and (deposit_min = 12316000 or rent_max = 528490)", sql)
        self.assertIn("and (rent_min = 81500 or rent_max = 130000)", sql)

    def test_sql_lives_in_tools_not_migrations(self):
        self.assertEqual(FIX_SQL.parent.name, "tools")


if __name__ == "__main__":
    unittest.main()
