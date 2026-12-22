-- 2026-12-22 점검 — 이미 공개된 SH 장기전세 2건·LH 충주/경남 4건의 금액·접수기간·신청방법·대상 교정 + 충주 원 공고 내림
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   수집·가공 코드(같은 PR)는 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 글은 여기서 고친다.
--
--   [sh:315160 — 제9차 장기전세주택2(아파트형 미리내집)]
--     · 공고문 표는 `전세금액(천원) | 계약금(10%) | 잔금(90%) | 면적…` 인 — 월세가 없고 전세금만
--       있는 표다. 파서가 넷째 숫자(다음 행의 전세금)를 월임대료로 읽어
--       `보증금 2억 5,506만원~3억 5,958만원 · 월 25만원~56만원` 이 됐고, 13억 8,840만원
--       (1,388,400천원)은 9억 상한에 걸려 잘렸다.
--       → 월세 칸을 비우고 보증금 2억 5,506만원~13억 8,840만원, 금액 한 줄을
--         `전세금 2억 5,506만원~13억 8,840만원` 으로.
--     · 신청 방법이 '우편 접수'(공고문의 `서류제출(우편접수)` 문구)로 나갔다
--       → `SH 인터넷청약시스템 또는 현장 접수(중증장애인 등)`.
--     · 지원대상이 '무주택세대구성원'만 → 자격 문단의 신혼부부·예비신혼부부를 넣는다.
--
--   [sh:315155 — 제52차 장기전세주택]
--     · 같은 `전세금액(천원)` 표 오인 → 월세 칸을 비우고 보증금 1억 5,600만원~13억 8,840만원.
--     · 접수 기간이 비고 apply_end=2027-07-02(D-192) — 실제는 1순위 2027-01-14~15 / 2순위 01-18 /
--       3·4순위 01-19 다. 7월 2일은 "당첨자 발표 14일 전인 2027.07.02. 00:00까지 수정 가능" 문장의 날짜다.
--       → apply_start 2027-01-14, apply_end·deadline 2027-01-19.
--     · 신청 방법 '우편 접수' → `SH 인터넷청약시스템 또는 현장 접수(중증장애인·고령자 등)`
--     · 지원대상에 붙은 수급자·차상위는 우선공급 가점표 항목이다 → `무주택세대구성원` 만.
--
--   [lh:2015122300021233 — 충주 국민(매입)임대 자격완화]
--     · 신청 방법이 '현장 접수 — 행정복지센터' — 본문의 행정복지센터는 임신진단서 발급처이고,
--       실제 접수처는 충주더푸른리버뷰 101동 215호 · 충주호암부강 101동 217호(현장 접수만)다.
--
--   [lh:2015122300021229 — 충주 국민(매입)임대 원 공고]
--     · 오늘 공개된 정정판 lh:2015122300021233('자격완화')와 거의 같은 글이 두 장으로 남았다 —
--       제목의 '자격완화' 수식어 탓에 정정 승계 묶음이 갈렸다. 원 공고를 expired 로 내리고 정정판을 가리킨다.
--       (extra.superseded_by 는 006·web/lib/amendments.ts 와 같이 정정판 **slug** 를 적는다.)
--
--   guide JSON 은 화면·해설이 읽는 칸이다 — guide.rent · guide.quick.amount · guide.quick.when ·
--   guide.schedule · guide.apply_method · guide.target 이 **있을 때만, 잘못된 값일 때만** jsonb_set 으로 고친다.
--   (오늘 2차 가공본은 quick·qualification·checklist·documents·mistakes·pitfalls·faq 만 있고 rent·schedule·
--    apply_method·target 키가 없다 — 그 키들이 있는 옛 글·다른 경로로 들어온 값까지 안전하게 덮게 둔다.)
--
--   각 update 는 **아직 틀린 값일 때만** 고친다(where 절) — 그 사이 수집·가공이 값을 바로잡았다면
--   덮어쓰지 않는다. status 는 lh:2015122300021229 외에는 건드리지 않는다.

begin;

-- ── 1) sh:315160 — 전세금 13억 8,840만원까지 · 월세 없음 · 신청방법 · 대상 ─────────
update public.home_programs
   set rent_min = null,
       rent_max = null,
       deposit_min = 255060000,
       deposit_max = 1388400000,
       amount = '전세금 2억 5,506만원~13억 8,840만원',
       deadline = '2027-01-06',
       apply_method = 'SH 인터넷청약시스템 또는 현장 접수(중증장애인 등)',
       target = '무주택세대구성원, 신혼부부, 예비신혼부부'
 where id = 'sh:315160'
   and (
     coalesce(rent_min, 0) = 255840
     or coalesce(rent_max, 0) = 563940
     or coalesce(deposit_max, 0) = 359580000
     or coalesce(amount, '') like '%월 25만원%'
     or coalesce(apply_method, '') = '우편 접수'
     or coalesce(target, '') = '무주택세대구성원'
   );

