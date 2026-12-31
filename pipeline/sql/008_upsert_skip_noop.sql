-- 공공임대모아 — upsert 의 'unchanged' 경로에서 바뀐 칸이 없으면 행을 다시 쓰지 않는다 (2027-01-01)
--
--   001_home_schema.sql ~ 007_upsert_unchanged_fields.sql 을 먼저 실행한 뒤 이 파일을 실행한다 (멱등).
--   이 파일은 007 의 home_upsert_program 을 대체한다 — 007 이후에 실행해야 한다.
--
-- 왜 필요한가
--   2026-12-30 Supabase 가 디스크 IO 경고를 보냈다. pg_stat_statements 로 보면 쓰기(WAL)가 가장 큰
--   호출이 home_upsert_program 이었다 — 1,460번에 약 116MB, 한 번에 약 80KB.
--   수집이 같은 글을 다시 올리면 지문이 같아 'unchanged' 경로로 빠지는데, 007 은 그 경로에서도
--   항상 UPDATE 를 했다. 첨부 본문(attachment_text, 평균 약 91KB)·첨부 목록을 payload 값으로 다시 넣으니
--   값이 같아도 TOAST 가 새로 써지고 죽은 행이 쌓였다.
--   → 바꿀 칸이 하나라도 있을 때만 UPDATE 한다. 첨부 세 칸은 값이 다를 때만 새 값으로 바꾸고,
--     같으면 저장된 값을 그대로 둬서 TOAST 를 다시 쓰지 않는다.
--   반환값('unchanged'·'updated'·'inserted'·'skipped')과 007 의 정정 규칙(빈 값은 지우지 않음,
--   2차 가공 칸은 건드리지 않음)은 그대로다. 'updated'·'inserted' 경로는 바꾸지 않았다.

-- 1인자 옛 판이 남아 있으면 1인자 호출이 그쪽으로 붙는다 — 먼저 지운다(006 과 같은 이유).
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
  v_changed  boolean;
