-- 2026-12-17 점검 — 이미 공개된 글의 일정·금액·지원대상 교정
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   수집 코드(같은 PR)는 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 글은 여기서 고친다.
--
--   gh:930  [정정공고] 힐스테이트 구리역(59형) 장기전세주택 입주자 및 예비입주자 모집
--            임대보증금 없음 → 308,935,000 (공고문 3. 임대조건 표 `59(B)형 | 308,935,000 | 30,893,000 | 278,042,000`.
--              화면·요약은 "보증금 3억 893만 5,000원"인데 구조화 칸이 비어 상세 '임대조건'이 '공고문 확인',
--              JSON-LD·카드·계산기 프리필도 비었다)
--            서류 제출 2026.12.28 10:00~2027.01.06 17:00 → 2026.12.29 10:00~2027.01.06 17:00
--              (공사 일정 표가 발표일 12.28 을 서류제출 시작일로 적었다. 공고문·FAQ·안내사항은 '26.12.29.~'27.1.6.)
--            입주 예정 2026.04 → 지움 (이미 지난 달이고, 공고문에는 입주예정월 자체가 없다.
--              같은 양식 gh:931 은 2027.04 — 값을 지어내지 않고 칸을 비운다)
--   lh:2015122300021210  광주첨단 H-1BL 행복주택 예비입주자 모집
--            서류 제출 2027.01.12~2027.01.15 → 2027.01.13~2027.01.15
--              (발표일 01.12 가 서류접수 시작일로 잡혔다. 공고문·FAQ 는 '27.01.13.(수)~01.15.(금))
--
--   같은 날 공개분의 지원대상 태그(화면 '이런 분이 받을 수 있어요'·목록 대상 칩)도 공고문 자격 칸에 맞춘다.
--   각 문장은 **아직 틀린 값일 때만** 고친다(where 절) — 그 사이 수집·가공이 값을 바로잡았다면 덮어쓰지 않는다.
--   status 는 건드리지 않는다.

begin;

-- ── gh:930 ──────────────────────────────────────────────────────────────────
update public.home_programs
   set deposit_min = 308935000,
       deposit_max = 308935000,
       amount      = '보증금 3억 893만원'
 where id = 'gh:930'
   and coalesce(deposit_min, 0) = 0;

update public.home_programs
   set extra = jsonb_set(
                 coalesce(extra, '{}'::jsonb),
                 '{schedule,서류제출}',
                 to_jsonb('2026.12.29 10:00 ~ 2027.01.06 17:00'::text),
                 true
               )
 where id = 'gh:930'
   and coalesce(extra -> 'schedule' ->> '서류제출', '') like '2026.12.28%';

update public.home_programs
   set extra = (coalesce(extra, '{}'::jsonb) #- '{supply,입주예정}')
 where id = 'gh:930'
   and coalesce(extra -> 'supply' ->> '입주예정', '') like '2026.%';

update public.home_programs
   set extra = (coalesce(extra, '{}'::jsonb) #- '{schedule,입주예정}')
       -- 화면 '모집 일정'은 schedule 칸을 읽는다. 지난 달이 schedule 로 들어간 경우도 함께 지운다
 where id = 'gh:930'
   and coalesce(extra -> 'schedule' ->> '입주예정', '') like '2026.%';

-- ── lh:2015122300021210 ─────────────────────────────────────────────────────
update public.home_programs
   set extra = jsonb_set(
                 coalesce(extra, '{}'::jsonb),
                 '{schedule,서류제출}',
                 to_jsonb('2027.01.13 ~ 2027.01.15'::text),
                 true
               )
 where id = 'lh:2015122300021210'
   and coalesce(extra -> 'schedule' ->> '서류제출', '') like '2027.01.12%';

-- ── 지원대상 태그 ────────────────────────────────────────────────────────────
-- lh:…1199 광주하남·우산·영광단주 행복주택 입주자격완화 — 고령자 누락
update public.home_programs
   set target = '신혼부부, 한부모가족, 주거급여수급자, 고령자, 일반, 무주택세대구성원'
 where id = 'lh:2015122300021199'
   and coalesce(target, '') not like '%고령자%';

-- lh:…1219 양산시 행복주택 입주자격완화 — 빈 문자열
update public.home_programs
   set target = '신혼부부, 한부모가족, 주거급여수급자, 고령자'
 where id = 'lh:2015122300021219'
   and coalesce(target, '') not like '%고령자%';

-- lh:…1202 충북 신혼·신생아 매입임대Ⅰ — 신혼부부만
update public.home_programs
   set target = '신혼부부, 신생아, 유자녀, 한부모가족, 주거급여수급자, 무주택세대구성원'
 where id = 'lh:2015122300021202'
   and coalesce(target, '') not like '%신생아%';

-- lh:…1210 광주첨단 H-1BL 행복주택 (창업인) — 고령자만
update public.home_programs
   set target = '청년, 청년창업인, 주거급여수급자, 고령자'
 where id = 'lh:2015122300021210'
   and coalesce(target, '') not like '%창업인%';

commit;

-- 확인용 — 고친 글의 지금 값
select id, deposit_min, deposit_max, amount, target,
       extra -> 'schedule' ->> '서류제출' as 서류제출,
       extra -> 'supply' ->> '입주예정'   as 입주예정,
       status
  from public.home_programs
 where id in (
   'gh:930',
   'lh:2015122300021199',
   'lh:2015122300021219',
   'lh:2015122300021202',
   'lh:2015122300021210'
 )
 order by id