-- guide.rent — 월세가 없으니 monthly 를 걷어 내고 deposit 을 전세금으로 (키가 있을 때만)
update public.home_programs
   set guide = jsonb_set(
                 guide #- '{rent,monthly}',
                 '{rent,deposit}',
                 to_jsonb('전세금 2억 5,506만원~13억 8,840만원'::text),
                 true
               )
 where id = 'sh:315160'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and (
     coalesce(guide -> 'rent' ->> 'monthly', '') like '%25만원%'
     or coalesce(guide -> 'rent' ->> 'monthly', '') like '%56만원%'
     or coalesce(guide -> 'rent' ->> 'deposit', '') not like '%13억%'
   );

-- guide.quick.amount — 초안에 월세가 섞였을 때만 바꾼다
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,amount}',
                 to_jsonb('전세금 2억 5,506만원~13억 8,840만원(단지·면적별, 월세 없음). 계약금 10%는 계약 시, 잔금 90%는 입주 시 냅니다. 재공급 436호는 예비입주자만 모집합니다'::text),
                 true
               )
 where id = 'sh:315160'
   and jsonb_typeof(guide -> 'quick') = 'object'
   and (
     coalesce(guide -> 'quick' ->> 'amount', '') like '%25만원%'
     or coalesce(guide -> 'quick' ->> 'amount', '') like '%3억 5,958%'
     or coalesce(guide -> 'quick' ->> 'amount', '') like '%56만원%'
   );

-- guide.schedule — 키가 있고 접수·마감이 틀렸을 때만
update public.home_programs
   set guide = jsonb_set(
                 jsonb_set(guide, '{schedule,접수}', to_jsonb('2027.01.04 ~ 2027.01.06'::text), true),
                 '{schedule,마감}',
                 to_jsonb('2027-01-06'::text),
                 true
               )
 where id = 'sh:315160'
   and jsonb_typeof(guide -> 'schedule') = 'object'
   and (
     coalesce(guide -> 'schedule' ->> '접수', '') <> '2027.01.04 ~ 2027.01.06'
     or coalesce(guide -> 'schedule' ->> '마감', '') <> '2027-01-06'
   );

-- guide.apply_method · guide.target — 키가 있고 값이 다를 때만
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{apply_method}',
                 to_jsonb('SH 인터넷청약시스템 또는 현장 접수(중증장애인 등)'::text),
                 true
               )
 where id = 'sh:315160'
   and guide ? 'apply_method'
   and coalesce(guide ->> 'apply_method', '') <> 'SH 인터넷청약시스템 또는 현장 접수(중증장애인 등)';

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{target}',
                 to_jsonb('무주택세대구성원, 신혼부부, 예비신혼부부'::text),
                 true
               )
 where id = 'sh:315160'
   and guide ? 'target'
   and coalesce(guide ->> 'target', '') <> '무주택세대구성원, 신혼부부, 예비신혼부부';

-- ── 2) sh:315155 — 전세금 · 접수기간 2027-01-14~19 · 신청방법 · 대상 ────────────────
update public.home_programs
   set rent_min = null,
       rent_max = null,
       deposit_min = 156000000,
       deposit_max = 1388400000,
       amount = '전세금 1억 5,600만원~13억 8,840만원',
       apply_start = '2027-01-14',
       apply_end = '2027-01-19',
       deadline = '2027-01-19',
       apply_method = 'SH 인터넷청약시스템 또는 현장 접수(중증장애인·고령자 등)',
       target = '무주택세대구성원'
 where id = 'sh:315155'
   and (
     coalesce(rent_min, 0) = 37362
     or coalesce(rent_max, 0) = 563940
     or coalesce(deposit_max, 0) = 377676000
     or coalesce(amount, '') like '%월 3만원%'
     or coalesce(apply_start, '') <> '2027-01-14'
     or coalesce(apply_end, '') = '2027-07-02'
     or coalesce(deadline, '') = '2027-07-02'
     or coalesce(apply_method, '') = '우편 접수'
     or coalesce(target, '') like '%수급자%'
     or coalesce(target, '') like '%차상위%'
   );

-- guide.rent — 월세가 없으니 monthly 를 걷어 내고 deposit 을 전세금으로 (키가 있을 때만)
update public.home_programs
   set guide = jsonb_set(
                 guide #- '{rent,monthly}',
                 '{rent,deposit}',
                 to_jsonb('전세금 1억 5,600만원~13억 8,840만원'::text),
                 true
               )
 where id = 'sh:315155'
   and jsonb_typeof(guide -> 'rent') = 'object'
   and (
     coalesce(guide -> 'rent' ->> 'monthly', '') like '%3만원%'
     or coalesce(guide -> 'rent' ->> 'monthly', '') like '%56만원%'
     or coalesce(guide -> 'rent' ->> 'deposit', '') not like '%13억%'
   );

