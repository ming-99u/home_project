-- 2026-12-29 점검 — 공공임대모아(home_project) 공개 글 2건 교정 (lh:…1241 신청방법·일정 · lh:…1242 주택형별 표)
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   같은 PR 의 수집·가공 코드(lh.apply_method·normalize.notice_dates/reconcile_schedule_with_notice·
--   units.parse_units/_households)가 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 두 글은 여기서 고친다.
--
--   스키마 확인(001_home_schema.sql·006_home_amendments.sql):
--     · home_programs.apply_method  text
--     · home_programs.guide         jsonb  — guide.quick / guide.schedule / guide.units
--     · home_programs.extra         jsonb  — extra.schedule (006 에서 추가한 컬럼; 001 에는 없다)
--
--   [lh:2015122300021241 — 강원인제 통합공공임대주택 입주자 모집]
--     · 라이브 apply_method: "현장 접수 — 강원특별자치도 인제군 북면 금강로 55, 북면행정복지센터 2층 • 토․일"
--       — 요약은 "인터넷 접수"라 서로 달랐다. 공고문은 "신청접수는 온라인접수(LH청약플러스 홈페이지 또는
--       모바일 앱)로 진행하며, 장애인 및 65세 이상의 고령자 등 온라인 접수가 어려우신 분에 한하여
--       현장접수가 가능합니다"이고, 현장 접수는 1.18.~1.20. 10시~16시 북면행정복지센터 2층뿐이다.
--       → apply_method · guide.quick.where 를 온라인 접수 + 제한 현장 접수 안내로 바꾼다.
--     · 라이브 모집 일정: 계약 2027.01.18(사실은 접수 시작일), 서류 제출 2027.02.12(시작일 없음).
--       실제: 접수 2027.01.18 ~ 2027.01.22 · 서류제출대상자 발표 2027.02.04 · 서류 제출 2027.02.10 ~ 2027.02.12 ·
--       당첨자 발표 2027.06.04 · 계약 2027.06.15 ~ 2027.06.17 · 입주 예정 2028.02.
--       → extra.schedule(접수·서류제출·계약) 과 guide.schedule(서류제출·계약)을 고친다.
--
--   [lh:2015122300021242 — 군포시 영구임대주택 예비입주자 모집공고(2026.12.28.)]
--     · 라이브 guide.units 가 산본매화1 4행뿐이고 산본가야2 4행이 없었다 — 표 첫 칸 단지명을 쓰지 않고
--       (면적, 가군/나군)으로만 중복을 지워 뒤 단지 행이 버려졌고, 세대수 360호가 31㎡ 행에만 붙었다.
--     · 실제 임대조건 표 8행(단지별 26·31 × 가군·나군)과 단지별 세대수:
--         산본매화1 26 745호 · 31 595호(31A 298 + 31B 297)
--         산본가야2 26 540호(26A 360 + 26B 180) · 31 360호
--       → guide.units 를 8행으로 바꾼다. 상단 금액 범위(280만 1,000원~1,190만 9,000원 ·
--       월 5만 5,750원~16만 7,550원)는 매화1 기준 그대로라 건드리지 않는다.
--
--   각 update 는 **아직 틀린 값일 때만** 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮지 않는다.

begin;

-- ── 1) lh:…1241 — apply_method (현장 접수 단독 → 온라인 접수 + 장애인·65세 이상 등만 현장 접수) ──
update public.home_programs
   set apply_method = 'LH청약플러스 온라인 접수(또는 모바일 앱) — 현장 접수는 장애인·65세 이상 고령자 등만 27.01.18.(월) ~ 01.20.(수) 10시 ~ 16시 북면행정복지센터 2층'
 where id = 'lh:2015122300021241'
   and coalesce(apply_method, '') like '현장 접수%';

-- ── 2) lh:…1241 — guide.quick.where ──────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{quick,where}',
                 to_jsonb('LH청약플러스 온라인 접수(또는 모바일 앱) — 현장 접수는 장애인·65세 이상 고령자 등만 27.01.18.(월) ~ 01.20.(수) 10시 ~ 16시 북면행정복지센터 2층'::text),
                 true
               )
 where id = 'lh:2015122300021241'
   and jsonb_typeof(guide -> 'quick') = 'object'
   and coalesce(guide -> 'quick' ->> 'where', '') like '현장 접수%';

-- ── 3) lh:…1241 — extra.schedule.접수 (2027.06.04 → 2027.01.18 ~ 2027.01.22) ───────
update public.home_programs
   set extra = jsonb_set(
                 extra,
                 '{schedule,접수}',
                 to_jsonb('2027.01.18 ~ 2027.01.22'::text),
                 true
               )
 where id = 'lh:2015122300021241'
   and jsonb_typeof(extra -> 'schedule') = 'object'
   and coalesce(extra -> 'schedule' ->> '접수', '') in ('2027.06.04', '');

