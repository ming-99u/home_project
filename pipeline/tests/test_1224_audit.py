"""2026-12-24 점검 — 공공임대모아 파이프라인 회귀.

* `sh:315316`(2026년 3차 행복주택) 단지명 "차 행복주택" — 제목의 연도·회차 접두를 반쪽만 먹고
  백트래킹해 회차 꼬리를 캡처했다. 연도·회차를 떼고, 임대 유형 이름만 남으면 단지명 없음(빈 값).
  LH·GH `_complex_name` 도 같은 접두를 떼게 맞췄다.
* `신청방법` '우편 접수' 3건(sh:315316·lh:…1185·…1167) — 첨부 공고문에서 온라인 청약을 확인해도
  `apply_method(..., default="")` 가 빈 값을 돌려줘 게시판 본문에서 남은 '우편 접수'가 그대로였다.
  · SH: 온라인 청약 확인 시 `ONLINE_APPLY_METHOD` 반환
  · LH: '등기우편 접수만 가능'(서류 제출)을 우편 신청으로 읽지 않게 `(?<!등기)` + 온라인 기본값
* `krw_text` — 만원 아래 나머지를 버려 '월 11만원~90만원'이 됐다. 나머지가 있으면 '11만 9,000원'.
* 교정 SQL:`pipeline/tools/fix_1224_home_data.sql` (같은 내용이 `_pr1224_work/fix_1224_home.sql` 에도 있다).

원문 조각은 실제 공고문(첨부)에서 그대로 잘라 왔다.
"""

from __future__ import annotations

import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "src"))

from home_data import pipeline  # noqa: E402
from home_data.models import NormalizedProgram  # noqa: E402
from home_data.sources import gh, lh, sh  # noqa: E402
from home_data.sources.base import fill_amount, krw_text  # noqa: E402

ROOT = pathlib.Path(__file__).resolve().parents[1]
FIX_SQL = ROOT / "tools" / "fix_1224_home_data.sql"

# ── sh:315316 실제 공고문 발췌 ────────────────────────────────────────────
SH_315316_APPLY = "\n".join(
    [
        "□ 행복주택 청약 접수는 인터넷 청약시스템(www.i-sh.co.kr/app)으로 받습니다. 다만, 인터넷 접수가",
        "어려우신 정보취약계층에 한하여 방문청약 접수를 시행합니다.",
        "서류심사 대상자 서류제출 (우편접수) ‘27. 2. 1.(월) ~ ‘27. 2. 3.(수) 등기우편(2.3. 소인까지)",
    ]
)

# ── lh:2015122300021185 실제 공고문 발췌 ───────────────────────────────────
LH_1185_APPLY = "\n".join(
    [
        "• 상기 행복주택의 청약접수는 LH청약플러스 홈페이지(https://apply.lh.or.kr) 또는 모바일(LH청약",
        "플러스)로 받습니다. 다만, 장애인 등 인터넷 접수가 어려우신 분에 한하여 현장(LH 원주권주거복지지사)에서",
        "인터넷 접수를 도와드립니다.",
        "LH청약플러스 (apply.lh.or.kr) ↓ 청약 ↓ 청약결과확인 ↓ “서류제출대상자명단”",
        "인터넷 및 등기우편 접수만 가능 ‘27. 01. 15.(금) 09:00 ~ ‘27.01.21.(목) 17:00",
    ]
)

# ── lh:2015122300021167 실제 공고문 발췌 ───────────────────────────────────
LH_1167_APPLY = "\n".join(
    [
        "▪ 고객의 신청 편의를 위하여 인터넷 및 모바일 신청 제도를 운영하고 있습니다. 현장에 방문하여 신청하는",
        "경우 장시간 대기와 혼잡에 따른 불편함이 있으니, 가정 또는 직장에서 인터넷이나 모바일로 편안하게",
        "신청하여 주시기 바랍니다.",
        "② LH 인터넷청약시스템 접속 한국토지주택공사(LH) 청약플러스(https://apply.lh.or.kr) 인증서로그인",
    ]
)


