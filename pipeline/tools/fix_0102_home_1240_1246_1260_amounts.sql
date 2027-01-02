-- ============================================================
-- fix_0102_home_1240_1246_1260_amounts.sql  (2027-01-02 점검 — 홈 데이터 교정, 스키마 변경 없음 · 멱등)
--
-- 실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다. DELETE·DROP·TRUNCATE 없음.
--   실행 뒤 스냅샷(web/data/programs.json)·llms.txt·JSON-LD offers.price·계산기 프리필은
--   다음 collect.yml / 배포에서 DB 기준으로 다시 만들어진다(이 SQL 은 DB 만 고친다).
--
-- 왜: 2027-01-02 4사 통합 점검 P0 3건 — 공공임대모아 상세의 '임대조건' 박스·카드·/api·llms·JSON-LD
--     offers.price·계산기 프리필이 모두 아래 틀린 구조 금액을 쓰고 있고, 같은 페이지의 AI '얼마'(quick.amount)와
--     본문 요약은 맞는 금액을 적어 한 화면에서 두 값이 충돌한다.
--     (파서 교정은 같은 PR 의 pipeline/src/home_data/normalize.py · pipeline.py — 이 파일은 이미 저장된 행을 고친다.)
--
--   ── 1) lh:2015122300021246 ([경기남부] 신혼·신생아 매입임대주택Ⅱ(전세형) 예비입주자 모집공고) — 회귀 ──
--     원문(xlsx 주택목록, '소득 80% 이하' 기본임대조건): 보증금 108,778,000~187,372,000원 · 월 181,870~307,080원
--       (80% 초과: 보증금 124,318,000~214,139,000원 · 월 202,590~342,770원,
--        최대감액시: 보증금 10,878,000~18,772,000원 · 월 467,410~798,830원)
--     지금 라이브: 보증금 12,316,000~187,372,000원 · 월 181,870~528,490원
--       (1/1 교정값이 1/2 재수집에서 되돌아갔다 — 수집 중 금액을 잘린 rule_text(파일당 60,000자)로 다시 읽어
--        주택목록 xlsx 63,163자 뒤쪽이 잘린 값. 이제 수집은 전문(full_text)으로 금액을 읽는다.)
--
--   ── 2) lh:2015122300021240 ([인천지역본부] 26년 8차 청년 매입임대주택 예비입주자 모집공고(인천)) ──
--     원문(xlsx 공급주택목록, 두 구분 합친 기본임대조건):
--       · 청년 1순위(시세 40%): 보증금 1,000,000원 · 월 394,370~475,610원
--       · 청년 2·3순위(시세 50%): 보증금 2,000,000원 · 월 482,920~583,430원
--       → 합치면 보증금 1,000,000~2,000,000원 · 월 394,370~583,430원
--       (최대 증액 시[상한임대보증금·하한월임대료]: 1순위 보증금 48,300,000~58,000,000원 · 월 157,870~190,610원,
--        2·3순위 보증금 59,900,000~72,000,000원 · 월 193,420~233,430원 — 기본 조건이 아니다)
--     지금 라이브: 보증금 1,000,000~2,000,000원 · 월 482,920~583,430원 (2·3순위 꼬리만 읽혀 1순위 월세가 빠짐)
--
--   ── 3) lh:2015122300021260 ([경기 군포·안산시] 26년 3차 기숙사형 청년주택 예비입주자 모집공고) ──
--     원문(xlsx 주택내역, 기본 임대조건): 보증금 600,000원 · 월 169,000~324,000원
--       (최대 전환 시: 보증금 18,100,000~39,400,000원 · 월 81,500~130,000원 — 기본 조건이 아니다)
--     지금 라이브: 보증금 600,000원 · 월 81,500~130,000원 (최대 전환 월세가 기본 월세 자리에 들어감 →
--       계산기에서 "현재 월세 81,500" 을 넣으면 불가능한 결과가 나온다)
--
--   각 update 는 **아직 틀린 값일 때만** 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮지 않는다.
--   스키마(001_home_schema.sql): home_programs.deposit_min/max·rent_min/max (bigint), amount·summary·content_html (text),
--     guide (jsonb — guide.rent.deposit/monthly, guide.quick.amount)
-- ============================================================

-- ── 적용 전 확인(SELECT) — 먼저 이 쿼리만 실행해 현재 값을 눈으로 확인한다 ──────────────────────────
-- SELECT id, deposit_min, deposit_max, rent_min, rent_max, amount,
--        guide -> 'rent' ->> 'deposit' AS g_deposit,
--        guide -> 'rent' ->> 'monthly' AS g_monthly,
--        left(content_html, 140) AS html_head
--   FROM public.home_programs
--  WHERE id IN ('lh:2015122300021240', 'lh:2015122300021246', 'lh:2015122300021260')
--  ORDER BY id;

