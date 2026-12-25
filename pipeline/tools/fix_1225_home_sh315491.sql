-- 2026-12-25 점검 — sh:315491(2026년 제2차 일반주택형 미리내집 · 신혼·신생아 매입임대Ⅱ) 금액 오추출 교정
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   같은 PR 의 수집·가공 코드(normalize.py `sh_detail_table`·`rent_from_unit_table`, refine.py `_conversion_with_rate`)가
--   앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 이 글은 여기서 고친다.
--
--   [무엇이 틀렸나]
--     · SH '상세' 공급주택목록 8열 표 — 한 행이 [60% 기본, 60% 전세형 상한(천원), 70% 기본, 70% 전세형 상한(천원)]:
--         `37 구로구 아이유하임 3A … 83,520,000 860,700 206,850 172,100 97,440,000 1,004,100 241,310 200,800`
--       money_table 이 이 8열 표를 못 읽어 마지막 그물 rent_from_unit_table 이 모든 숫자를 보증금 후보로 세었고,
--       70% 월세 1,004,100 을 보증금으로, 천원 보증금 241,310 을 월세로 짝지었다.
--       (PDF 글자 추출의 `37 ,620,000` 처럼 쉼표 앞 공백도 숫자를 37배 작게 읽고 있었다.)
--     · 이 값이 amount·임대조건 블록·JSON-LD Offer.price(241,310)·additionalProperty·계산기 딥링크
--       (`?deposit=1004100&monthly=241310`, rate 없음)·/api/programs·llms.txt 까지 퍼졌다.
--     · guide.rent.conversion 은 "전환이율"만 읽던 정규식이 SH 의 "전환요율"(연 6.7%/2.5%)을 못 읽어
--       재계약 안내 문장 토막("…전환이율, 하한")이었고, guide.rent.note 는 목차 줄("임대기간 및 임대조건 ........ 12")이었다.
--
--   [실제 값 — 원문 표 60%·70% 기본열]
--     · 보증금 37,620,000(도봉구 연자리 5A 0203) ~ 107,730,000(강서구 스타힐스 2A 0603)
--     · 월세   387,600(같은 최저 호)            ~ 1,110,200(같은 최고 호)
--     · JSON-LD Offer.price·additionalProperty 와 계산기 딥링크(rate=2.5)는 아래 칸에서 파생된다 —
--       컬럼·guide.rent.conversion 만 고치면 함께 맞는다.
--
--   각 update 는 **아직 틀린 값일 때만** 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮어쓰지 않는다.

begin;

-- ── 1) 구조화 금액 칸 + amount — 화면·API·JSON-LD·계산기 딥링크의 근본 값 ──────────
update public.home_programs
   set deposit_min = 37620000,
       deposit_max = 107730000,
       rent_min = 387600,
       rent_max = 1110200,
       amount = '보증금 3,762만원~1억 773만원 · 월 38만 7,600원~111만 200원'
 where id = 'sh:315491'
   and (
     coalesce(deposit_min, 0) = 1004100
     or coalesce(rent_min, 0) = 241310
     or coalesce(amount, '') like '%100만 4,100원%'
     or coalesce(amount, '') like '%24만 1,310원%'
   );

-- ── 2) guide.rent.deposit — 키가 있고 오염된 값일 때만 ─────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{rent,deposit}',
                 to_jsonb('3,762만원 ~ 1억 773만원'::text),
                 true
               )
 where id = 'sh:315491'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and coalesce(guide -> 'rent' ->> 'deposit', '') <> '3,762만원 ~ 1억 773만원'
   and (
     coalesce(guide -> 'rent' ->> 'deposit', '') like '%1,004%'
     or coalesce(guide -> 'rent' ->> 'deposit', '') like '%100만%'
   );

-- ── 3) guide.rent.monthly ──────────────────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{rent,monthly}',
                 to_jsonb('38만 7,600원 ~ 111만 200원 (월)'::text),
                 true
               )
 where id = 'sh:315491'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and coalesce(guide -> 'rent' ->> 'monthly', '') <> '38만 7,600원 ~ 111만 200원 (월)'
   and (
     coalesce(guide -> 'rent' ->> 'monthly', '') like '%24만 1,310원%'
     or coalesce(guide -> 'rent' ->> 'monthly', '') like '%241,310%'
   );

-- ── 4) guide.rent.conversion — 방향별 전환요율(보증금→월세 2.5% · 월세→보증금 6.7%) ──
--   계산기 기본 모드(toMonthly · 보증금 올리고 월세 낮추기)가 보증금→월세 이율(2.5%)을 읽는다.
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{rent,conversion}',
                 to_jsonb('보증금을 월임대료로 전환 시 전환요율 연 2.5% · 월임대료를 보증금으로 전환 시 전환요율 연 6.7%'::text),
                 true
               )
 where id = 'sh:315491'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and (
     coalesce(guide -> 'rent' ->> 'conversion', '') like '%하한%'
     or coalesce(guide -> 'rent' ->> 'conversion', '') not like '%2.5%%'
     or coalesce(guide -> 'rent' ->> 'conversion', '') not like '%6.7%%'
   );

-- ── 5) guide.rent.note — 목차 조각(`임대기간 및 임대조건 ........ 12`)이면 지운다 ─────
update public.home_programs
   set guide = guide #- '{rent,note}'
 where id = 'sh:315491'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and guide -> 'rent' ? 'note'
   and (
     coalesce(guide -> 'rent' ->> 'note', '') like '%........%'
     or coalesce(guide -> 'rent' ->> 'note', '') like '%임대기간 및 임대조건%'
   );

commit;

-- 확인용 — 고친 글의 지금 값
--   기대: deposit_min 37620000 · deposit_max 107730000 · rent_min 387600 · rent_max 1110200
--         amount '보증금 3,762만원~1억 773만원 · 월 38만 7,600원~111만 200원'
--         guide.rent.conversion '보증금을 월임대료로 전환 시 전환요율 연 2.5% · 월임대료를 보증금으로 전환 시 전환요율 연 6.7%'
--         guide.rent.note 없음
select id, deposit_min, deposit_max, rent_min, rent_max, amount,
       guide -> 'rent' as rent
  from public.home_programs
 where id = 'sh:315491';