class ComplexNameRoundPrefixTest(unittest.TestCase):
    """제목 앞 연도·회차(`2026년 3차 `)는 단지명이 아니다 (sh:315316 "차 행복주택")."""

    def test_sh_315316_round_prefix_is_dropped(self):
        self.assertEqual(sh._complex_name("2026년 3차 행복주택 입주자 모집공고(2026.12.23. 공고)"), "")
        self.assertEqual(sh._complex_name("2026년 3차행복주택 입주자 모집공고"), "")
        self.assertEqual(sh._complex_name("2026-3차 행복주택"), "")
        self.assertEqual(sh._complex_name("2026년 제1차 청년안심주택 입주자 모집"), "")
        self.assertEqual(sh._complex_name("2025년 4차 매입임대주택 입주자 모집 공고"), "")
        self.assertEqual(sh._complex_name("제52차 장기전세주택 입주자 모집 공고"), "")
        self.assertEqual(sh._complex_name("3차 행복주택"), "")

    def test_sh_real_complex_name_still_kept(self):
        self.assertEqual(
            sh._complex_name("서울가좌,휘경 행복주택 예비입주자 모집공고(2026.11.30)"), "서울가좌,휘경 행복주택"
        )
        self.assertEqual(
            sh._complex_name("2026년 1차 서울가좌 행복주택 입주자 모집"), "서울가좌 행복주택"
        )

    def test_lh_and_gh_drop_round_prefix(self):
        for module in (lh, gh):
            self.assertEqual(module._complex_name("2026년 3차 행복주택 입주자 모집공고"), "")
            self.assertEqual(module._complex_name("안양냉천 경기행복주택 입주자 모집 공고"), "안양냉천 경기행복주택")
        # 정정공고 표시가 붙은 기존 단지명은 그대로
        self.assertEqual(
            lh._complex_name("[정정공고]대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대(매입형)주택 입주자격완화 예비입주자모집"),
            "대전광역시 유성구(유성타워)·대덕구(주은반석) 국민임대",
        )


class ApplyMethodOnlineEvidenceTest(unittest.TestCase):
    """첨부 공고문에서 온라인 청약을 확인하면 빈 값 대신 온라인 문구를 돌려줘 저장된 '우편 접수'를 덮는다."""

    def test_sh_315316_online_attachment_returns_online_phrase(self):
        self.assertEqual(sh.apply_method(SH_315316_APPLY, default=""), sh.ONLINE_APPLY_METHOD)
        # 기본값을 주면 기존 기본 문구 그대로 (to_program 경로 유지)
        self.assertEqual(sh.apply_method(SH_315316_APPLY), sh.DEFAULT_APPLY_METHOD)
        # 우편접수만 인정 공고는 여전히 우편 접수
        self.assertEqual(sh.apply_method("인터넷 청약 불가, 우편접수만 가능합니다"), "우편 접수")
        # 현장만 있는 공고는 현장 접수
        self.assertEqual(sh.apply_method("현장 접수 : 1층 관리사무소"), "현장 접수")
        # 근거가 없으면 빈 값 그대로
        self.assertEqual(sh.apply_method("아무 내용", default=""), "")

    def test_lh_1185_registered_mail_for_documents_is_not_application(self):
        # "인터넷 및 등기우편 접수만 가능"은 서류 제출 안내 — 신청 방법은 LH청약플러스
        self.assertEqual(lh.apply_method(LH_1185_APPLY, default=""), lh.DEFAULT_APPLY_METHOD)
        self.assertEqual(lh.apply_method("인터넷 및 등기우편 접수만 가능", default=""), "")
        self.assertEqual(lh.apply_method("등기 우편 접수만 가능", default=""), "")
        # 진짜 우편 신청만 가능한 공고는 그대로
        self.assertTrue(lh.apply_method("입주 신청은 우편접수만 가능합니다.", default="").startswith("우편 접수"))

    def test_lh_1167_internet_mobile_application_is_online(self):
        self.assertEqual(lh.apply_method(LH_1167_APPLY, default=""), lh.DEFAULT_APPLY_METHOD)
        # 서류 제출 안내의 '인터넷 접수'만으로는 온라인으로 바꾸지 않는다
        doc_only = "ㅇ 서류제출 방법 : ①인터넷 접수 ②방문접수 ③등기우편 접수"
        self.assertEqual(lh.apply_method(doc_only, default=""), "")

    def test_refresh_money_overwrites_stale_postal(self):
        program = NormalizedProgram(
            source="sh",
            source_id="315316",
            name="2026년 3차 행복주택 입주자 모집공고(2026.12.23. 공고)",
            apply_method="우편 접수",
            attachment_text=SH_315316_APPLY,
        )
        pipeline._refresh_money(program)
        self.assertEqual(program.apply_method, sh.ONLINE_APPLY_METHOD)

    def test_attachment_fields_overwrites_stale_postal(self):
        row = {
            "source": "lh",
            "name": "원주태장8 행복주택 예비입주자 모집",
            "target": "대학생, 청년, 무주택세대구성원",
            "apply_method": "우편 접수",
            "attachment_text": LH_1185_APPLY,
        }
        self.assertEqual(pipeline.attachment_fields(row).get("apply_method"), lh.DEFAULT_APPLY_METHOD)


