-- 2026-12-21 점검 — 이미 공개된 세 글(lh:…1150 · lh:…1105 · gh:930)의 월세·지원대상·신청방법·일정·위치 교정
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   수집·가공 코드(같은 PR)는 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 글은 여기서 고친다.
--
--   [전환 예시 월세 — lh:2015122300021150 구리시 기숙사형 청년주택]
--     공고문 임대조건은 보증금 60만원, 월세는 "시중 시세 40% 수준(주택별 별도)"(xl 파일 첨부)다.
--     같은 공고문의 전환 **예시** 문장 "임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소"의
--     15,000원이 월세 칸에 굳어 상세 '월임대료 1만원'·JSON-LD 15000·계산기 딥링크 monthly=15000 으로 나갔다.
--     월세 칸을 비우고 금액 한 줄·해설에 남은 예시 월세를 지운다. 일정 '접수'에 서류제출대상자 발표일
--     (2026.12.24)이 들어 있으면 실제 접수기간(2026.12.21 ~ 2026.12.23)으로 맞춘다.
--
--   [기계 칸 — lh:2015122300021105 서울 고령자 매입임대]
--     · 지원대상이 '청년, 한부모가족, 고령자, 일반, 무주택세대구성원'으로 붙었다 — 이 공고는
--       65세 이상 고령자만 대상이다(공고문·해설은 정확). '청년·한부모가족·일반'은 오태깅.
--     · 신청방법이 LH청약플러스 온라인 접수로 나갔다 — 실제는 주민등록지 행정복지센터 방문 접수만.
--     · 단지 위치가 '강동구 10 서울시 강동구 소재'(모집지역 표 첫 줄)로 나갔다 — 실제 강동 10·금천 10·은평 90.
--     · 기계 일정에 자리표시 날짜 9999.01.01 이 남아 있다 — 걷어 내고 접수 기간을 채운다.
--
--   [기계 칸 — gh:930 힐스테이트 구리역 장기전세 정정공고]
--     · 지원대상이 '고령자, 무주택세대구성원'으로 붙었다 — 장기전세 일반공급(단독세대주 포함)이라
--       대상은 무주택세대구성원이다. '고령자'는 현장접수 편의 대상(65세 이상)에서 온 태그다.
--     · 신청방법이 'GH청약센터 온라인 접수 또는 현장 접수'였다 — 실제는 GH주택청약센터 PC 접수만
--       (모바일 불가)이고, 현장 접수는 고령자·장애인 사전 예약자에 한한다.
--     · 모집 일정의 현장 접수가 상세 표의 12.21~24 였다 — 공고문의 현장접수 예약기간은 12.16~17 이다.

begin;

-- ── 1) lh:…1150 — 전환 예시 월세 15,000원 제거·금액 한 줄·접수 일정 ────────────────
update public.home_programs
   set rent_min = null,
       rent_max = null,
       amount = '보증금 60만원',
       guide = case
                 when guide is null then guide
                 else guide #- '{rent,monthly}'
               end
 where id = 'lh:2015122300021150'
   and (coalesce(rent_min, 0) = 15000 or coalesce(rent_max, 0) = 15000);

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{schedule,접수}',
                 to_jsonb('2026.12.21 ~ 2026.12.23'::text),
                 true
               )
 where id = 'lh:2015122300021150'
   and guide -> 'schedule' is not null
   and coalesce(guide -> 'schedule' ->> '접수', '') <> '2026.12.21 ~ 2026.12.23';

update public.home_programs
   set extra = jsonb_set(
                 extra,
                 '{schedule,접수}',
                 to_jsonb('2026.12.21 ~ 2026.12.23'::text),
                 true
               )
 where id = 'lh:2015122300021150'
   and extra -> 'schedule' is not null
   and coalesce(extra -> 'schedule' ->> '접수', '') <> '2026.12.21 ~ 2026.12.23';

-- ── 2) lh:…1105 — 고령자 대상·현장 접수·세 자치구 위치·9999 일정 제거 ────────────────
update public.home_programs
   set target = '고령자, 무주택세대구성원',
       apply_method = '현장 접수 — 주민등록지 행정복지센터'
 where id = 'lh:2015122300021105'
   and (
         coalesce(target, '') <> '고령자, 무주택세대구성원'
         or coalesce(apply_method, '') <> '현장 접수 — 주민등록지 행정복지센터'
       );

update public.home_programs
   set guide = jsonb_set(
                 coalesce(guide, '{}'::jsonb),
                 '{location}',
                 to_jsonb('강동구·금천구·은평구'::text),
                 true
               )
 where id = 'lh:2015122300021105'
   and coalesce(guide ->> 'location', '') <> '강동구·금천구·은평구';

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{schedule}',
                 (
                   select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
                     from jsonb_each_text(coalesce(guide -> 'schedule', '{}'::jsonb)) as t(key, value)
                    where position('9999' in value) = 0
                 ) || jsonb_build_object('접수', '2026.12.21 ~ 2026.12.23'),
                 true
               )
 where id = 'lh:2015122300021105'
   and guide ? 'schedule';

update public.home_programs
   set extra = jsonb_set(
                 extra,
                 '{schedule}',
                 (
                   select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
                     from jsonb_each_text(coalesce(extra -> 'schedule', '{}'::jsonb)) as t(key, value)
                    where position('9999' in value) = 0
                 ) || jsonb_build_object('접수', '2026.12.21 ~ 2026.12.23'),
                 true
               )
 where id = 'lh:2015122300021105'
   and extra ? 'schedule';

-- ── 3) gh:930 — 무주택세대구성원·PC 접수(현장 사전예약)·현장접수 12.16~17 ────────────
update public.home_programs
   set target = '무주택세대구성원',
       apply_method = 'GH주택청약센터 PC 접수(현장은 사전예약)'
 where id = 'gh:930'
   and (
         coalesce(target, '') <> '무주택세대구성원'
         or coalesce(apply_method, '') <> 'GH주택청약센터 PC 접수(현장은 사전예약)'
       );

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{schedule,현장접수}',
                 to_jsonb('2026.12.16 ~ 2026.12.17 (사전예약)'::text),
                 true
               )
 where id = 'gh:930'
   and guide -> 'schedule' ? '현장접수'
   and coalesce(guide -> 'schedule' ->> '현장접수', '') <> '2026.12.16 ~ 2026.12.17 (사전예약)';

update public.home_programs
   set extra = jsonb_set(
                 extra,
                 '{schedule,현장접수}',
                 to_jsonb('2026.12.16 ~ 2026.12.17 (사전예약)'::text),
                 true
               )
 where id = 'gh:930'
   and extra -> 'schedule' ? '현장접수'
   and coalesce(extra -> 'schedule' ->> '현장접수', '') <> '2026.12.16 ~ 2026.12.17 (사전예약)';

commit;

-- 확인용 — 고친 글의 지금 값
select id, status, target, apply_method,
       deposit_min, deposit_max, rent_min, rent_max, amount,
       guide ->> 'location' as guide_location,
       guide -> 'rent' ->> 'monthly' as guide_rent_monthly,
       guide -> 'schedule' ->> '접수' as guide_접수,
       guide -> 'schedule' ->> '현장접수' as guide_현장접수,
       guide -> 'schedule' ->> '당첨자발표' as guide_당첨자발표,
       extra -> 'schedule' ->> '접수' as extra_접수,
       extra -> 'schedule' ->> '현장접수' as extra_현장접수
  from public.home_programs
 where id in ('lh:2015122300021150', 'lh:2015122300021105', 'gh:930')
 order by id;