-- ── 4) lh:…1241 — extra.schedule.서류제출 (2027.02.12 → 2027.02.10 ~ 2027.02.12) ──
update public.home_programs
   set extra = jsonb_set(
                 extra,
                 '{schedule,서류제출}',
                 to_jsonb('2027.02.10 ~ 2027.02.12'::text),
                 true
               )
 where id = 'lh:2015122300021241'
   and jsonb_typeof(extra -> 'schedule') = 'object'
   and coalesce(extra -> 'schedule' ->> '서류제출', '') in ('2027.02.12', '');

-- ── 5) lh:…1241 — extra.schedule.계약 (2027.01.18 → 2027.06.15 ~ 2027.06.17) ──────
update public.home_programs
   set extra = jsonb_set(
                 extra,
                 '{schedule,계약}',
                 to_jsonb('2027.06.15 ~ 2027.06.17'::text),
                 true
               )
 where id = 'lh:2015122300021241'
   and jsonb_typeof(extra -> 'schedule') = 'object'
   and coalesce(extra -> 'schedule' ->> '계약', '') = '2027.01.18';

-- ── 6) lh:…1241 — guide.schedule.서류제출 ─────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{schedule,서류제출}',
                 to_jsonb('2027.02.10 ~ 2027.02.12'::text),
                 true
               )
 where id = 'lh:2015122300021241'
   and jsonb_typeof(guide -> 'schedule') = 'object'
   and coalesce(guide -> 'schedule' ->> '서류제출', '') = '2027.02.12';

-- ── 7) lh:…1241 — guide.schedule.계약 ────────────────────────────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{schedule,계약}',
                 to_jsonb('2027.06.15 ~ 2027.06.17'::text),
                 true
               )
 where id = 'lh:2015122300021241'
   and jsonb_typeof(guide -> 'schedule') = 'object'
   and coalesce(guide -> 'schedule' ->> '계약', '') = '2027.01.18';

-- ── 8) lh:…1242 — guide.units 8행 (산본매화1 4행 + 산본가야2 4행, 단지·세대수 포함) ──
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{units}',
                 '[{"area": "26㎡", "group": "가군", "deposit": "2,801,000원", "monthly": "55,750원", "complex": "산본매화1", "households": 745}, {"area": "26㎡", "group": "나군", "deposit": "10,295,000원", "monthly": "149,070원", "complex": "산본매화1", "households": 745}, {"area": "31㎡", "group": "가군", "deposit": "3,328,000원", "monthly": "66,210원", "complex": "산본매화1", "households": 595}, {"area": "31㎡", "group": "나군", "deposit": "11,909,000원", "monthly": "167,550원", "complex": "산본매화1", "households": 595}, {"area": "26㎡", "group": "가군", "deposit": "2,808,000원", "monthly": "55,850원", "complex": "산본가야2", "households": 540}, {"area": "26㎡", "group": "나군", "deposit": "6,500,000원", "monthly": "89,810원", "complex": "산본가야2", "households": 540}, {"area": "31㎡", "group": "가군", "deposit": "3,356,000원", "monthly": "66,780원", "complex": "산본가야2", "households": 360}, {"area": "31㎡", "group": "나군", "deposit": "7,772,000원", "monthly": "107,380원", "complex": "산본가야2", "households": 360}]'::jsonb,
                 true
               )
 where id = 'lh:2015122300021242'
   and guide is not null
   and coalesce(guide ->> 'units', '') not like '%"complex"%';

commit;

-- 확인용 — 고친 두 글의 지금 값
--   기대(lh:…1241): apply_method 'LH청약플러스 온라인 접수(또는 모바일 앱) — 현장 접수는 장애인·65세 이상 고령자 등만 …'
--                    guide.quick.where 위와 같음
--                    extra.schedule {접수 '2027.01.18 ~ 2027.01.22', 서류제출대상자발표 '2027.02.04',
--                                    서류제출 '2027.02.10 ~ 2027.02.12', 당첨자발표 '2027.06.04', 계약 '2027.06.15 ~ 2027.06.17'}
--                    guide.schedule  위 + 마감 '2027-01-22' · 입주예정 '2028.02'
--   기대(lh:…1242): guide.units 8행 — 산본매화1 26㎡ 745호 · 31㎡ 595호 / 산본가야2 26㎡ 540호 · 31㎡ 360호 (가군·나군 각각)
select id, apply_method,
       guide -> 'quick' ->> 'where' as 요약_어디서,
       extra -> 'schedule' as extra_schedule,
       guide -> 'schedule' as guide_schedule,
       jsonb_array_length(coalesce(guide -> 'units', '[]'::jsonb)) as units_행수
  from public.home_programs
 where id in ('lh:2015122300021241', 'lh:2015122300021242');