class KrwTextRemainderTest(unittest.TestCase):
    """만원 아래 나머지를 버리지 않는다 — '11만원~90만원' 절사 수정."""

    def test_remainder_is_kept(self):
        self.assertEqual(krw_text(119_000), "11만 9,000원")
        self.assertEqual(krw_text(904_000), "90만 4,000원")
        self.assertEqual(krw_text(372_300), "37만 2,300원")
        self.assertEqual(krw_text(442_000), "44만 2,000원")
        self.assertEqual(krw_text(98_680), "9만 8,680원")
        self.assertEqual(krw_text(517_810), "51만 7,810원")
        self.assertEqual(krw_text(231_000), "23만 1,000원")
        self.assertEqual(krw_text(443_000), "44만 3,000원")

    def test_round_values_and_eok_unchanged(self):
        self.assertEqual(krw_text(150_000), "15만원")
        self.assertEqual(krw_text(28_560_000), "2,856만원")
        self.assertEqual(krw_text(231_200_000), "2억 3,120만원")
        self.assertEqual(krw_text(100_800_000), "1억 80만원")
        self.assertEqual(krw_text(100_000_000), "1억원")
        self.assertEqual(krw_text(9_000), "9,000원")
        self.assertEqual(krw_text(0), "")

    def test_amount_lines(self):
        self.assertEqual(
            fill_amount((28_560_000, 231_200_000), (119_000, 904_000)),
            "보증금 2,856만원~2억 3,120만원 · 월 11만 9,000원~90만 4,000원",
        )
        self.assertEqual(
            fill_amount((87_600_000, 104_000_000), (372_300, 442_000)),
            "보증금 8,760만원~1억 400만원 · 월 37만 2,300원~44만 2,000원",
        )
        self.assertEqual(
            fill_amount((1_000_000, 2_000_000), (98_680, 517_810)),
            "보증금 100만원~200만원 · 월 9만 8,680원~51만 7,810원",
        )


class FixSqlTest(unittest.TestCase):
    """교정 SQL 이 여섯 행의 지정한 컬럼을 멱등 조건과 함께 담는다."""

    def test_sql_targets_real_rows_and_columns(self):
        sql = FIX_SQL.read_text(encoding="utf-8")
        for needle in (
            "sh:315316",
            "complex_name = '서울 18개 자치구 44개 단지'",
            "apply_method = 'SH 인터넷청약시스템(www.i-sh.co.kr/app) 온라인 접수'",
            "amount = '보증금 2,856만원~2억 3,120만원 · 월 11만 9,000원~90만 4,000원'",
            "lh:2015122300021185",
            "lh:2015122300021167",
            "LH청약플러스 온라인 접수(또는 모바일 앱)",
            "lh:2015122300021234",
            "rent_min = 98680",
            "rent_max = 517810",
            "lh:2015122300021235",
            "rent_min = 231000",
            "rent_max = 443000",
            "lh:2015122300021238",
            "amount = '보증금 8,760만원~1억 400만원 · 월 37만 2,300원~44만 2,000원'",
            "begin;",
            "commit;",
        ):
            self.assertIn(needle, sql)


if __name__ == "__main__":
    unittest.main()
