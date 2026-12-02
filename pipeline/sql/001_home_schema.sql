-- 공공임대모아(home_project) Supabase 스키마
--
--   Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 실행한다 (멱등 — 여러 번 실행해도 된다).
--   이어서 002_community.sql 을 실행한다.
--
-- ★ 이 파일의 모든 테이블·함수·인덱스·정책·트리거는 `home_` 접두사를 쓴다.
--   복지모아(gov_project)·교원모아(edu_project)와 **같은 Supabase 프로젝트**를 쓰기 때문이다.
--   접두사가 없으면 복지모아의 programs·members 를 그대로 집어 와 두 사이트가 같은 행을 읽고 쓴다.
--   DB 객체 이름을 새로 만들 때도 반드시 home_ 을 붙인다 (예: home_programs, home_members, home_program_stats).
--
-- 설계
--   * home_programs        : 수집한 공사 공고 1건 = 1행. id 는 "source:공고번호" (pipeline models.py)
--   * home_members         : 회원(이메일·소셜). 개인정보 칸은 lib/pii.ts 가 암호문 칸도 함께 쓴다
--   * home_bookmarks       : 찜
--   * home_refine_rules    : 운영자가 고치는 2차 가공 규칙(버전 이력)
--   * home_program_changes : 원문 변경 이력 — 상세 페이지가 읽는다
--   * home_program_staging·home_sync_state : 수집 진행·동기화 상태(운영자 화면)
--   * home_blog_posts      : (선택) 외부 블로그 발행 기록
--
--   RLS
--     - home_programs·home_blog_posts·home_program_changes 는 공개 읽기 정책만 둔다 (anon 키로 읽기).
--     - 회원·찜·규칙·상태 테이블은 RLS 만 켜고 정책을 두지 않는다 → service_role 만 접근(서버 API).
--       그래서 개인정보·운영 데이터가 브라우저 anon 키로 새지 않는다.
--
--   RPC
--     - home_upsert_program(payload jsonb, max_new int) → 'inserted' | 'updated' | 'unchanged' | 'skipped'
--     - home_apply_refined(payload jsonb)  → 'applied' | 'stale' | 'missing'
--     - home_program_stats()               → (category, region, cnt) 공개 글 집계
--     - home_new_today_count()             → 오늘(KST) 새로 공개된 글 수 — 하루 신규 상한 계산용
--     - home_close_expired()               → 마감일이 지난 글을 status='expired' 로 내리고 그 수를 돌려준다
--     - home_refine_queue (view)           → 2차 가공 대기 공고

create extension if not exists pgcrypto;

-- ── 1. home_programs ─────────────────────────────────────────────
create table if not exists public.home_programs (
  id                 text primary key,
  slug               text unique,
  source             text not null,
  source_id          text not null,
  name               text not null,
  -- 공공임대 전용: 공사 코드(LH/SH/GH)·단지명·임대보증금/월임대료 범위(원)
  complex_name       text,
  deposit_min        bigint,
  deposit_max        bigint,
  rent_min           bigint,
  rent_max           bigint,
  url                text,
  category           text,
  subcategory        text,
  region             text default '전국',
  district           text,
  provider_name      text,
  managing_agency    text,
  contact            text,
  target             text,
  amount             text,
  benefit_type       text,
  summary            text,
  apply_method       text,
  apply_start        text,
  apply_end          text,
  deadline           text,
  status             text not null default 'published',
  views              integer not null default 0,
  author             text,
  posted_at          text,
  hashtags           text[] not null default '{}',
  attachments        jsonb not null default '[]'::jsonb,
  attachment_text    text,
  attachment_meta    jsonb not null default '[]'::jsonb,
  attachment_hash    text,
  attachment_summary text,
  content_hash       text,
  content_html       text,
  guide              jsonb,
  documents          text[] not null default '{}',
  pitfalls           jsonb not null default '[]'::jsonb,
  year_changes       jsonb,
  self_check_items   jsonb,
  checklist_docs     jsonb,
  -- 자격 요건(향후 맞춤 안내용) — 지금은 비워 둔다
  elig_age_min       integer,
  elig_age_max       integer,
  elig_income_max    numeric,
  elig_household_min integer,
  elig_household_max integer,
  elig_regions       text[],
  elig_requires      text[],
  elig_excludes      text[],
  elig_needs_check   text[],
  elig_confidence    text,
  elig_basis         text,
  collected_at       text,
  source_updated_at  text,
  registered_at      text,
  updated_at         text,
  refined_at         timestamptz,
  created_at         timestamptz not null default now(),
  deleted_at         timestamptz
);

