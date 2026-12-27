-- 2026-12-27 점검 — 공공임대모아(home_project) 공개 글 1건 교정 (lh:…1226)
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   같은 PR 의 수집·가공 코드(normalize.py `rent_from_unit_table`·`_ROW_MONEY`)가 앞으로 들어오는 글을
--   바로잡고, 이미 라이브에 올라간 이 글은 여기서 고친다.
--
--   [lh:2015122300021226 — [전북지역본부] 2026년 4차 신혼·신생아 매입임대주택Ⅰ 예비입주자 모집공고 (109호)]
--     · 지원금액 '보증금 549만원~4,458만 2,000원 · 월 10만 6,830원~29만 2,500원' — 라이브 금액 칸·JSON-LD·
--       계산기 딥링크(?deposit=5490000&monthly=106830)가 모두 이 값이었다. 같은 글의 요약·FAQ 는 원래
--       "보증금 401만 8,000원~981만원 · 월 6만 6,590원~21만 1,230원"(수급자 30%), "월 10만 1,800원~29만 6,120원"(40%)
--       이라 화면 안에서 금액이 서로 달랐다.
--     · 원인: 첨부 주택내역 표의 5~68호(전주 효자도담하우스 64호)가 `임대조건 산정중(추후 안내예정)` 인데,
--       면적이 소수로 풀린 `59.688000000000002`·`17.9024`·`77.590400000000002` 의 소수 조각
--       (`688000000000002`·`9024`·`590400000000002`)을 `_ROW_MONEY` 가 금액으로 세었다.
--       유효한 (보증금, 월세) 쌍이 0 이라 `if deposits and amounts: break` 로 표를 닫아, 1~4호만 반영됐다.
--       69호(정민사랑 302호)부터 다시 금액이 있는 109호까지 읽지 못했다.
--     · 실제 값 — 금액이 있는 1~4호·69~109호(109호 중 64호는 산정중이라 제외) 기준:
--         보증금 4,018,000(전주시 덕진구 인후2길 12-17 해마루A 401호) ~ 47,212,000(최대전환)
--         월세   66,590 ~ 296,120(최대전환)
--       — 수급자 30% 최저 4,018,000 / 66,590 · 최대전환 포함 최고 47,212,000 / 296,120.
--       → deposit_min 4018000 · deposit_max 47212000 · rent_min 66590 · rent_max 296120
--       → amount '보증금 401만 8,000원~4,721만 2,000원 · 월 6만 6,590원~29만 6,120원'
--       → guide.rent.deposit '401만 8,000원 ~ 4,721만 2,000원'
--       → guide.rent.monthly '6만 6,590원 ~ 29만 6,120원 (월)' · guide.quick.amount 도 같은 금액으로
--       (JSON-LD Offer.price·additionalProperty 와 계산기 딥링크는 아래 구조화 칸에서 파생된다.)
--
--   각 update 는 **아직 틀린 값일 때만** 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮지 않는다.

begin;

-- ── 1) lh:…1226 — 구조화 금액 + amount (549만원 / 10만 6,830원 → 401만 8,000원 / 6만 6,590원) ──
update public.home_programs
   set deposit_min = 4018000,
       deposit_max = 47212000,
       rent_min = 66590,
       rent_max = 296120,
       amount = '보증금 401만 8,000원~4,721만 2,000원 · 월 6만 6,590원~29만 6,120원'
 where id = 'lh:2015122300021226'
   and (
     coalesce(deposit_min, 0) = 5490000
     or coalesce(rent_min, 0) = 106830
     or coalesce(amount, '') like '%549만원%'
     or coalesce(amount, '') like '%10만 6,830원%'
   );

-- ── 2) lh:…1226 — guide.rent.deposit ─────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{rent,deposit}',
                 to_jsonb('401만 8,000원 ~ 4,721만 2,000원'::text),
                 true
               )
 where id = 'lh:2015122300021226'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and coalesce(guide -> 'rent' ->> 'deposit', '') <> '401만 8,000원 ~ 4,721만 2,000원'
   and (
     coalesce(guide -> 'rent' ->> 'deposit', '') like '%549만%'
     or coalesce(guide -> 'rent' ->> 'deposit', '') like '%4,458만%'
   );

-- ── 3) lh:…1226 — guide.rent.monthly ─────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{rent,monthly}',
                 to_jsonb('6만 6,590원 ~ 29만 6,120원 (월)'::text),
                 true
               )
 where id = 'lh:2015122300021226'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and coalesce(guide -> 'rent' ->> 'monthly', '') <> '6만 6,590원 ~ 29만 6,120원 (월)'
   and (
     coalesce(guide -> 'rent' ->> 'monthly', '') like '%10만 6,830원%'
     or coalesce(guide -> 'rent' ->> 'monthly', '') like '%106,830%'
   );

-- ── 4) lh:…1226 — guide.quick.amount ─────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,amount}',
                 to_jsonb('보증금 401만 8,000원~4,721만 2,000원 · 월 6만 6,590원~29만 6,120원'::text),
                 true
               )
 where id = 'lh:2015122300021226'
   and jsonb_typeof(guide -> 'quick') = 'object'
   and coalesce(guide -> 'quick' ->> 'amount', '') <> '보증금 401만 8,000원~4,721만 2,000원 · 월 6만 6,590원~29만 6,120원'
   and (
     coalesce(guide -> 'quick' ->> 'amount', '') like '%549만원%'
     or coalesce(guide -> 'quick' ->> 'amount', '') like '%10만 6,830원%'
   );

commit;

-- 확인용 — 고친 글의 지금 값
--   기대(lh:…1226): deposit_min 4018000 · deposit_max 47212000 · rent_min 66590 · rent_max 296120
--                    amount '보증금 401만 8,000원~4,721만 2,000원 · 월 6만 6,590원~29만 6,120원'
--                    guide.rent.deposit '401만 8,000원 ~ 4,721만 2,000원'
--                    guide.rent.monthly '6만 6,590원 ~ 29만 6,120원 (월)'
--                    guide.quick.amount '보증금 401만 8,000원~4,721만 2,000원 · 월 6만 6,590원~29만 6,120원'
select id, deposit_min, deposit_max, rent_min, rent_max, amount,
       guide -> 'rent' as rent,
       guide -> 'quick' ->> 'amount' as 요약금액
  from public.home_programs
 where id = 'lh:2015122300021226';
