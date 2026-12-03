-- 공공임대모아 — 실제 청약·입주 후기·팁 (블로그 수집 → 1인칭 각색)
--
--   001_home_schema.sql, 002_community.sql 을 먼저 실행한 뒤 이 파일을 실행한다 (멱등).
--
-- 무엇을 담나
--   home_program_reviews — 공개 블로그에서 읽은 청약·입주 경험을 **다시 쓴** 후기·팁 1건 = 1행.
--     · program_id 가 있으면 공고 상세(/post/[slug])의 "현장 후기·신청 팁" 에 붙는다.
--     · 없으면 게시판(/community)의 현장 후기 칸에만 보인다.
--     · source_key(원문 주소 sha1 앞 16자)로 같은 글을 두 번 올리지 않는다.
--
-- 왜 source_* 를 따로 두나
--   원문을 그대로 옮기지 않고 다시 쓴 글이지만, 나중에 "이 팁이 어디서 왔나" 를 확인할 수 있어야 한다.
--   다만 **화면·API 로는 내보내지 않는다** — 공공임대모아는 출처를 싣지 않는다(2026-11-25 사용자 기준).
--   그래서 테이블은 service_role 만 읽고, 공개 읽기는 아래 view 로만 한다.
--
-- 안전성
--   · 이 파일을 실행하지 않아도 사이트는 그대로 돈다 — web/lib/reviews.ts 가 "테이블 없음"을 빈 목록으로 읽는다.
--   · 멱등: if not exists / or replace — 다시 실행해도 무해.

create extension if not exists pgcrypto;

create table if not exists public.home_program_reviews (
  id           uuid primary key default gen_random_uuid(),
  program_id   text references public.home_programs (id) on delete set null,
  program_name text,
  program_slug text,
  topic        text not null,
  kind         text not null default 'tip' check (kind in ('tip', 'review')),
  voice        text,
  headline     text not null,
  body         text not null,
  -- rule = 파이프라인 규칙 각색 / ai = AI 2차 가공이 다시 쓴 글
  confidence   text not null default 'rule' check (confidence in ('rule', 'ai')),
  source_key   text not null,
  source_site  text,
  source_title text,
  source_url   text,
  source_date  text,
  source_chars integer,
  is_hidden    boolean not null default false,
  reviewed_at  timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz
);

create unique index if not exists home_program_reviews_source_key_idx on public.home_program_reviews (source_key);
create index if not exists home_program_reviews_program_idx on public.home_program_reviews (program_id, reviewed_at desc);
create index if not exists home_program_reviews_topic_idx on public.home_program_reviews (topic, reviewed_at desc);

alter table public.home_program_reviews enable row level security;
-- 정책을 두지 않는다 → service_role 만 직접 읽고 쓴다. 공개는 아래 view 로만.

-- ── 공개 view: 원문 출처(source_*)를 빼고 화면에 필요한 칸만 ─────────────
create or replace view public.home_program_reviews_public as
select id, program_id, program_name, program_slug, topic, kind, voice, headline, body, confidence, reviewed_at
  from public.home_program_reviews
 where is_hidden = false;

revoke all on public.home_program_reviews_public from public;
grant select on public.home_program_reviews_public to anon, authenticated;

-- ── RPC: 후기 1건 멱등 적재 ────────────────────────────────────────
create or replace function public.home_upsert_review(payload jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_key      text := nullif(payload->>'source_key', '');
  v_program  text := nullif(payload->>'program_id', '');
  v_existing public.home_program_reviews;
begin
  if v_key is null then
    raise exception 'home_upsert_review: source_key 가 없습니다';
  end if;
  if coalesce(payload->>'headline', '') = '' or coalesce(payload->>'body', '') = '' then
    raise exception 'home_upsert_review: headline·body 가 필요합니다';
  end if;
  -- 공개되지 않아 DB 에 없는 공고를 가리키면 FK 오류가 난다 — 그때는 게시판에만 붙인다
  if v_program is not null and not exists (select 1 from public.home_programs where id = v_program) then
    v_program := null;
  end if;

  select * into v_existing from public.home_program_reviews where source_key = v_key;

  if found then
    -- 같은 원문으로 다시 돌았는데 내용이 같으면 아무것도 쓰지 않는다
    if v_existing.headline = payload->>'headline'
       and v_existing.body = payload->>'body'
       and coalesce(v_existing.program_id, '') = coalesce(v_program, '') then
      return 'unchanged';
    end if;
    update public.home_program_reviews set
      program_id   = coalesce(v_program, program_id),
      program_name = coalesce(nullif(payload->>'program_name', ''), program_name),
      program_slug = coalesce(nullif(payload->>'program_slug', ''), program_slug),
      topic        = coalesce(nullif(payload->>'topic', ''), topic),
      kind         = coalesce(nullif(payload->>'kind', ''), kind),
      voice        = coalesce(nullif(payload->>'voice', ''), voice),
      headline     = payload->>'headline',
      body         = payload->>'body',
      confidence   = coalesce(nullif(payload->>'confidence', ''), confidence),
      source_site  = coalesce(nullif(payload->>'source_site', ''), source_site),
      source_title = coalesce(nullif(payload->>'source_title', ''), source_title),
      source_url   = coalesce(nullif(payload->>'source_url', ''), source_url),
      source_date  = coalesce(nullif(payload->>'source_date', ''), source_date),
      source_chars = coalesce((payload->>'source_chars')::int, source_chars),
      reviewed_at  = now(),
      updated_at   = now()
    where source_key = v_key;
    return 'updated';
  end if;

  insert into public.home_program_reviews (
    program_id, program_name, program_slug, topic, kind, voice, headline, body, confidence,
    source_key, source_site, source_title, source_url, source_date, source_chars, reviewed_at
  ) values (
    v_program,
    nullif(payload->>'program_name', ''),
    nullif(payload->>'program_slug', ''),
    coalesce(nullif(payload->>'topic', ''), 'general'),
    coalesce(nullif(payload->>'kind', ''), 'tip'),
    nullif(payload->>'voice', ''),
    payload->>'headline',
    payload->>'body',
    coalesce(nullif(payload->>'confidence', ''), 'rule'),
    v_key,
    nullif(payload->>'source_site', ''),
    nullif(payload->>'source_title', ''),
    nullif(payload->>'source_url', ''),
    nullif(payload->>'source_date', ''),
    (payload->>'source_chars')::int,
    now()
  );
  return 'inserted';
end
$$;

revoke all on function public.home_upsert_review(jsonb) from public, anon, authenticated;
grant execute on function public.home_upsert_review(jsonb) to service_role;

-- ── 운영자 화면에서 수집·각색 상태를 볼 때 쓰는 집계 ───────────────────
create or replace function public.home_review_stats()
returns table (topic text, total bigint, ai bigint)
language sql
stable
security definer
set search_path = public
as $$
  select topic, count(*)::bigint, count(*) filter (where confidence = 'ai')::bigint
    from public.home_program_reviews
   where is_hidden = false
   group by topic;
$$;

revoke all on function public.home_review_stats() from public;
grant execute on function public.home_review_stats() to anon, authenticated;
