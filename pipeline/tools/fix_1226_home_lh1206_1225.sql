-- 2026-12-26 점검 — 공공임대모아(home_project) 공개 글 2건 교정 (lh:…1206 · lh:…1225)
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   같은 PR 의 수집·가공 코드(normalize.py `rent_from_unit_table`·`reconcile_schedule_with_notice`,
--   refine.py `_conversion_with_rate`)가 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 두 글은 여기서 고친다.
--
--   [lh:2015122300021206 — [광주전남지역본부] 신혼·신생아 매입임대주택Ⅰ 예비입주자 모집공고 (87호)]
--     · 최저 월세 137,260원 vs 원문 122,950원 — `rent_from_unit_table` 의 **80줄 상한**이 81~87호를 잘랐다.
--       86호(순천아름빌 202A) `6,517,000 | 122,950 | 6,517,000 | 175,290` 이 실제 최저 월세.
--       1~80호 최솟값이 정확히 137,260원(42호 샹떼빌 303)이라 라이브 값이 그대로 137,260 이 됐다.
--       → rent_min 122950 (rent_max 479480 · 보증금 5,291,000~13,349,000 은 그대로)
--       → amount '보증금 529만 1,000원~1,334만 9,000원 · 월 12만 2,950원~47만 9,480원'
--       → guide.rent.monthly '12만 2,950원 ~ 47만 9,480원 (월)' · guide.quick.amount 도 같은 금액으로
--       (같은 글 요약·FAQ 는 원래 122,950원이라 화면 안에서 금액이 서로 달랐다.)
--     · guide.rent.conversion '(증액 전환이율) 연 6%' — 원문에는 감액 전환이율 연 3.5% 도 있다
--       (① 증액 전환: 보증금 10만원 단위 증액, 전환이율 연 6%, 최대 60% / ② 감액 전환: 월임대료 납부·보증금 낮춤,
--        감액 전환이율 연 3.5%, 최대 90%). 예전 `_conversion_with_rate` 가 첫 일치 문구만 돌려 감액이 빠졌다.
--       → '증액 전환이율 연 6% · 감액 전환이율 연 3.5%' (증액 먼저 — 계산기 기본 모드, conversionRate 6 유지)
--
--   [lh:2015122300021225 — [전북지역본부] 2026년 4차 청년매입임대주택 예비입주자 모집공고]
--     · 서류 제출 종료일 2027.11.13 — LH 상세 표 오기(`서류접수기간 : 2027.01.11 ~ 2027.11.13`)인데
--       `reconcile_schedule_with_notice` 가 **시작일 2027-01-11 이 공고문에 있다는 이유로 항목 전체를 건너뛰었다**.
--       공고문은 `대상자 서류제출 | 1.11(월) ~ 1.13(수) (10:00~16:00)` (모집일정 표도 `1.11(월) ~ 1.13(수)`).
--       → guide.schedule.서류제출 '2027.01.11 ~ 2027.01.13' (extra.schedule 이 있으면 함께)
--
--   각 update 는 **아직 틀린 값일 때만** 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮지 않는다.

begin;

-- ── 1) lh:…1206 — 구조화 금액 + amount (최저 월세 137,260 → 122,950) ────────────────
update public.home_programs
   set deposit_min = 5291000,
       deposit_max = 13349000,
       rent_min = 122950,
       rent_max = 479480,
       amount = '보증금 529만 1,000원~1,334만 9,000원 · 월 12만 2,950원~47만 9,480원'
 where id = 'lh:2015122300021206'
   and (
     coalesce(rent_min, 0) = 137260
     or coalesce(rent_min, 0) = 0
     or coalesce(amount, '') like '%13만 7,260원%'
   );

