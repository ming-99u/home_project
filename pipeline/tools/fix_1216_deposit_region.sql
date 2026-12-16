-- 2026-12-16 점검 — 이미 공개된 두 글의 임대보증금·지역·신청 방법 교정
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 CI 검사가 깨진다.
--   수집 코드(같은 PR)는 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 두 글은 여기서 고친다.
--
--   sh:314905  [청년형] 특화형 매입임대(백암복지재단 장학관, 서울)
--              보증금 1,000만원 → 300만원 (붙임 소개자료의 "원룸 평균 시세는 보증금 1,000만원 기준"이
--              임대보증금으로 잡혔다. 공고문 표는 전 호실 3,000,000원)
--              모집기간 없음 → 2026-12-15 ~ 2027-01-03 ("모집공고/서류접수 …" 라벨을 서류제출기간으로
--              오인해 기간이 통째로 비었다)
--              신청 방법 → 이메일 접수(baekamfd@naver.com) (이메일로만 받는다)
--   lh:2015122300021213  장애인 자립특화형 주택 여기가 6차(경기도 김포시)
--              보증금 50만원 → 793만원 (퇴거 시 "임대보증금의 일부인 50만원을 유보금으로 우선공제" 문장)
--              지역 전국 → 경기 김포시
--              신청 방법 → 우편 접수(서울시 양천구 목동로1길 24 사회복지법인 프리웰)
--              접수 시작일 없음 → 2026-12-23 (공고문 공급일정 "신청접수 2026.12.23.~ 2026.12.28.")
--
--   각 문장은 **아직 틀린 값일 때만** 고친다(where 절) — 그 사이 수집·가공이 값을 바로잡았다면
--   덮어쓰지 않는다. status 는 건드리지 않는다.

begin;

-- ── sh:314905 ────────────────────────────────────────────────────────────────
update public.home_programs
   set deposit_min = 3000000,
       deposit_max = 3000000,
       rent_min    = 308000,
       rent_max    = 659000,
       amount      = '보증금 300만원 · 월 30만 8,000~65만 9,000원'
 where id = 'sh:314905'
   and deposit_min = 10000000;

update public.home_programs
   set apply_start  = '2026-12-15',
       apply_end    = '2027-01-03',
       deadline     = '2027-01-03'
 where id = 'sh:314905'
   and apply_end is null;

update public.home_programs
   set apply_method = '이메일 접수 — baekamfd@naver.com'
 where id = 'sh:314905'
   and coalesce(apply_method, '') not like '이메일%';

-- ── lh:2015122300021213 ──────────────────────────────────────────────────────
update public.home_programs
   set deposit_min = 7930000,
       deposit_max = 7930000,
       rent_min    = 562220,
       rent_max    = 562710,
       amount      = '보증금 793만원 · 월 56만 2,220~2,710원'
 where id = 'lh:2015122300021213'
   and deposit_min = 500000;

update public.home_programs
   set region   = '경기',
       district = '김포시'
 where id = 'lh:2015122300021213'
   and region = '전국';

update public.home_programs
   set apply_method = '우편 접수 — 서울시 양천구 목동로1길 24 사회복지법인 프리웰'
 where id = 'lh:2015122300021213'
   and coalesce(apply_method, '') like 'LH청약플러스%';

update public.home_programs
   set apply_start = '2026-12-23'
 where id = 'lh:2015122300021213'
   and apply_start is null
   and apply_end = '2026-12-28';

commit;

-- 확인용 — 두 글의 지금 값
select id, region, district, deposit_min, deposit_max, rent_min, rent_max,
       apply_start, apply_end, apply_method, amount, status
  from public.home_programs
 where id in ('sh:314905', 'lh:2015122300021213')
 order by id;
