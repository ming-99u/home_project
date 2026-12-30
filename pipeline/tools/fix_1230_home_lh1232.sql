-- 2026-12-30 점검 — 공공임대모아(home_project) lh:2015122300021232 모집 일정 교정
--   (문산당동1단지 50년 공공임대주택 예비입주자 모집 · 2026.12.29. 공고)
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   스키마 마이그레이션이 아니라 **데이터 한 번 교정**이다(pipeline/tools/ 규칙).
--   같은 PR 의 수집 코드(sources/lh.py — `_starts_after_announcement`)가 앞으로 들어오는 글을 바로잡고,
--   이미 라이브에 올라간 이 글은 여기서 고친다.
--
--   지금 라이브 값: 모집 일정 표에 `계약 기간 2027.03.16 ~ 2028.03.15`.
--   실제로는 LH 상세의 **임대차 계약기간**이다 — 당첨자발표(2027.03.15) 다음 날부터 1년이고
--   공고문에는 당첨발표만 있으며, 이 단지는 50년 공공임대(1년 단위 갱신)라 모집 일정의 계약 체결이 아니다.
--   그대로 두면 "계약이 1년짜리"로 읽힌다.
--
--   · extra.schedule.계약  → 지운다(모집 일정에서 뺀다)
--   · guide.schedule.계약  → 지운다(상세 화면 '모집 일정' 표가 이 값을 그린다)
--   · extra.supply.임대차계약기간 → 값은 버리지 않고 여기로 옮긴다(수집 코드와 같은 자리)
--   각 update 는 **아직 그 값일 때만** 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮지 않는다.

begin;

-- ── 1) extra.schedule.계약 — 임대차 기간이면 모집 일정에서 뺀다 ─────────────────────────
update public.home_programs
   set extra = extra #- '{schedule,계약}'
 where id = 'lh:2015122300021232'
   and jsonb_typeof(extra -> 'schedule') = 'object'
   and coalesce(extra -> 'schedule' ->> '계약', '') = '2027.03.16 ~ 2028.03.15';

-- ── 2) guide.schedule.계약 — 화면의 모집 일정 표 ────────────────────────────────────────
update public.home_programs
   set guide = guide #- '{schedule,계약}'
 where id = 'lh:2015122300021232'
   and jsonb_typeof(guide -> 'schedule') = 'object'
   and coalesce(guide -> 'schedule' ->> '계약', '') = '2027.03.16 ~ 2028.03.15';

-- ── 3) extra.supply.임대차계약기간 — 지운 값을 남겨 둔다(없을 때만) ─────────────────────
update public.home_programs
   set extra = jsonb_set(
                 coalesce(extra, '{}'::jsonb),
                 '{supply}',
                 coalesce(extra -> 'supply', '{}'::jsonb)
                   || jsonb_build_object('임대차계약기간', '2027.03.16 ~ 2028.03.15'),
                 true
               )
 where id = 'lh:2015122300021232'
   and (extra is null or extra -> 'supply' is null or extra -> 'supply' ->> '임대차계약기간' is null);

commit;
