-- ============================================================
-- fix_0101_home_lh1245_1246_amounts.sql  (2027-01-01 점검 — 홈 데이터 교정, 스키마 변경 없음 · 멱등)
--
-- 실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에서 한 번 실행한다(멱등 — 이미 고쳐졌으면 0행).
--   피클은 DB 를 직접 고치지 않는다 — 운영자가 이 파일을 실행한다. DELETE·DROP·TRUNCATE 없음.
--   실행 뒤 스냅샷(web/data/programs.json)·llms·JSON-LD 는 다음 collect.yml / 배포에서 DB 기준으로 갱신된다.
--
-- 왜: lh:2015122300021245·1246 은 공고문 xlsx 공급주택 표가 **10열 / 8열**이다.
--     · 1245: [기본 보증금, 기본 월세, 증액전환시 하한기준액, 최대증액 보증금, 최대증액 월세] × 2구분(수급자 / 그 외 소득 70% 이하)
--     · 1246: [기본 보증금, 기본 월세, 최대감액 보증금, 최대감액 월세] × 2구분(소득 80% 이하 / 80% 초과)
--     예전 8칸 가정([기본, 월세, 최대전환, 월세] × 2)이 하한기준액·최대증액/감액 보증금을 기본 자리에 섞었고,
--     AI 요약의 두 조건을 min~max 로 합친 값(1245 월 32만 5,070원~64만 8,650원)이 월세 칸에 들어갔다.
--     지금도 라이브 카드·상세 임대조건·/api·llms.txt·JSON-LD·계산기 프리필이 모두 이 틀린 금액을 쓴다.
--
--   ── lh:2015122300021245 ([경기남부] 신혼·신생아 매입임대주택Ⅰ 예비입주자 모집공고) ──
--     원문(xlsx 주택목록, '그 외(소득 70% 이하)' 기본임대조건): 보증금 14,942,000~28,542,000원 · 월 450,360~648,650원
--       (수급자·차상위·지원대상 한부모: 같은 보증금에 월 325,070~462,610원 — 별도 조건)
--     교정 전 라이브: 보증금 69,016,000~106,242,000원(최대증액 보증금) · 월 325,070~648,650원(두 조건 혼합)
--
--   ── lh:2015122300021246 ([경기남부] 신혼·신생아 매입임대주택Ⅱ(전세형) 예비입주자 모집공고) ──
--     원문(xlsx 주택목록, '소득 80% 이하' 기본임대조건): 보증금 108,778,000~187,372,000원 · 월 181,870~307,080원
--       (80% 초과: 보증금 124,318,000~214,139,000원 · 월 202,590~342,770원, 최대감액시: 보증금 10,878,000~18,772,000원 · 월 467,410~798,830원)
--     교정 전 라이브: 보증금 10,878,000~214,139,000원 · 월 181,870~904,810원(최대감액·80% 초과 혼합)
--
--   각 update 는 **아직 틀린 값일 때만** 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮지 않는다.
--   스키마(001_home_schema.sql): home_programs.deposit_min/max·rent_min/max (bigint), amount·content_html (text), guide (jsonb — guide.rent.deposit/monthly)
-- ============================================================

begin;

-- ── 1) lh:…1245 — 구조화 금액 칸 (보증금 14,942,000~28,542,000 · 월 450,360~648,650) ──────────
update public.home_programs
   set deposit_min = 14942000,
       deposit_max = 28542000,
       rent_min = 450360,
       rent_max = 648650,
       amount = '보증금 1,494만 2,000원~2,854만 2,000원 · 월 45만 360원~64만 8,650원'
 where id = 'lh:2015122300021245'
   and (deposit_min = 69016000 or deposit_max = 106242000 or rent_min = 325070);

-- ── 2) lh:…1245 — guide.rent (해설 임대조건 글) ────────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 jsonb_set(
                   coalesce(guide, '{}'::jsonb),
                   '{rent,deposit}',
                   to_jsonb('1,494만 2,000원 ~ 2,854만 2,000원'::text),
                   true
                 ),
                 '{rent,monthly}',
                 to_jsonb('45만 360원 ~ 64만 8,650원 (월)'::text),
                 true
               )
 where id = 'lh:2015122300021245'
   and (
     coalesce(guide -> 'rent' ->> 'deposit', '') <> '1,494만 2,000원 ~ 2,854만 2,000원'
     or coalesce(guide -> 'rent' ->> 'monthly', '') <> '45만 360원 ~ 64만 8,650원 (월)'
   );

-- ── 3) lh:…1245 — content_html 첫 줄의 옛 혼입 금액 문구 ────────────────────────────────────────
update public.home_programs
   set content_html = replace(
         content_html,
         '보증금 6,901만 6,000원~1억 624만 2,000원',
         '보증금 1,494만 2,000원~2,854만 2,000원 · 월 45만 360원~64만 8,650원'
       )
 where id = 'lh:2015122300021245'
   and content_html like '%보증금 6,901만 6,000원~1억 624만 2,000원%';

-- ── 4) lh:…1246 — 구조화 금액 칸 (80% 이하 기본: 보증금 108,778,000~187,372,000 · 월 181,870~307,080) ──
update public.home_programs
   set deposit_min = 108778000,
       deposit_max = 187372000,
       rent_min = 181870,
       rent_max = 307080,
       amount = '보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원'
 where id = 'lh:2015122300021246'
   and (deposit_min = 10878000 or deposit_max = 214139000 or rent_max = 904810);

-- ── 5) lh:…1246 — guide.rent (해설 임대조건 글) ────────────────────────────────────────────────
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

-- ── 6) lh:…1246 — content_html 첫 줄의 옛 혼입 금액 문구 ────────────────────────────────────────
update public.home_programs
   set content_html = replace(
         content_html,
         '보증금 1,087만 8,000원~2억 1,413만 9,000원 · 월 18만 1,870원~90만 4,810원',
         '보증금 1억 877만 8,000원~1억 8,737만 2,000원 · 월 18만 1,870원~30만 7,080원'
       )
 where id = 'lh:2015122300021246'
   and content_html like '%보증금 1,087만 8,000원~2억 1,413만 9,000원 · 월 18만 1,870원~90만 4,810원%';

commit;

-- 확인(선택 — 적용 전/후 SELECT):
-- SELECT id, deposit_min, deposit_max, rent_min, rent_max, amount,
--        guide -> 'rent' ->> 'deposit' AS g_deposit, guide -> 'rent' ->> 'monthly' AS g_monthly,
--        left(content_html, 120) AS html_head
--   FROM public.home_programs WHERE id IN ('lh:2015122300021245', 'lh:2015122300021246');
