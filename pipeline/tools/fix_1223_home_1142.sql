-- 2026-12-23 점검 — lh:2015122300021142(서울공릉·서울양원S1BL 행복주택 예비입주자) 금액 오염 교정
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   수집·가공 코드(normalize.py `_NUM` — 같은 PR)는 앞으로 들어오는 글을 바로잡고,
--   이미 라이브에 올라간 글은 여기서 고친다.
--
--   [무엇이 틀렸나]
--     · 임대조건 표 40A,B형 줄 `… 17.7678 | 18.4431 | 99.3180 | 92,000 | 4,600 | 87,400 | 368,000` 에서
--       `_NUM = r"\d[\d,]{2,}"` 가 면적 소수의 끝자리(7678·4431·3180)를 정수로 읽었다.
--       `4431+3180=7611≈7678`(2% 오차)·`92,000`(월세 허용 범위)이 통과해 보증금 최솟값이
--       7,678,000원·월 92,000원이 됐다(실제 33,651,000원~92,000,000원 · 월 126,190원~368,000원).
--     · 이 값이 amount·본문(content_html) 첫 줄·임대조건 블록·JSON-LD Offer·/api/programs·llms.txt·
--       계산기 딥링크(`/calculator/deposit?deposit=7678000&monthly=92000…`)까지 퍼졌다.
--
--   [무엇을 고치나 — 화면이 실제로 읽는 칸만]
--     · deposit_min / deposit_max / rent_min / rent_max (rent=월임대료 칸. monthly_min 같은 칸은 없다)
--     · amount — 카드 지원금액·/api/programs `지원금액`·llms.txt·JSON-LD 가 읽는 한 줄
--     · content_html — 상세 본문 첫 줄(card_summary). 수집 때 오염된 amount 로 만들어진 한 줄이 남아 있다
--     · guide.quick.amount · guide.rent.deposit / monthly · guide.faq — 있을 때만, 오염된 값일 때만
--       (오늘 AI 재가공본의 quick.amount·faq 는 이미 정확하다 — 옛 가이드가 남은 글까지 안전하게 덮는다)
--
--   각 update 는 **아직 틀린 값일 때만** 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮어쓰지 않는다.

begin;

-- ── 1) 구조화 금액 칸 + amount — 화면·API·JSON-LD·계산기 딥링크의 근본 값 ──────────
update public.home_programs
   set deposit_min = 33651000,
       deposit_max = 92000000,
       rent_min = 126190,
       rent_max = 368000,
       amount = '보증금 3,365만원~9,200만원 · 월 12만6,190원~36만8,000원'
 where id = 'lh:2015122300021142'
   and (
     coalesce(deposit_min, 0) = 7678000
     or coalesce(rent_min, 0) = 92000
     or coalesce(amount, '') like '%767만원%'
     or coalesce(amount, '') like '%월 9만원%'
   );

-- ── 2) 상세 본문 첫 줄(content_html) — `보증금 767만원~9,200만원 · 월 9만원~36만원 · 고령자 대상 · …`
update public.home_programs
   set content_html = replace(
         replace(
           replace(
             content_html,
             '보증금 767만원~9,200만원 · 월 9만원~36만원',
             '보증금 3,365만원~9,200만원 · 월 12만6,190원~36만8,000원'
           ),
           '월 9만원~36만원',
           '월 12만6,190원~36만8,000원'
         ),
         '보증금 767만원',
         '보증금 3,365만원'
       )
 where id = 'lh:2015122300021142'
   and content_html is not null
   and (content_html like '%767만원%' or content_html like '%월 9만원%');

-- ── 3) guide.quick.amount — 키가 있고 오염된 값일 때만 ─────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,amount}',
                 to_jsonb(
                   '보증금 3,365만원~9,200만원, 월임대료 12만6,190원~36만8,000원(계층·주택형별). 월세를 보증금으로 바꾸면 연 6%, 보증금을 월세로 바꾸면 연 3.5%가 적용되고 100만원 단위로 전환합니다'::text
                 ),
                 true
               )
 where id = 'lh:2015122300021142'
   and jsonb_typeof(guide -> 'quick') = 'object'
   and (
     coalesce(guide -> 'quick' ->> 'amount', '') like '%767만원%'
     or coalesce(guide -> 'quick' ->> 'amount', '') like '%월 9만원%'
   );

-- ── 4) guide.rent.deposit · monthly — 키가 있고 오염된 값일 때만 ─────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{rent,deposit}',
                 to_jsonb('3,365만원 ~ 9,200만원'::text),
                 true
               )
 where id = 'lh:2015122300021142'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and coalesce(guide -> 'rent' ->> 'deposit', '') like '%767만원%';

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{rent,monthly}',
                 to_jsonb('12만6,190원 ~ 36만8,000원 (월)'::text),
                 true
               )
 where id = 'lh:2015122300021142'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and (
     coalesce(guide -> 'rent' ->> 'monthly', '') like '%9만원 ~%'
     or coalesce(guide -> 'rent' ->> 'monthly', '') like '%월 9만원%'
   );

-- ── 5) guide.faq — 질문·답에 오염 금액이 들어 있을 때만 (오늘 가공본은 이미 정확) ──────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{faq}',
                 (
                   select jsonb_agg(
                            case
                              when jsonb_typeof(item) = 'object' then
                                item || jsonb_build_object(
                                  'q',
                                  replace(
                                    replace(
                                      replace(
                                        coalesce(item ->> 'q', ''),
                                        '보증금 767만원~9,200만원 · 월 9만원~36만원',
                                        '보증금 3,365만원~9,200만원 · 월 12만6,190원~36만8,000원'
                                      ),
                                      '월 9만원~36만원',
                                      '월 12만6,190원~36만8,000원'
                                    ),
                                    '767만원',
                                    '3,365만원'
                                  ),
                                  'a',
                                  replace(
                                    replace(
                                      replace(
                                        coalesce(item ->> 'a', ''),
                                        '보증금 767만원~9,200만원 · 월 9만원~36만원',
                                        '보증금 3,365만원~9,200만원 · 월 12만6,190원~36만8,000원'
                                      ),
                                      '월 9만원~36만원',
                                      '월 12만6,190원~36만8,000원'
                                    ),
                                    '767만원',
                                    '3,365만원'
                                  )
                                )
                              else item
                            end
                            order by ord
                          )
                     from jsonb_array_elements(guide -> 'faq') with ordinality as t(item, ord)
                 ),
                 true
               )
 where id = 'lh:2015122300021142'
   and jsonb_typeof(guide -> 'faq') = 'array'
   and (
     (guide -> 'faq')::text like '%767만원%'
     or (guide -> 'faq')::text like '%월 9만원%'
   );

commit;

-- 확인용 — 고친 글의 지금 값 (오염된 767만원·월 9만원이 하나도 없어야 한다)
select id, status,
       deposit_min, deposit_max, rent_min, rent_max, amount,
       left(content_html, 120) as content_html_head,
       guide -> 'quick' ->> 'amount' as guide_quick_amount,
       guide -> 'rent' ->> 'deposit' as guide_rent_deposit,
       guide -> 'rent' ->> 'monthly' as guide_rent_monthly,
       ((guide -> 'faq')::text like '%767만원%' or (guide -> 'faq')::text like '%월 9만원%') as faq_still_bad
  from public.home_programs
 where id = 'lh:2015122300021142';