begin;

-- ── 1) lh:…1246 — 구조화 금액 칸 (80% 이하 기본: 보증금 108,778,000~187,372,000 · 월 181,870~307,080) ──
update public.home_programs
   set deposit_min = 108778000,
       deposit_max = 187372000,
       rent_min = 181870,
       rent_max = 307080,
       amount = '보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원'
 where id = 'lh:2015122300021246'
   and (deposit_min = 12316000 or rent_max = 528490);

-- ── 2) lh:…1246 — guide.rent (해설 임대조건 글) ────────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 jsonb_set(
                   coalesce(guide, '{}'::jsonb),
                   '{rent,deposit}',
                   to_jsonb('1억 877만 8,000원 ~ 1억 8,737만 2,000원'::text),
                   true
                 ),
                 '{rent,monthly}',
                 to_jsonb('18만 1,870원 ~ 30만 7,080원 (월)'::text),
                 true
               )
 where id = 'lh:2015122300021246'
   and (
     coalesce(guide -> 'rent' ->> 'deposit', '') <> '1억 877만 8,000원 ~ 1억 8,737만 2,000원'
     or coalesce(guide -> 'rent' ->> 'monthly', '') <> '18만 1,870원 ~ 30만 7,080원 (월)'
   );

-- ── 3) lh:…1246 — content_html 첫 줄의 옛 금액 문구 ──────────────────────────────────────────────
update public.home_programs
   set content_html = replace(
         content_html,
         '보증금 1,231만 6,000원~1억 8,737만 2,000원 · 월 18만 1,870원~52만 8,490원',
         '보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원'
       )
 where id = 'lh:2015122300021246'
   and content_html like '%보증금 1,231만 6,000원~1억 8,737만 2,000원 · 월 18만 1,870원~52만 8,490원%';

-- ── 4) lh:…1246 — summary·quick.amount 에 옛 금액 문구가 있으면 (AI 요약이면 0행) ─────────────────
update public.home_programs
   set summary = replace(
         summary,
         '보증금 1,231만 6,000원~1억 8,737만 2,000원 · 월 18만 1,870원~52만 8,490원',
         '보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원'
       )
 where id = 'lh:2015122300021246'
   and summary like '%보증금 1,231만 6,000원~1억 8,737만 2,000원 · 월 18만 1,870원~52만 8,490원%';

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,amount}',
                 to_jsonb(replace(
                   guide -> 'quick' ->> 'amount',
                   '보증금 1,231만 6,000원~1억 8,737만 2,000원 · 월 18만 1,870원~52만 8,490원',
                   '보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원'
                 )),
                 true
               )
 where id = 'lh:2015122300021246'
   and coalesce(guide -> 'quick' ->> 'amount', '') like '%보증금 1,231만 6,000원~1억 8,737만 2,000원 · 월 18만 1,870원~52만 8,490원%';

-- ── 5) lh:…1240 — 구조화 금액 칸 (1순위+2·3순위 합친 기본: 보증금 1,000,000~2,000,000 · 월 394,370~583,430) ──
update public.home_programs
   set deposit_min = 1000000,
       deposit_max = 2000000,
       rent_min = 394370,
       rent_max = 583430,
       amount = '보증금 100만원~200만원 · 월 39만 4,370원~58만 3,430원'
 where id = 'lh:2015122300021240'
   and (rent_min = 482920 or amount like '%48만 2,920원~58만 3,430원%');

-- ── 6) lh:…1240 — guide.rent (해설 임대조건 글) ────────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 jsonb_set(
                   coalesce(guide, '{}'::jsonb),
                   '{rent,deposit}',
                   to_jsonb('100만원 ~ 200만원'::text),
                   true
                 ),
                 '{rent,monthly}',
                 to_jsonb('39만 4,370원 ~ 58만 3,430원 (월)'::text),
                 true
               )
 where id = 'lh:2015122300021240'
   and (
     coalesce(guide -> 'rent' ->> 'deposit', '') <> '100만원 ~ 200만원'
     or coalesce(guide -> 'rent' ->> 'monthly', '') <> '39만 4,370원 ~ 58만 3,430원 (월)'
   );

-- ── 7) lh:…1240 — content_html 첫 줄의 옛 금액 문구 ──────────────────────────────────────────────
update public.home_programs
   set content_html = replace(
         content_html,
         '보증금 100만원~200만원 · 월 48만 2,920원~58만 3,430원',
         '보증금 100만원~200만원 · 월 39만 4,370원~58만 3,430원'
       )
 where id = 'lh:2015122300021240'
   and content_html like '%보증금 100만원~200만원 · 월 48만 2,920원~58만 3,430원%';