alter table public.home_programs add column if not exists complex_name text;
alter table public.home_programs add column if not exists deposit_min bigint;
alter table public.home_programs add column if not exists deposit_max bigint;
alter table public.home_programs add column if not exists rent_min bigint;
alter table public.home_programs add column if not exists rent_max bigint;

create index if not exists home_programs_status_created_idx on public.home_programs (status, created_at desc);
create index if not exists home_programs_category_idx on public.home_programs (category);
create index if not exists home_programs_region_idx on public.home_programs (region);
create index if not exists home_programs_agency_idx on public.home_programs (provider_name);
create index if not exists home_programs_deposit_idx on public.home_programs (deposit_min);
create index if not exists home_programs_slug_idx on public.home_programs (slug);
create unique index if not exists home_programs_source_source_id_idx on public.home_programs (source, source_id);

alter table public.home_programs enable row level security;
drop policy if exists "home_programs public read" on public.home_programs;
create policy "home_programs public read" on public.home_programs
  for select to anon, authenticated
  using (status in ('published', 'draft'));

-- ── 2. home_members ──────────────────────────────────────────────
create table if not exists public.home_members (
  id                  uuid primary key default gen_random_uuid(),
  email               text unique,
  name                text,
  phone               text,
  password_hash       text,
  active              boolean default true,
  social_provider     text default 'email',
  social_id           text,
  email_notify        boolean default false,
  sms_notify          boolean default false,
  is_admin            boolean not null default false,
  email_enc           text,
  email_lookup        text,
  name_enc            text,
  phone_enc           text,
  agreed_at           timestamptz,
  marketing_agreed_at timestamptz,
  overseas_agreed_at  timestamptz,
  age_confirmed_at    timestamptz,
  last_login_at       date,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index if not exists home_members_email_lookup_idx on public.home_members (email_lookup);
create index if not exists home_members_social_idx on public.home_members (social_provider, social_id);
alter table public.home_members enable row level security;

-- ── 3. home_bookmarks (찜) ───────────────────────────────────────
create table if not exists public.home_bookmarks (
  member_id  uuid not null references public.home_members (id) on delete cascade,
  program_id text not null references public.home_programs (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (member_id, program_id)
);
create index if not exists home_bookmarks_program_idx on public.home_bookmarks (program_id);
alter table public.home_bookmarks enable row level security;

-- ── 4. home_refine_rules (운영자 규칙 버전) ───────────────────────
create table if not exists public.home_refine_rules (
  id         bigserial primary key,
  body       text not null,
  version    text not null,
  note       text,
  is_current boolean not null default false,
  created_by text,
  created_at timestamptz not null default now()
);
create unique index if not exists home_refine_rules_current_idx on public.home_refine_rules (is_current) where is_current;
alter table public.home_refine_rules enable row level security;

insert into public.home_refine_rules (body, version, note, is_current, created_by)
select '# 공공임대모아 2차 가공 규칙

- 공고문에 없는 값은 만들지 않는다. 못 뽑은 칸은 비운다.
- 보증금·월세는 공고문의 임대조건 표에 적힌 값만 쓰고, 주택형이 여러 개면 범위로 표시한다.
- 소득·자산·자동차 기준은 원문 문장을 그대로 옮긴다 (퍼센트·금액을 계산해서 바꾸지 않는다).
- 일정은 공고문에 적힌 날짜 표기를 그대로 쓴다.
- 함정 TOP3 는 원문에 근거 문장이 있는 것만 올린다.
- 첨부 서식 이름은 원문 파일명 그대로 (다운로드 링크는 guide.forms).', '1', '초기 규칙', true, 'system'
where not exists (select 1 from public.home_refine_rules);

-- ── 5. home_program_changes (원문 변경 이력) ─────────────────────
create table if not exists public.home_program_changes (
  id         bigserial primary key,
  program_id text not null references public.home_programs (id) on delete cascade,
  field      text not null,
  before     text,
  after      text,
  changed_at timestamptz not null default now()
);
create index if not exists home_program_changes_program_idx on public.home_program_changes (program_id, changed_at desc);
alter table public.home_program_changes enable row level security;
drop policy if exists "home_program_changes public read" on public.home_program_changes;
create policy "home_program_changes public read" on public.home_program_changes
  for select to anon, authenticated using (true);

-- ── 6. home_blog_posts (선택 — 외부 블로그 발행 기록) ─────────────
create table if not exists public.home_blog_posts (
  id               uuid primary key default gen_random_uuid(),
  title            text,
  slug             text unique,
  content_html     text,
  meta_description text,
  category         text,
  amount           text,
  target           text,
  url              text,
  status           text default 'draft',
  blogger_url      text,
  program_id       text references public.home_programs (id) on delete set null,
  published_at     timestamptz,
  created_at       timestamptz not null default now()
);
alter table public.home_blog_posts enable row level security;
drop policy if exists "home_blog_posts public read" on public.home_blog_posts;
create policy "home_blog_posts public read" on public.home_blog_posts
  for select to anon, authenticated using (status = 'published');

-- ── 7. 운영자 화면이 읽는 상태 테이블 ───────────────────────
create table if not exists public.home_program_staging (
  id         bigserial primary key,
  program_id text,
  source     text,
  stage      text,
  note       text,
  created_at timestamptz not null default now()
);
alter table public.home_program_staging enable row level security;

create table if not exists public.home_sync_state (
  source       text primary key,
  last_success timestamptz,
  last_error   text,
  updated_at   timestamptz not null default now()
);
alter table public.home_sync_state enable row level security;

create table if not exists public.home_user_profiles (
  member_id uuid primary key references public.home_members (id) on delete cascade,
  region    text,
  created_at timestamptz not null default now()
);
alter table public.home_user_profiles enable row level security;

create table if not exists public.home_alert_settings (
  member_id  uuid primary key references public.home_members (id) on delete cascade,
  email_on   boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.home_alert_settings enable row level security;

create table if not exists public.home_collect_runs (
  id          bigserial primary key,
  source      text,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  inserted    integer default 0,
  updated     integer default 0,
  unchanged   integer default 0,
  errors      integer default 0,
  note        text
);
alter table public.home_collect_runs enable row level security;

-- ── 8. RPC: 수집 결과 멱등 적재 ─────────────────────────────
-- max_new: 오늘(KST) 새로 공개할 수 있는 최대 건수. 0 이면 제한 없음(기본 30).
--          이미 있는 글의 갱신은 이 값과 상관없이 항상 반영한다 — 상한은 "새 글"에만 건다.
--          상한을 넘은 새 글은 'skipped' 로 돌려주고 넣지 않는다.
--          (예전 1인자 판이 있는 DB 에서도 돌도록 아래에서 먼저 지운다 — 기본값이 있어 1인자 호출도 이 함수로 간다)
drop function if exists public.home_upsert_program(jsonb);

create or replace function public.home_upsert_program(payload jsonb, max_new integer default 30)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id      text := nullif(payload->>'id', '');
  v_hash    text := coalesce(payload->>'content_hash', '');
  v_existing public.home_programs;
begin
  if v_id is null then
    raise exception 'home_upsert_program: id 가 없습니다';
  end if;

  select * into v_existing from public.home_programs where id = v_id;

  if found then
    if coalesce(v_existing.content_hash, '') = v_hash and v_hash <> '' then
      update public.home_programs
         set views = greatest(coalesce(views, 0), coalesce((payload->>'views')::int, 0)),
             updated_at = coalesce(nullif(payload->>'updated_at', ''), updated_at)
       where id = v_id;
      return 'unchanged';
    end if;

    update public.home_programs set
      slug               = coalesce(nullif(payload->>'slug', ''), slug),
      source             = coalesce(nullif(payload->>'source', ''), source),
      source_id          = coalesce(nullif(payload->>'source_id', ''), source_id),
      name               = coalesce(nullif(payload->>'name', ''), name),
      url                = coalesce(nullif(payload->>'url', ''), url),
      category           = coalesce(nullif(payload->>'category', ''), category),
      region             = coalesce(nullif(payload->>'region', ''), region),
      district           = coalesce(nullif(payload->>'district', ''), district),
      complex_name       = coalesce(nullif(payload->>'complex_name', ''), complex_name),
      deposit_min        = coalesce((payload->>'deposit_min')::bigint, deposit_min),
      deposit_max        = coalesce((payload->>'deposit_max')::bigint, deposit_max),
      rent_min           = coalesce((payload->>'rent_min')::bigint, rent_min),
      rent_max           = coalesce((payload->>'rent_max')::bigint, rent_max),
      provider_name      = coalesce(nullif(payload->>'provider_name', ''), provider_name),
      managing_agency    = coalesce(nullif(payload->>'managing_agency', ''), managing_agency),
      contact            = coalesce(nullif(payload->>'contact', ''), contact),
      target             = coalesce(nullif(payload->>'target', ''), target),
      amount             = coalesce(nullif(payload->>'amount', ''), amount),
      summary            = coalesce(nullif(payload->>'summary', ''), summary),
      apply_method       = coalesce(nullif(payload->>'apply_method', ''), apply_method),
      apply_start        = nullif(payload->>'apply_start', ''),
      apply_end          = nullif(payload->>'apply_end', ''),
      deadline           = nullif(payload->>'deadline', ''),
      status             = coalesce(nullif(payload->>'status', ''), status),
      views              = greatest(coalesce(views, 0), coalesce((payload->>'views')::int, 0)),
      author             = coalesce(nullif(payload->>'author', ''), author),
      posted_at          = coalesce(nullif(payload->>'posted_at', ''), posted_at),
      hashtags           = coalesce((select array_agg(value) from jsonb_array_elements_text(payload->'hashtags') as t(value)), hashtags),
      attachments        = coalesce(payload->'attachments', attachments),
      attachment_text    = coalesce(nullif(payload->>'attachment_text', ''), attachment_text),
      attachment_meta    = coalesce(payload->'attachment_meta', attachment_meta),
      attachment_hash    = coalesce(nullif(payload->>'attachment_hash', ''), attachment_hash),
      content_hash       = coalesce(nullif(payload->>'content_hash', ''), content_hash),
      content_html       = coalesce(nullif(payload->>'content_html', ''), content_html),
      collected_at       = coalesce(nullif(payload->>'collected_at', ''), collected_at),
      source_updated_at  = coalesce(nullif(payload->>'source_updated_at', ''), source_updated_at),
      registered_at      = coalesce(nullif(payload->>'registered_at', ''), registered_at),
      updated_at         = coalesce(nullif(payload->>'updated_at', ''), updated_at)
    where id = v_id;
    return 'updated';
  end if;

  -- 하루 신규 상한 — 새 글만 막고, 이미 있는 글 갱신은 위에서 이미 끝났다
  if coalesce(max_new, 0) > 0 and public.home_new_today_count() >= max_new then
    return 'skipped';
  end if;

  insert into public.home_programs (
    id, slug, source, source_id, name, url, category, region, district, complex_name,
    deposit_min, deposit_max, rent_min, rent_max, provider_name, managing_agency,
    contact, target, amount, summary, apply_method, apply_start, apply_end, deadline, status,
    views, author, posted_at, hashtags, attachments, attachment_text, attachment_meta,
    attachment_hash, content_hash, content_html, collected_at, source_updated_at, registered_at, updated_at
  ) values (
    v_id,
    coalesce(nullif(payload->>'slug', ''), 'home-' || v_id),
    coalesce(nullif(payload->>'source', ''), 'unknown'),
    coalesce(nullif(payload->>'source_id', ''), v_id),
    coalesce(nullif(payload->>'name', ''), '(제목 없음)'),
    nullif(payload->>'url', ''),
    nullif(payload->>'category', ''),
    coalesce(nullif(payload->>'region', ''), '전국'),
    nullif(payload->>'district', ''),
    nullif(payload->>'complex_name', ''),
    (payload->>'deposit_min')::bigint,
    (payload->>'deposit_max')::bigint,
    (payload->>'rent_min')::bigint,
    (payload->>'rent_max')::bigint,
    nullif(payload->>'provider_name', ''),
    nullif(payload->>'managing_agency', ''),
    nullif(payload->>'contact', ''),
    nullif(payload->>'target', ''),
    nullif(payload->>'amount', ''),
    nullif(payload->>'summary', ''),
    nullif(payload->>'apply_method', ''),
    nullif(payload->>'apply_start', ''),
    nullif(payload->>'apply_end', ''),
    nullif(payload->>'deadline', ''),
    coalesce(nullif(payload->>'status', ''), 'published'),
    coalesce((payload->>'views')::int, 0),
    nullif(payload->>'author', ''),
    nullif(payload->>'posted_at', ''),
    coalesce((select array_agg(value) from jsonb_array_elements_text(payload->'hashtags') as t(value)), '{}'),
    coalesce(payload->'attachments', '[]'::jsonb),
    nullif(payload->>'attachment_text', ''),
    coalesce(payload->'attachment_meta', '[]'::jsonb),
    nullif(payload->>'attachment_hash', ''),
    nullif(payload->>'content_hash', ''),
    nullif(payload->>'content_html', ''),
    nullif(payload->>'collected_at', ''),
    nullif(payload->>'source_updated_at', ''),
    nullif(payload->>'registered_at', ''),
    nullif(payload->>'updated_at', '')
  );
  return 'inserted';
end
$$;

-- ── 9. RPC: 2차 가공 반영 ───────────────────────────────────
create or replace function public.home_apply_refined(payload jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id   text := nullif(payload->>'id', '');
  v_row  public.home_programs;
begin
  if v_id is null then
    return 'missing';
  end if;
  select * into v_row from public.home_programs where id = v_id;
  if not found then
    return 'missing';
  end if;
  if coalesce(nullif(payload->>'content_hash', ''), '') <> coalesce(v_row.content_hash, '') then
    return 'stale';
  end if;

  update public.home_programs set
    attachment_summary = coalesce(nullif(payload->>'attachment_summary', ''), attachment_summary),
    amount             = coalesce(nullif(payload->>'amount', ''), amount),
    target             = coalesce(nullif(payload->>'target', ''), target),
    checklist_docs     = coalesce(payload->'checklist_docs', checklist_docs),
    pitfalls           = coalesce(payload->'pitfalls', pitfalls),
    guide              = coalesce(payload->'guide', guide),
    refined_at         = now()
  where id = v_id;
  return 'applied';
end
$$;

-- ── 10. 가공 대기열 view ────────────────────────────────────
create or replace view public.home_refine_queue as
select *
  from public.home_programs
 where status in ('published', 'draft')
   and (
     guide is null
     or coalesce(guide->>'attachment_hash', '') is distinct from coalesce(attachment_hash, '')
   )
 order by views desc, created_at desc
 limit 200;

-- ── 11. 공개 집계 ───────────────────────────────────────────
create or replace function public.home_program_stats()
returns table (category text, region text, cnt bigint)
language sql
stable
security definer
set search_path = public
as $$
  select p.category, p.region, count(*)::bigint
    from public.home_programs p
   where p.status in ('published', 'draft')
   group by p.category, p.region;
$$;

revoke all on function public.home_program_stats() from public;
grant execute on function public.home_program_stats() to anon, authenticated;

-- ── 12. 하루 신규 공개 수 (수집 상한) ───────────────────────
-- pipeline 의 apply-refined 가 이 값으로 "오늘 몇 건까지 새로 공개할지"를 정한다(--max-new, 기본 30).
-- created_at 은 timestamptz 라 KST 자정(00:00+09)을 기준으로 센다 — 서버(UTC) 날짜로 세면
-- 한국 시간 오전 9시 이전에 넣은 글이 전날로 잡혀 상한이 두 배로 풀린다.
create or replace function public.home_new_today_count()
returns bigint
language sql
stable
security definer
set search_path = public
as $$
  select count(*)::bigint
    from public.home_programs
   where status in ('published', 'draft')
     and created_at >= date_trunc('day', now() at time zone 'Asia/Seoul') at time zone 'Asia/Seoul';
$$;

revoke all on function public.home_new_today_count() from public;

-- ── 13. 마감된 공고 자동 내림 ───────────────────────────────
-- 수집은 매일 07:30 에 도는 30건뿐이라, 수집에서 밀려난 공고는 마감일이 지나도 status='published' 로
-- 남아 목록에 계속 뜬다. 반영 작업 끝에 이 함수를 한 번 불러 마감일 지난 글을 내린다.
--   · 내리는 상태: published · draft → expired (화면은 lib/program-status.ts 의 비노출 상태)
--   · 기준 날짜: apply_end(접수 마감일), 없으면 deadline. 둘 다 YYYY-MM-DD 로 정규화된 값만 본다
--     ("상시", "예산 소진 시" 같은 글은 내리지 않는다).
create or replace function public.home_close_expired()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today text := to_char(now() at time zone 'Asia/Seoul', 'YYYY-MM-DD');
  v_count integer;
begin
  update public.home_programs
     set status = 'expired',
         updated_at = now()
   where status in ('published', 'draft')
     and case
           when coalesce(apply_end, '') ~ '^\d{4}-\d{2}-\d{2}$' then apply_end < v_today
           when coalesce(deadline, '') ~ '^\d{4}-\d{2}-\d{2}$' then deadline < v_today
           else false
         end;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

revoke all on function public.home_close_expired() from public;

-- ── 14. grants ──────────────────────────────────────────────
grant usage on schema public to anon, authenticated;
grant select on public.home_programs, public.home_blog_posts, public.home_program_changes to anon, authenticated;
