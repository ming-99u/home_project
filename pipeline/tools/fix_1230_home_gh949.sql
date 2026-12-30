-- 2026-12-30 점검 — 공공임대모아(home_project) gh:949 기계 필드 교정
--   (경기도형 창업특화주택 입주자 추가(2차) 모집 공고 · 운영기관 나눔과미래)
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(pipeline/sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   같은 PR 의 수집·가공 코드(sources/gh.py — apply_method·apply_links·operator_name·
--   notice_apply_period·reception_only_layout, sources/base.py — target_labels 머리글 자리,
--   units.py — 여러 열 임대조건 표)가 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 이 글은 여기서 고친다.
--
--   스키마 확인(001_home_schema.sql·006_home_amendments.sql):
--     · home_programs.apply_method  text        · contact      text
--     · home_programs.apply_start   text        · target       text
--     · home_programs.guide         jsonb       — guide.schedule / guide.units
--     · home_programs.extra         jsonb       — extra.schedule / extra.apply_links / extra.supply
--   ※ `qualification` 은 컬럼이 아니다 — /api/programs 가 fields.지원대상(= target)으로 만든다.
--     그래서 target 만 고치면 API 의 지원대상·qualification 이 함께 맞는다.
--
--   지금 라이브 값(2026-12-30 09:1x KST)과 실제 공고문:
--     · 신청방법 "GH청약센터 온라인 접수 또는 현장 접수"
--       → 공고문 ■신청방법: 온라인 입주신청서(https://forms.gle/DnXVUhz4PsXG41Ev6) + 제출서류 업로드
--         (https://app.e-zip.net/o/nanum) 를 **둘 다** 해야 접수. GH청약센터 접수가 아니다.
--     · 문의 "GH 070-4149-6540" → 번호 주인은 운영기관 나눔과미래(공고문 `운영기관 연락처`).
--     · 접수 시작 2026-12-24 → 이 값은 상세의 `접수처 운영기간`(2026.12.24~2027.01.28)이다.
--       공고문 공급일정 표의 `신청접수 2027.1.4.~2027.1.28.` 이 실제 신청 기간.
--       (마감 2027-01-28 은 그대로 — 접수처 운영기간 끝일과 우연히 같다.)
--     · 지원대상 "장애인, 무주택세대구성원" → 가점서류 표의 `장애인등록증`·민감정보 안내의
--       `장애인 해당여부` 를 자격으로 읽은 값. 실제 대상은 만 19~39세 미혼 무주택 청년 중
--       창업자·예비창업자·창업기업 근로자·창업지원 관계자.
--     · 주택형별 표 `39.4㎡ | 32,600,000원 | 434,900원` — 앞은 **보증금 최대증액**, 뒤는
--       **보증금 1,600만원 기준 월세**. 열을 섞어 읽었다. 4행 모두 같은 방식으로 틀렸다.
--       기본 임대조건은 39.4㎡ 3,288,000원 / 499,000원 부터.
--
--   각 update 는 **아직 틀린 값일 때만** 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮지 않는다.

begin;

-- ── 1) apply_method — GH청약센터 기본값 → 운영기관 온라인 접수(폼 + 서류 업로드) ─────────
update public.home_programs
   set apply_method = '운영기관 온라인 접수(입주신청서 폼 + 서류 업로드)'
 where id = 'gh:949'
   and coalesce(apply_method, '') = 'GH청약센터 온라인 접수 또는 현장 접수';

-- ── 2) contact — GH 070-4149-6540 → 나눔과미래 070-4149-6540 ─────────────────────────
update public.home_programs
   set contact = '나눔과미래 070-4149-6540'
 where id = 'gh:949'
   and coalesce(contact, '') = 'GH 070-4149-6540';

-- ── 3) apply_start — 접수처 운영기간 시작(2026-12-24) → 공고문 신청접수 시작(2027-01-04) ──
update public.home_programs
   set apply_start = '2027-01-04'
 where id = 'gh:949'
   and coalesce(apply_start, '') = '2026-12-24';

-- ── 4) target — 장애인(서류·안내문 오인식) → 창업 계층 + 청년 ────────────────────────────
update public.home_programs
   set target = '청년, 창업자, 예비창업자, 창업기업 근로자, 창업지원 관계자, 무주택세대구성원'
 where id = 'gh:949'
   and coalesce(target, '') in ('장애인, 무주택세대구성원', '장애인,무주택세대구성원');

-- ── 5) extra.schedule.접수 — 상세 접수처 운영기간 → 공고문 신청접수 기간 ──────────────
update public.home_programs
   set extra = jsonb_set(
                 extra,
                 '{schedule,접수}',
                 to_jsonb('2027.01.04 ~ 2027.01.28'::text),
                 true
               )
 where id = 'gh:949'
   and jsonb_typeof(extra -> 'schedule') = 'object'
   and coalesce(extra -> 'schedule' ->> '접수', '') in ('2026.12.24~2027.01.28', '2026.12.24 ~ 2027.01.28');

-- ── 6) extra.apply_links — 운영기관 접수 링크(새 필드, 없을 때만 넣는다) ────────────────
update public.home_programs
   set extra = coalesce(extra, '{}'::jsonb) || jsonb_build_object(
                 'apply_links',
                 jsonb_build_object(
                   '입주신청서 폼', 'https://forms.gle/DnXVUhz4PsXG41Ev6',
                   '서류 업로드', 'https://app.e-zip.net/o/nanum'
                 )
               )
 where id = 'gh:949'
   and (extra is null or extra -> 'apply_links' is null);

-- ── 7) guide.schedule.접수 — 상세 화면 '모집 일정' 표에 찍히던 값 ──────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{schedule,접수}',
                 to_jsonb('2027.01.04 ~ 2027.01.28'::text),
                 true
               )
 where id = 'gh:949'
   and jsonb_typeof(guide -> 'schedule') = 'object'
   and coalesce(guide -> 'schedule' ->> '접수', '') in ('2026.12.24~2027.01.28', '2026.12.24 ~ 2027.01.28');

-- ── 8) guide.units — (보증금, 월세)를 같은 열(기본 임대조건) 기준으로 다시 묶은 4행 ──────
--   기본 임대조건: 39.4㎡ 3,288,000 / 499,000 · 38.82㎡ 3,222,000 / 485,400
--                  38.69㎡ 3,222,000 / 482,600 · 38.66㎡ 3,222,000 / 482,600
--   보증금 증액 시 최대 32,600,000원·월 338,000원, 보증금 1,600만원 기준 월 418,100~434,900원.
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{units}',
                 '[
                    {"area": "39.4㎡",  "group": "", "deposit": "3,288,000원", "monthly": "499,000원"},
                    {"area": "38.82㎡", "group": "", "deposit": "3,222,000원", "monthly": "485,400원"},
                    {"area": "38.69㎡", "group": "", "deposit": "3,222,000원", "monthly": "482,600원"},
                    {"area": "38.66㎡", "group": "", "deposit": "3,222,000원", "monthly": "482,600원"}
                  ]'::jsonb,
                 true
               )
 where id = 'gh:949'
   and jsonb_typeof(guide -> 'units') = 'array'
   and coalesce(guide -> 'units' -> 0 ->> 'deposit', '') = '32,600,000원'
   and coalesce(guide -> 'units' -> 0 ->> 'monthly', '') = '434,900원';

commit;