-- ── 2) lh:…1206 — guide.rent.monthly · guide.quick.amount ──────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{rent,monthly}',
                 to_jsonb('12만 2,950원 ~ 47만 9,480원 (월)'::text),
                 true
               )
 where id = 'lh:2015122300021206'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and coalesce(guide -> 'rent' ->> 'monthly', '') <> '12만 2,950원 ~ 47만 9,480원 (월)'
   and (
     coalesce(guide -> 'rent' ->> 'monthly', '') like '%13만 7,260원%'
     or coalesce(guide -> 'rent' ->> 'monthly', '') like '%137,260%'
   );

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,amount}',
                 to_jsonb('보증금 529만 1,000원~1,334만 9,000원 · 월 12만 2,950원~47만 9,480원'::text),
                 true
               )
 where id = 'lh:2015122300021206'
   and jsonb_typeof(guide -> 'quick') = 'object'
   and coalesce(guide -> 'quick' ->> 'amount', '') <> '보증금 529만 1,000원~1,334만 9,000원 · 월 12만 2,950원~47만 9,480원'
   and (
     coalesce(guide -> 'quick' ->> 'amount', '') like '%13만 7,260원%'
     or coalesce(guide -> 'quick' ->> 'amount', '') like '%137,260%'
   );

-- ── 3) lh:…1206 — guide.rent.conversion (증액 6% + 감액 3.5%) ──────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{rent,conversion}',
                 to_jsonb('증액 전환이율 연 6% · 감액 전환이율 연 3.5%'::text),
                 true
               )
 where id = 'lh:2015122300021206'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and coalesce(guide -> 'rent' ->> 'conversion', '') <> '증액 전환이율 연 6% · 감액 전환이율 연 3.5%'
   and coalesce(guide -> 'rent' ->> 'conversion', '') not like '%3.5%%'
   and coalesce(guide -> 'rent' ->> 'conversion', '') like '%6%';

-- ── 4) lh:…1225 — guide.schedule.서류제출 (2027.11.13 → 2027.01.13) ────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{schedule,서류제출}',
                 to_jsonb('2027.01.11 ~ 2027.01.13'::text),
                 true
               )
 where id = 'lh:2015122300021225'
   and jsonb_typeof(guide -> 'schedule') = 'object'
   and coalesce(guide -> 'schedule' ->> '서류제출', '') <> '2027.01.11 ~ 2027.01.13'
   and coalesce(guide -> 'schedule' ->> '서류제출', '') like '2027.01.11%'
   and coalesce(guide -> 'schedule' ->> '서류제출', '') like '%2027.11.13%';

-- ── 5) lh:…1225 — extra.schedule.서류제출 (있으면 함께) ────────────────────────────
update public.home_programs
   set extra = jsonb_set(
                 extra,
                 '{schedule,서류제출}',
                 to_jsonb('2027.01.11 ~ 2027.01.13'::text),
                 true
               )
 where id = 'lh:2015122300021225'
   and jsonb_typeof(extra -> 'schedule') = 'object'
   and coalesce(extra -> 'schedule' ->> '서류제출', '') like '2027.01.11%'
   and coalesce(extra -> 'schedule' ->> '서류제출', '') like '%2027.11.13%';

commit;

-- 확인용 — 고친 두 글의 지금 값
--   기대(lh:…1206): deposit_min 5291000 · deposit_max 13349000 · rent_min 122950 · rent_max 479480
--                    amount '보증금 529만 1,000원~1,334만 9,000원 · 월 12만 2,950원~47만 9,480원'
--                    guide.rent.monthly '12만 2,950원 ~ 47만 9,480원 (월)'
--                    guide.quick.amount '보증금 529만 1,000원~1,334만 9,000원 · 월 12만 2,950원~47만 9,480원'
--                    guide.rent.conversion '증액 전환이율 연 6% · 감액 전환이율 연 3.5%'
--   기대(lh:…1225): guide.schedule.서류제출 '2027.01.11 ~ 2027.01.13'
select id, deposit_min, deposit_max, rent_min, rent_max, amount,
       guide -> 'rent' as rent,
       guide -> 'quick' ->> 'amount' as 요약금액,
       guide -> 'schedule' ->> '서류제출' as 서류제출
  from public.home_programs
 where id in ('lh:2015122300021206', 'lh:2015122300021225');
