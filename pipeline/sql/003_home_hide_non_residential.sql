-- 003 — 이미 들어간 비주거 공고 내리기 + 원문 JS 조각 요약 지우기
--
-- 수집 규칙(pipeline/src/home_data/normalize.py 의 is_non_residential)을 이미 적재된 행에
-- 한 번 소급 적용한다. 앞으로 수집되는 건은 파이프라인이 거르므로 이 SQL 은 일회성 정리다.
--
--   · 비주거 공고: 상가·점포 분양, 개찰·낙찰 결과, 채용·면접심사 등 → status = 'expired'
--     ('expired' 는 화면에서 내리는 소프트 삭제다 — 목록·검색·사이트맵에서 빠지고 상세 주소만
--      "마감된 공고" 안내로 남는다. 되살리려면 status = 'published' 로 되돌리면 된다.)
--   · 원문 JS 조각이 요약으로 굳은 행 → summary 비우기 (다음 수집·가공에서 다시 채워진다)
--
-- Supabase SQL Editor 에서 **1) 확인 → 2) 적용** 순서로 실행한다.

-- ── 1) 먼저 확인: 어떤 글이 내려갈지 ─────────────────────────────
-- 2026-12-02 확인된 실제 행
--   sh-314250  마곡엠밸리 17단지 내 상가(1차수) 분양 개찰결과 및 계약체결 안내
--   sh-314201  2027년 관악동작주거안심종합센터 희망돌보미 면접심사 공고
with base as (
  select id, slug, name, status,
         regexp_replace(name, '상가\s*주택|주상복합|상가·주택|상가/주택', '주택', 'g') as t
    from public.home_programs
   where status in ('published', 'draft')
), flagged as (
  -- 주거 공고 제목에는 거의 나오지 않는 말 — 있으면 비주거
  select '상가·개찰·채용 등 주거 무관' as reason, id, slug, name, status
    from base
   where t ~* '상가|점포|근린생활시설|근생시설|상업시설|업무시설|개찰|낙찰|유찰|입찰|투찰|견적|물품구매|채용|구인|응시|면접|돌보미|인력모집|직원모집|근로자모집'
  union all
  -- 주거 표시(입주자·임대주택·행복주택 …)가 없을 때만 비주거로 본다
  select '주거 표시 없는 시설·용역' as reason, id, slug, name, status
    from base
   where t !~* '상가|점포|근린생활시설|근생시설|상업시설|업무시설|개찰|낙찰|유찰|입찰|투찰|견적|물품구매|채용|구인|응시|면접|돌보미|인력모집|직원모집|근로자모집'
     and t ~* '토지분양|대지|임야|주차장|옥외광고|광고물|창고|공장용지|용역|보상|청소|경비|시설공사|공사발주'
     and t !~* '입주자|입주민|예비입주자|입주자격|임대주택|공공임대|공공주택|행복주택|국민임대|영구임대|매입임대|전세임대|신혼희망타운|안심주택|고령자복지주택|통합공공임대|사회주택|든든전세|주거안심|잔여세대|선계약|당첨자|주택|임대|분양전환'
)
select reason, slug, status, name from flagged order by name;

-- 원문 JS 조각이 섞인 요약 — 2026-12-02 확인된 행: lh-2015122300021124
select slug, left(summary, 80) as summary_head
  from public.home_programs
 where summary ~* 'function\s+[A-Za-z_$]|var\s+[A-Za-z_$]+\s*=|document\.|window\.|javascript:';

-- ── 2) 적용 ────────────────────────────────────────────────
-- (1) 비주거 공고 내리기
with base as (
  select id,
         regexp_replace(name, '상가\s*주택|주상복합|상가·주택|상가/주택', '주택', 'g') as t
    from public.home_programs
   where status in ('published', 'draft')
), flagged as (
  select id from base
   where t ~* '상가|점포|근린생활시설|근생시설|상업시설|업무시설|개찰|낙찰|유찰|입찰|투찰|견적|물품구매|채용|구인|응시|면접|돌보미|인력모집|직원모집|근로자모집'
  union
  select id from base
   where t !~* '상가|점포|근린생활시설|근생시설|상업시설|업무시설|개찰|낙찰|유찰|입찰|투찰|견적|물품구매|채용|구인|응시|면접|돌보미|인력모집|직원모집|근로자모집'
     and t ~* '토지분양|대지|임야|주차장|옥외광고|광고물|창고|공장용지|용역|보상|청소|경비|시설공사|공사발주'
     and t !~* '입주자|입주민|예비입주자|입주자격|임대주택|공공임대|공공주택|행복주택|국민임대|영구임대|매입임대|전세임대|신혼희망타운|안심주택|고령자복지주택|통합공공임대|사회주택|든든전세|주거안심|잔여세대|선계약|당첨자|주택|임대|분양전환'
)
update public.home_programs p
   set status = 'expired',
       updated_at = now()
  from flagged f
 where p.id = f.id;

-- (2) JS 조각이 섞인 요약 비우기
--     요약은 다음 수집에서 원문으로 다시 만든다. 그 전까지 카드에는 요약 없이 제목만 나온다
--     (코드가 찍히는 것보다 낫다). 급하면 파이프라인 `collect` 를 다시 돌리면 된다.
update public.home_programs
   set summary = '',
       updated_at = now()
 where summary ~* 'function\s+[A-Za-z_$]|var\s+[A-Za-z_$]+\s*=|document\.|window\.|javascript:';

-- (3) guide.schedule.입주예정 에 JS 조각이 들어간 경우 지운다 (LH '지도보기' 함수)
update public.home_programs
   set guide = jsonb_set(guide, '{schedule}', (guide -> 'schedule') - '입주예정'),
       updated_at = now()
 where guide -> 'schedule' ->> '입주예정' ~* 'function|javascript:|var\s+[A-Za-z_$]+\s*=';

-- ── 3) 확인 ────────────────────────────────────────────────
select status, count(*) from public.home_programs group by status order by status;

-- 되살리기(필요하면): update public.home_programs set status = 'published', updated_at = now() where slug = '...';