-- ── 8) lh:…1240 — summary·quick.amount 에 옛 금액 문구가 있으면 (AI 요약이면 0행) ─────────────────
update public.home_programs
   set summary = replace(
         summary,
         '보증금 100만원~200만원 · 월 48만 2,920원~58만 3,430원',
         '보증금 100만원~200만원 · 월 39만 4,370원~58만 3,430원'
       )
 where id = 'lh:2015122300021240'
   and summary like '%보증금 100만원~200만원 · 월 48만 2,920원~58만 3,430원%';

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,amount}',
                 to_jsonb(replace(
                   guide -> 'quick' ->> 'amount',
                   '보증금 100만원~200만원 · 월 48만 2,920원~58만 3,430원',
                   '보증금 100만원~200만원 · 월 39만 4,370원~58만 3,430원'
                 )),
                 true
               )
 where id = 'lh:2015122300021240'
   and coalesce(guide -> 'quick' ->> 'amount', '') like '%보증금 100만원~200만원 · 월 48만 2,920원~58만 3,430원%';

-- ── 9) lh:…1260 — 구조화 금액 칸 (기본: 보증금 600,000 · 월 169,000~324,000) ─────────────────────
update public.home_programs
   set deposit_min = 600000,
       deposit_max = 600000,
       rent_min = 169000,
       rent_max = 324000,
       amount = '보증금 60만원 · 월 16만 9,000원~32만 4,000원'
 where id = 'lh:2015122300021260'
   and (rent_min = 81500 or rent_max = 130000);

-- ── 10) lh:…1260 — guide.rent (해설 임대조건 글) ───────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 jsonb_set(
                   coalesce(guide, '{}'::jsonb),
                   '{rent,deposit}',
                   to_jsonb('60만원'::text),
                   true
                 ),
                 '{rent,monthly}',
                 to_jsonb('16만 9,000원 ~ 32만 4,000원 (월)'::text),
                 true
               )
 where id = 'lh:2015122300021260'
   and (
     coalesce(guide -> 'rent' ->> 'deposit', '') <> '60만원'
     or coalesce(guide -> 'rent' ->> 'monthly', '') <> '16만 9,000원 ~ 32만 4,000원 (월)'
   );

-- ── 11) lh:…1260 — content_html 첫 줄의 옛 월세 문구 (있을 때만) ──────────────────────────────────
update public.home_programs
   set content_html = replace(
         content_html,
         '월 8만 1,500원~13만원',
         '월 16만 9,000원~32만 4,000원'
       )
 where id = 'lh:2015122300021260'
   and content_html like '%월 8만 1,500원~13만원%';

-- ── 12) lh:…1260 — summary·quick.amount 에 옛 금액 문구가 있으면 (AI 요약이면 0행) ─────────────────
update public.home_programs
   set summary = replace(
         summary,
         '보증금 60만원 · 월 8만 1,500원~13만원',
         '보증금 60만원 · 월 16만 9,000원~32만 4,000원'
       )
 where id = 'lh:2015122300021260'
   and summary like '%보증금 60만원 · 월 8만 1,500원~13만원%';

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,amount}',
                 to_jsonb(replace(
                   guide -> 'quick' ->> 'amount',
                   '보증금 60만원 · 월 8만 1,500원~13만원',
                   '보증금 60만원 · 월 16만 9,000원~32만 4,000원'
                 )),
                 true
               )
 where id = 'lh:2015122300021260'
   and coalesce(guide -> 'quick' ->> 'amount', '') like '%보증금 60만원 · 월 8만 1,500원~13만원%';

commit;

-- ── 적용 뒤 확인(SELECT) — 금액·해설 임대조건·본문 첫 줄이 바른 값인지 본다 ──────────────────────
-- SELECT id, deposit_min, deposit_max, rent_min, rent_max, amount,
--        guide -> 'rent' ->> 'deposit' AS g_deposit,
--        guide -> 'rent' ->> 'monthly' AS g_monthly,
--        guide -> 'quick' ->> 'amount' AS q_amount,
--        left(content_html, 140) AS html_head
--   FROM public.home_programs
--  WHERE id IN ('lh:2015122300021240', 'lh:2015122300021246', 'lh:2015122300021260')
--  ORDER BY id;
-- 기대값:
--   lh:2015122300021240 → 1000000 / 2000000 / 394370 / 583430 · '보증금 100만원~200만원 · 월 39만 4,370원~58만 3,430원'
--   lh:2015122300021246 → 108778000 / 187372000 / 181870 / 307080 · '보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원'
--   lh:2015122300021260 → 600000 / 600000 / 169000 / 324000 · '보증금 60만원 · 월 16만 9,000원~32만 4,000원'
