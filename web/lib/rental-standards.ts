/**
 * 2026년 공공임대 입주자 선정 기준 — 계산기(자격 체크)가 쓰는 표.
 *
 * 값은 **실제 2026년 11월 공고문에서 확인한 것**만 넣었다. 공고마다 세부 기준이 다르므로
 * 화면에는 "참고용"이라는 안내와 함께, 근거 공고를 밝힌다.
 *
 * 확인한 공고
 *  - LH 「서울가좌,휘경 행복주택 예비입주자 모집공고」(2026.11.30) — 행복주택 청년·신혼부부 소득/자산
 *  - LH 「나주용산1 영구임대주택 예비입주자 모집」(2026.11.30) — 영구임대 소득/자산
 *  - GH 「다산메트로3단지 국민임대주택 예비입주자 모집공고」(2026.11.13) — 국민임대 소득/자산
 *  - 위 공고의 도시근로자 월평균소득 표(2025년도 기준) — lib/rental-calc.ts
 *
 * 기준은 해마다(그리고 공고마다) 바뀐다. 새해 공고가 나오면 이 파일의 값과 `asOf` 를 함께 고친다.
 */
import type { EligibilityRule } from "./rental-calc";

/** 이 표를 확인한 시점 — 화면 하단에 그대로 보여 준다 */
export const STANDARDS_AS_OF = "2026년 11월 공고 기준";

export const RULES: EligibilityRule[] = [
  {
    label: "행복주택 · 청년",
    note: "만 19~39세 청년(대학생·사회초년생 포함). 1인 가구 기준입니다.",
    incomePercent: { default: 100, byHousehold: { 1: 120, 2: 110 } },
    assetLimit: 251_000_000,
    vehicleLimit: 45_420_000,
    requirement: "무주택자, 혼인 중이 아닐 것",
  },
  {
    label: "행복주택 · 신혼부부",
    note: "혼인 7년 이내이거나 6세 이하 자녀가 있는 부부.",
    incomePercent: { default: 100, byHousehold: { 1: 110, 2: 110 } },
    assetLimit: 345_000_000,
    vehicleLimit: 45_420_000,
    requirement: "무주택세대구성원",
  },
  {
    label: "국민임대",
    note: "무주택세대구성원. 청약통장 순위로 당첨자를 정합니다.",
    incomePercent: { default: 70, byHousehold: { 1: 90, 2: 80 } },
    assetLimit: 345_000_000,
    vehicleLimit: 45_420_000,
    requirement: "청약통장 가입·납입 실적",
  },
  {
    label: "영구임대",
    note: "수급자·차상위·국가유공자·한부모 등 대상자 요건이 따로 있습니다.",
    incomePercent: { default: 70, byHousehold: { 1: 90, 2: 80 } },
    assetLimit: 245_000_000,
    vehicleLimit: 45_420_000,
    requirement: "생계·의료급여 수급자 등 별도 자격",
  },
];

/** 계산기 아래에 그대로 노출하는 근거 */
export const STANDARD_SOURCES = [
  {
    label: "LH 서울가좌·휘경 행복주택 모집공고(2026.11.30)",
    url: "https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancList.do?mi=1026",
  },
  {
    label: "GH 다산메트로3단지 국민임대 모집공고(2026.11.13)",
    url: "https://apply.gh.or.kr/sb/sr/sr7150/selectPbancRentHouseList.do",
  },
  {
    label: "SH 주택임대 공고(2026.11.30)",
    url: "https://www.i-sh.co.kr/main/lay2/program/S1T294C297/www/brd/m_247/list.do",
  },
];
