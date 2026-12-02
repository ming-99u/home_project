/**
 * 공공임대 입주자 선정 기준 — 화면이 쓰는 **기본값**.
 *
 * 원본은 `web/data/calc-rules.json`(eligibility)이고, 계산기 화면은 서버가 Supabase `home_calc_rules` 에서
 * 읽어 덮어쓴 규칙을 prop 으로 받는다(lib/calc-config.ts). 이 파일은 그 기본값을 이름 그대로 보여 주는 자리다.
 *
 * 값의 근거 (2026년 11월 공고)
 *  - LH 「서울가좌,휘경 행복주택 예비입주자 모집공고」(2026.11.30) — 행복주택 청년·신혼부부 소득/자산
 *  - LH 「나주용산1 영구임대주택 예비입주자 모집」(2026.11.30) — 영구임대 소득/자산
 *  - GH 「다산메트로3단지 국민임대주택 예비입주자 모집공고」(2026.11.13) — 국민임대 소득/자산
 *  - 위 공고의 도시근로자 월평균소득 표(2025년도 기준) — lib/rental-calc.ts
 *
 * 기준은 해마다(그리고 공고마다) 바뀐다. 새해 공고가 나오면 web/data/calc-rules.json 을 고치고
 * `home-data rules` 로 DB 에 넣으면 배포 없이 화면에 반영된다.
 */
import { DEFAULT_CALC_RULES } from "./calc-rules";

/** 이 표를 확인한 시점 — 화면 상단에 그대로 보여 준다 */
export const STANDARDS_AS_OF = DEFAULT_CALC_RULES.eligibility.asOf;

export const RULES = DEFAULT_CALC_RULES.eligibility.rules;

/** 계산기 아래에 그대로 노출하는 근거 */
export const STANDARD_SOURCES = DEFAULT_CALC_RULES.eligibility.sources;
