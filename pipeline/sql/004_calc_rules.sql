-- 004: home_calc_rules — 계산기 기준값(해마다·공고마다 바뀌는 수치) 표
--
--   왜: 보증금↔월세 전환 이율, 도시근로자 월평균소득 표, 유형별 총자산·자동차 한도는
--       해마다(그리고 공고마다) 바뀐다. 그때마다 웹을 고쳐 배포하지 않도록 DB 에 두고,
--       웹은 이 표를 기본값(web/data/calc-rules.json) 위에 덮어쓴다.
--
--   누가 쓰나
--     · 웹(서버 컴포넌트) — lib/calc-config.ts 가 service_role 로 읽어 5분 캐시로 계산기에 넘긴다.
--     · 파이프라인 — `python -m home_data rules` 가 web/data/calc-rules.json 을 이 표에 넣는다(멱등).
--     · 클로드 데스크톱 — 같은 명령을 돌리거나 SQL Editor 에서 payload 만 고치면 된다.
--
--   payload 모양
--     slug='deposit'     → {"year":2026,"defaultRateToMonthly":3.5,"defaultRateToDeposit":7,"presets":[...], ...}
--     slug='eligibility' → {"year":2026,"urbanWorkerIncome":{...},"extraPersonIncome":579278,"rules":[{id,label,...}], ...}
--     **바뀐 칸만** 넣어도 된다 — 웹이 기본값 위에 보이는 칸만 덮어쓴다. 모양이 틀린 값은 무시한다.
--
--   RLS: 정책을 두지 않는다 → service_role 만 읽고 쓴다(서버 전용). 브라우저 anon 키로는 접근 불가.
--
--   실행: Supabase SQL Editor 에 이 파일을 붙여 실행한다(멱등 — 여러 번 실행해도 된다).

create table if not exists public.home_calc_rules (
  slug           text primary key,
  payload        jsonb not null default '{}'::jsonb,
  effective_from date,
  verified_at    date,
  source_url     text,
  note           text,
  updated_at     timestamptz not null default now()
);

comment on table public.home_calc_rules is
  '계산기 기준값(전환 이율·도시근로자 소득표·자산 한도) — 웹이 기본값 위에 덮어쓰고, home_data rules 명령이 갱신한다';
comment on column public.home_calc_rules.slug is
  '계산기 주소의 마지막 칸 — deposit(/calculator/deposit) · eligibility(/calculator/eligibility)';
comment on column public.home_calc_rules.payload is
  '기본값(web/data/calc-rules.json)과 같은 모양의 "덮어쓸 칸". 일부만 넣어도 된다';
comment on column public.home_calc_rules.effective_from is
  '이 기준을 적용하기 시작한 날(예: 2026년 공고분 2026-01-01)';
comment on column public.home_calc_rules.verified_at is
  '값을 확인한 날 — 오래되면 다시 대조할 때가 된 것이다';

alter table public.home_calc_rules enable row level security;

-- service_role 은 RLS 를 우회하지만, 테이블 권한은 따로 준다(새 테이블은 기본 권한이 없다).
grant select, insert, update, delete on public.home_calc_rules to service_role;

-- 갱신 시각 자동 기록
create or replace function public.home_calc_rules_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists home_calc_rules_touch on public.home_calc_rules;
create trigger home_calc_rules_touch
  before update on public.home_calc_rules
  for each row execute function public.home_calc_rules_touch();