-- guide.quick.amount · guide.quick.when — 초안에 7월 2일·잘못된 월세가 남았을 때만
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,amount}',
                 to_jsonb('전세금 1억 5,600만원~13억 8,840만원(단지·면적별, 월세 없음). 계약금 10%는 계약 시, 잔금 90%는 입주 시 냅니다. 신규 149호, 재공급 예비 1,433호'::text),
                 true
               )
 where id = 'sh:315155'
   and jsonb_typeof(guide -> 'quick') = 'object'
   and (
     coalesce(guide -> 'quick' ->> 'amount', '') like '%3만원%'
     or coalesce(guide -> 'quick' ->> 'amount', '') like '%3억 7,767%'
     or coalesce(guide -> 'quick' ->> 'amount', '') like '%56만원%'
   );

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,when}',
                 to_jsonb('1순위 2027.1.14.(목) 10:00~1.15.(금) 17:00, 2순위 1.18.(월), 3·4순위 1.19.(화) 10:00~17:00. 서류심사발표 2.17., 서류제출 2.22.~24., 당첨자 발표 7.16., 계약 7.28.~30.'::text),
                 true
               )
 where id = 'sh:315155'
   and jsonb_typeof(guide -> 'quick') = 'object'
   and (
     coalesce(guide -> 'quick' ->> 'when', '') like '%7월 2일%'
     or coalesce(guide -> 'quick' ->> 'when', '') like '%07-02%'
     or coalesce(guide -> 'quick' ->> 'when', '') like '%07.02%'
     or coalesce(guide -> 'quick' ->> 'when', '') like '%7.2.%'
   );

-- guide.schedule — 키가 있고 접수·마감이 틀렸을 때만
update public.home_programs
   set guide = jsonb_set(
                 jsonb_set(guide, '{schedule,접수}', to_jsonb('2027.01.14 ~ 2027.01.19'::text), true),
                 '{schedule,마감}',
                 to_jsonb('2027-01-19'::text),
                 true
               )
 where id = 'sh:315155'
   and jsonb_typeof(guide -> 'schedule') = 'object'
   and (
     coalesce(guide -> 'schedule' ->> '접수', '') <> '2027.01.14 ~ 2027.01.19'
     or coalesce(guide -> 'schedule' ->> '마감', '') <> '2027-01-19'
   );

-- guide.apply_method · guide.target — 키가 있고 값이 다를 때만
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{apply_method}',
                 to_jsonb('SH 인터넷청약시스템 또는 현장 접수(중증장애인·고령자 등)'::text),
                 true
               )
 where id = 'sh:315155'
   and guide ? 'apply_method'
   and coalesce(guide ->> 'apply_method', '') <> 'SH 인터넷청약시스템 또는 현장 접수(중증장애인·고령자 등)';

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{target}',
                 to_jsonb('무주택세대구성원'::text),
                 true
               )
 where id = 'sh:315155'
   and guide ? 'target'
   and coalesce(guide ->> 'target', '') <> '무주택세대구성원';

-- ── 3) lh:…1233 — 충주 현장 접수처(단지·동·호) ─────────────────────────────────
update public.home_programs
   set apply_method = '현장 접수 — 충주더푸른리버뷰 101동 215호 · 충주호암부강 101동 217호'
 where id = 'lh:2015122300021233'
   and coalesce(apply_method, '') <> '현장 접수 — 충주더푸른리버뷰 101동 215호 · 충주호암부강 101동 217호';

update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{apply_method}',
                 to_jsonb('현장 접수 — 충주더푸른리버뷰 101동 215호 · 충주호암부강 101동 217호'::text),
                 true
               )
 where id = 'lh:2015122300021233'
   and guide ? 'apply_method'
   and coalesce(guide ->> 'apply_method', '') <> '현장 접수 — 충주더푸른리버뷰 101동 215호 · 충주호암부강 101동 217호';

-- ── 4) lh:…1229 — 정정판 lh:…1233('자격완화')으로 대체된 원 공고 내림 ───────────────
update public.home_programs
   set status = 'expired',
       extra = coalesce(extra, '{}'::jsonb)
               || $sup1229${"superseded_by":"lh-2015122300021233","superseded_name":"[정정공고]충주시지역 국민(매입)임대주택 자격완화 입주자 모집 공고('26.12.18)"}$sup1229$::jsonb,
       updated_at = now()
 where id = 'lh:2015122300021229'
   and (
     status in ('published', 'draft')
     or coalesce(extra ->> 'superseded_by', '') <> 'lh-2015122300021233'
   );

commit;

-- 확인용 — 고친 글의 지금 값
select id, status, apply_start, apply_end, deadline,
       deposit_min, deposit_max, rent_min, rent_max, amount,
       apply_method, target,
       guide -> 'rent' ->> 'deposit' as guide_rent_deposit,
       guide -> 'rent' ->> 'monthly' as guide_rent_monthly,
       guide -> 'quick' ->> 'amount' as guide_quick_amount,
       guide -> 'schedule' ->> '접수' as guide_schedule_접수,
       guide -> 'schedule' ->> '마감' as guide_schedule_마감,
       extra ->> 'superseded_by' as superseded_by
  from public.home_programs
 where id in (
         'sh:315160',
         'sh:315155',
         'lh:2015122300021233',
         'lh:2015122300021229'
       )
 order by id;
