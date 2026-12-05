-- 공공임대모아 — 정정공고 승계 · 옛 유형 정리 · 후기 문구 정리 (2026-12-05)
--
--   001_home_schema.sql, 005_program_reviews.sql 을 먼저 실행한 뒤 이 파일을 실행한다 (멱등).
--
-- 왜 필요한가 (2026-12-05 아침 점검)
--   1) 정정공고가 원 공고와 두 페이지로 공개됐다 — `lh-2015122300021075`(원본)·`…1111`(정정),
--      `lh-2015122300021036`·`…1135`(정정). 본문이 사실상 같은 중복 페이지라 색인·애드센스 정책에 불리하다.
--   2) 옛 유형 이름 4건이 남아 홈 유형 칩·배지·유형 페이지 숫자가 서로 어긋났다
--      ('공공임대'·'통합공공임대'·'매입임대' — 화면 탭 6종에 없는 이름).
--      기존 행은 content_hash 가 같아 upsert 의 'unchanged' 경로로 빠져 분류가 갱신되지 않았다.
--   3) 정정 표시가 두 번 붙은 제목이 그대로 나갔다 — `(정정공고)(정정공고)대전광역시 유성구 …`.
--   4) 모든 후기 끝에 같은 안내문("금액·기한은 공고문 재확인 권장.")이 붙어 AI 티가 났다.
--
-- 하는 일
--   A0. home_programs.extra 컬럼(001 스키마에는 없다) — 정정판 정보를 남기는 칸
--   A. home_upsert_program — 'unchanged' 일 때도 분류·지역·첨부 본문·보증금/월세를 갱신(다음 수집부터 재발 방지)
--   B. 옛 유형 이름 1회 정리
--   C. 두 번 붙은 정정 표시 1회 정리
--   D. home_supersede_program RPC — 정정공고로 대체된 원 공고를 내리고 정정판을 가리킨다
--   E. 후기 고정 문구 1회 제거 + 거의 같은 글 숨김
--
-- 실행 뒤에는 웹을 다시 배포해야 화면·사이트맵에 반영된다(배포 때 HTML 을 만든다).
-- 이 파일을 실행하지 않아도 사이트는 그대로 돈다 — B·C·E 는 1회 정리, D 는 파이프라인이 없으면 건너뛴다.

-- ── A0. extra 컬럼 — 001 에는 없어서 006 이 처음 만든다 ─────────────
-- home_supersede_program 이 '내린 글'에 정정판 slug·이름을 남기는 칸이고,
-- 상세 페이지(web/app/post/[slug]/page.tsx)가 이 값으로 "정정공고로 대체되었습니다" 를 띄운다.
-- 이 컬럼이 없으면 함수는 만들 때는 통과하고 실행할 때 'column "extra" does not exist'(42703) 로 실패한다
-- — 2026-12-05 라이브 수집 로그에서 확인.
alter table public.home_programs
  add column if not exists extra jsonb not null default '{}'::jsonb;

-- ── A. upsert — 'unchanged' 에서도 분류·지역 갱신 ─────────────────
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
      -- 글이 그대로여도 1차 가공(분류·지역)이 바뀌었으면 화면 값은 맞춰 준다.
      -- (2026-12-04 분류 정규화를 고친 뒤, 기존 행이 이 경로로 빠져 옛 유형 이름이 남았다)
      update public.home_programs
         set views      = greatest(coalesce(views, 0), coalesce((payload->>'views')::int, 0)),
             updated_at = coalesce(nullif(payload->>'updated_at', ''), updated_at),
             category   = coalesce(nullif(payload->>'category', ''), category),
             region     = coalesce(nullif(payload->>'region', ''), region),
             district   = coalesce(nullif(payload->>'district', ''), district),
             -- 첨부 본문·임대조건도 다시 쓴다. content_hash 는 제목·기간·요약·주소만 보므로
             -- 저장 상한을 12,000→40,000자로 늘려도(2026-12-05) 이 경로로 빠져 보증금이 계속 비어 있었다.
             attachments     = case when jsonb_typeof(payload->'attachments') = 'array' then payload->'attachments' else attachments end,
             attachment_text = coalesce(nullif(payload->>'attachment_text', ''), attachment_text),
             attachment_meta = case when jsonb_typeof(payload->'attachment_meta') = 'array' then payload->'attachment_meta' else attachment_meta end,
             attachment_hash = coalesce(nullif(payload->>'attachment_hash', ''), attachment_hash),
             deposit_min     = coalesce((payload->>'deposit_min')::bigint, deposit_min),
             deposit_max     = coalesce((payload->>'deposit_max')::bigint, deposit_max),
             rent_min        = coalesce((payload->>'rent_min')::bigint, rent_min),
             rent_max        = coalesce((payload->>'rent_max')::bigint, rent_max)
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

