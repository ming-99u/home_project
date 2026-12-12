-- 공공임대모아 — upsert 의 'unchanged' 경로에서 기간·분류 칸까지 맞춘다 (2026-12-10)
--
--   001_home_schema.sql ~ 006_home_amendments.sql 을 먼저 실행한 뒤 이 파일을 실행한다 (멱등).
--   이 파일은 006 의 A(home_upsert_program)를 대체한다 — 006 이후에 실행해야 한다.
--   (001 만 다시 실행하면 함수가 옛 판으로 되돌아간다. 그때는 이 파일을 다시 실행할 것.)
--
-- 왜 필요한가
--   content_hash 는 제목·기간·요약·주소로 계산되지만, `program_to_row` 가 신청 기간을 보정하기
--   **전에** 계산된다. 기간이 본문에 없어 첨부 공고문·해설의 '언제'에서 채운 글은 지문이 그대로라
--   upsert 가 'unchanged' 로 빠지고 apply_end 칸이 저장되지 않는다(2026-12-09 옥류서원 sh:314244 —
--   마감이 지난 글이 /open 에 계속 남았다).
--   파이프라인은 그 구멍을 `_reconcile_open_state`(apply_end·status 만)로 따로 메우고 있었지만,
--   apply_start·deadline 은 여전히 빠지고 글마다 PATCH 를 한 번 더 쏘게 된다.
--   → DB 함수가 그 일을 직접 한다. 값이 있는데 다를 때만 바뀌고, 새 값이 비어 있으면 기존 값을 지우지 않는다.
--
--   ※ 담지 않는 칸
--     amount·target·guide 계열은 2차 가공(AI·규칙 해설)이 쓰는 칸이다 — upsert 가 덮으면 해설을 지운다.
--     status 는 이 파일에서 건드리지 않는다(마감 내림은 home_close_expired·AI 가 한다).
--     deposit_*·rent_* 는 006 에서 이미 이 경로에 들어왔다 — 그대로 둔다.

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
begin
  if v_id is null then
    raise exception 'home_upsert_program: id 가 없습니다';
  end if;

  select * into v_existing from public.home_programs where id = v_id;

  if found then
    if coalesce(v_existing.content_hash, '') = v_hash and v_hash <> '' then
      -- 글이 그대로여도 1차 가공(분류·지역·기간)이 바뀌었으면 화면 값은 맞춰 준다.
      -- (2026-12-04 분류 정규화를 고친 뒤, 기존 행이 이 경로로 빠져 옛 유형 이름이 남았다)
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

-- 함수 권한은 001 과 같다 — 만들 때마다 다시 걸어 준다(create or replace 는 권한을 유지하지만, 새 DB 에 단독 실행해도 같게).
revoke all on function public.home_upsert_program(jsonb, integer) from public, anon, authenticated;
grant execute on function public.home_upsert_program(jsonb, integer) to service_role;