begin
  if v_id is null then
    raise exception 'home_upsert_program: id 가 없습니다';
  end if;

  select * into v_existing from public.home_programs where id = v_id;

  if found then
    if coalesce(v_existing.content_hash, '') = v_hash and v_hash <> '' then
      -- 글이 그대로여도 1차 가공(분류·지역·기간)이 바뀌었으면 화면 값은 맞춰 준다.
      -- (2026-12-04 분류 정규화를 고친 뒤, 기존 행이 이 경로로 빠져 옛 유형 이름이 남았다)
      -- 바뀐 칸이 하나도 없으면 행을 다시 쓰지 않는다(2027-01-01, 디스크 IO 경고 대응).
      -- 예전에는 매일 같은 첨부 본문(행당 평균 약 91KB)을 다시 써서 WAL·TOAST 쓰기가 가장 컸다.
      v_changed :=
           greatest(coalesce(v_existing.views, 0), coalesce((payload->>'views')::int, 0)) is distinct from v_existing.views
        or coalesce(nullif(payload->>'updated_at', ''), v_existing.updated_at) is distinct from v_existing.updated_at
        or coalesce(nullif(payload->>'category', ''), v_existing.category) is distinct from v_existing.category
        or coalesce(nullif(payload->>'region', ''), v_existing.region) is distinct from v_existing.region
        or coalesce(nullif(payload->>'district', ''), v_existing.district) is distinct from v_existing.district
        or coalesce(nullif(payload->>'complex_name', ''), v_existing.complex_name) is distinct from v_existing.complex_name
        or coalesce(nullif(payload->>'apply_method', ''), v_existing.apply_method) is distinct from v_existing.apply_method
        or coalesce(nullif(payload->>'apply_start', ''), v_existing.apply_start) is distinct from v_existing.apply_start
        or coalesce(nullif(payload->>'apply_end', ''), v_existing.apply_end) is distinct from v_existing.apply_end
        or coalesce(nullif(payload->>'deadline', ''), v_existing.deadline) is distinct from v_existing.deadline
        or coalesce(nullif(payload->>'contact', ''), v_existing.contact) is distinct from v_existing.contact
        or coalesce(nullif(payload->>'provider_name', ''), v_existing.provider_name) is distinct from v_existing.provider_name
        or coalesce(nullif(payload->>'managing_agency', ''), v_existing.managing_agency) is distinct from v_existing.managing_agency
        or coalesce(nullif(payload->>'attachment_hash', ''), v_existing.attachment_hash) is distinct from v_existing.attachment_hash
        or coalesce(nullif(payload->>'attachment_text', ''), v_existing.attachment_text) is distinct from v_existing.attachment_text
        or (jsonb_typeof(payload->'attachments') = 'array' and payload->'attachments' is distinct from v_existing.attachments)
        or (jsonb_typeof(payload->'attachment_meta') = 'array' and payload->'attachment_meta' is distinct from v_existing.attachment_meta)
        or coalesce((payload->>'deposit_min')::bigint, v_existing.deposit_min) is distinct from v_existing.deposit_min
        or coalesce((payload->>'deposit_max')::bigint, v_existing.deposit_max) is distinct from v_existing.deposit_max
        or coalesce((payload->>'rent_min')::bigint, v_existing.rent_min) is distinct from v_existing.rent_min
        or coalesce((payload->>'rent_max')::bigint, v_existing.rent_max) is distinct from v_existing.rent_max;

      if v_changed then
        update public.home_programs
           set views      = greatest(coalesce(views, 0), coalesce((payload->>'views')::int, 0)),
               updated_at = coalesce(nullif(payload->>'updated_at', ''), updated_at),
               category   = coalesce(nullif(payload->>'category', ''), category),
               region     = coalesce(nullif(payload->>'region', ''), region),
               district   = coalesce(nullif(payload->>'district', ''), district),
               complex_name = coalesce(nullif(payload->>'complex_name', ''), complex_name),
               apply_method = coalesce(nullif(payload->>'apply_method', ''), apply_method),
               -- 신청 기간 — 첨부 공고문·해설에서 채운 값이 여기로 들어온다(2026-12-09 옥류서원).
               -- 새 값이 비어 있으면(NULL·'') 저장된 값을 지우지 않는다.
               apply_start = coalesce(nullif(payload->>'apply_start', ''), apply_start),
               apply_end   = coalesce(nullif(payload->>'apply_end', ''), apply_end),
               deadline    = coalesce(nullif(payload->>'deadline', ''), deadline),
               contact      = coalesce(nullif(payload->>'contact', ''), contact),
               provider_name   = coalesce(nullif(payload->>'provider_name', ''), provider_name),
               managing_agency = coalesce(nullif(payload->>'managing_agency', ''), managing_agency),
               -- 첨부 본문·임대조건도 다시 쓴다. content_hash 는 제목·기간·요약·주소만 보므로
               -- 저장 상한을 12,000→40,000자로 늘려도(2026-12-05) 이 경로로 빠져 보증금이 계속 비어 있었다.
               attachments     = case when jsonb_typeof(payload->'attachments') = 'array' and payload->'attachments' is distinct from attachments then payload->'attachments' else attachments end,
               attachment_text = case when coalesce(nullif(payload->>'attachment_text', ''), attachment_text) is distinct from attachment_text then payload->>'attachment_text' else attachment_text end,
               attachment_meta = case when jsonb_typeof(payload->'attachment_meta') = 'array' and payload->'attachment_meta' is distinct from attachment_meta then payload->'attachment_meta' else attachment_meta end,
               attachment_hash = coalesce(nullif(payload->>'attachment_hash', ''), attachment_hash),
               deposit_min     = coalesce((payload->>'deposit_min')::bigint, deposit_min),
               deposit_max     = coalesce((payload->>'deposit_max')::bigint, deposit_max),
               rent_min        = coalesce((payload->>'rent_min')::bigint, rent_min),
               rent_max        = coalesce((payload->>'rent_max')::bigint, rent_max)
         where id = v_id;
      end if;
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

-- 함수 권한은 001 과 같다 — 만들 때마다 다시 걸어 준다(create or replace 는 권한을 유지하지만, 새 DB 에 단독 실행해도 같게).
revoke all on function public.home_upsert_program(jsonb, integer) from public, anon, authenticated;
grant execute on function public.home_upsert_program(jsonb, integer) to service_role;