-- ── B. 옛 유형 이름 1회 정리 ────────────────────────────────────
-- 화면 탭 6종: 행복주택 · 국민임대 · 영구임대 · 매입·전세임대 · 장기전세·안심주택 · 신혼희망타운
-- (pipeline/src/home_data/normalize.py CATEGORY_ALIASES 와 같은 규칙)
update public.home_programs
   set category = case category
     when '매입임대' then '매입·전세임대'
     when '전세임대' then '매입·전세임대'
     when '공공임대' then '국민임대'
     when '통합공공임대' then '국민임대'
     else category end
 where category in ('매입임대', '전세임대', '공공임대', '통합공공임대');

-- ── C. 두 번 붙은 정정 표시 1회 정리 ───────────────────────────
-- (정정공고)(정정공고)대전광역시 유성구 … → (정정공고)대전광역시 유성구 …
update public.home_programs
   set name = coalesce((regexp_match(name, '^\s*(\(정정공고\)|\[정정공고\]|정정공고)'))[1], '')
              || btrim(regexp_replace(name, '^\s*((\(정정공고\)|\[정정공고\]|정정공고)\s*){2,}', ''))
 where name ~ '^\s*((\(정정공고\)|\[정정공고\]|정정공고)\s*){2,}';

update public.home_programs
   set complex_name = coalesce((regexp_match(complex_name, '^\s*(\(정정공고\)|\[정정공고\]|정정공고)'))[1], '')
                      || btrim(regexp_replace(complex_name, '^\s*((\(정정공고\)|\[정정공고\]|정정공고)\s*){2,}', ''))
 where complex_name ~ '^\s*((\(정정공고\)|\[정정공고\]|정정공고)\s*){2,}';

-- ── D. RPC: 정정공고로 대체된 원 공고 내리기 ─────────────────────
-- 같은 공고(시도·시군구·단지·제목)의 정정판이 공개 중이면, 원 공고·지난 정정판을 내린다.
-- 내린 글에는 extra.superseded_by(정정판 slug)를 남겨 상세 페이지가 정정판으로 안내한다.
-- 상세 주소는 그대로 열리고(마감 안내와 같은 soft-delete), 목록·검색·사이트맵에서만 빠진다.
create or replace function public.home_supersede_program(p_ids text[], p_by_slug text, p_by_name text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_done integer := 0;
begin
  if p_ids is null or array_length(p_ids, 1) is null then
    return 0;
  end if;
  update public.home_programs
     set status = 'expired',
         extra  = coalesce(extra, '{}'::jsonb) || jsonb_build_object(
           'superseded_by',   coalesce(p_by_slug, ''),
           'superseded_name', coalesce(p_by_name, ''),
           'superseded_at',   to_jsonb(now())
         )
   where id = any (p_ids)
     and status in ('published', 'draft');
  get diagnostics v_done = row_count;
  return v_done;
end
$$;

-- ── E. 후기 문구 1회 정리 ───────────────────────────────────────
-- 2026-12-05 이전 각색은 모든 글 끝에 같은 안내문을 붙였다 — 그대로 두면 한 사람이 쓴 것처럼 보인다.
update public.home_program_reviews
   set body = btrim(regexp_replace(body, '\s*금액(이나|·)\s*기한은\s*공고문[^.]{0,30}\.\s*$', ''))
 where body ~ '금액(이나|·)\s*기한은\s*공고문[^.]{0,30}\.\s*$';

-- 거의 같은 글(같은 원문을 두 번 각색) — 먼저 올라온 글만 남기고 뒤엣것을 숨긴다.
-- source_key 로는 못 잡는 경우(같은 글이 다른 주소로도 검색됨)라 본문 앞부분으로 판단한다.
update public.home_program_reviews r
   set is_hidden = true
 where r.is_hidden = false
   and exists (
     select 1
       from public.home_program_reviews o
      where o.id <> r.id
        and o.is_hidden = false
        and left(o.body, 80) = left(r.body, 80)
        and o.reviewed_at < r.reviewed_at
   );

-- 확인용 — 실행 뒤 이 세 줄의 숫자가 0, 0, 0 이면 정리가 끝난 상태다.
--   select count(*) from public.home_programs where category in ('매입임대','전세임대','공공임대','통합공공임대');
--   select count(*) from public.home_programs where name ~ '^\s*((\(정정공고\)|\[정정공고\])\s*){2,}';
--   select count(*) from public.home_program_reviews where body ~ '재확인 권장|공고문을 한 번 더 확인';
