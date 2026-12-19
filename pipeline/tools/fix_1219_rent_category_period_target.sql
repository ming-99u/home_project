-- 2026-12-19 점검 — 이미 공개된 세 글의 월세·분류·접수 시작일·지원대상 교정
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다.
--   같은 PR 의 수집 코드가 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 글은 여기서 고친다.
--
--   [월세] lh:2015122300021216 (경남 기숙사형 청년주택·여성전용)
--     LH 상세의 `임대조건 시중 시세 40%수준의 임대료 및 임대보증금(60만원)` 을 일반 라벨 `임대료` 가
--     통째로 잡아 **보증금 60만원을 월세로 복사**했다. 공고문에는 월세 숫자가 없고 “공급대상 주택별
--     임대조건은 첨부 주택내역 참조” 만 있다. 카드·상세 임대조건·JSON-LD·`/api/programs` 가 모두
--     “보증금 60만원 · 월 60만원” 인데 같은 카드 요약문은 “월 임대료는 주택별로 따로” 라고 적어
--     한 화면에서 두 말이 충돌했다. 월세 칸과 금액·본문 첫 줄의 “월 60만원”을 지운다.
--
--   [분류] lh:2015122300021229 (충주시지역 국민(매입)임대주택)
--     분류 사전에 `국민(매입)임대` 표기가 없어 제목 점수 0 → 본문의 `장기임대주택(국민임대, 영구임대,
--     행복주택)` 이 세 유형 동점이 되고 PRIORITY 가 행복주택을 골랐다(카드·/category/haengbok).
--     국민임대로 바로잡는다 — `국민(매입)임대` 를 어느 표준 분류로 둘지는 운영자 결정 사항이라
--     지금은 제목이 가리키는 국민임대로 두고, subcategory(공사가 준 원래 이름)는 건드리지 않는다.
--
--   [접수 시작일] lh:2015122300021229
--     공고문은 더푸른리버뷰 12.29 · 호암부강 12.30 두 날인데 상세 표의 `2026.12.30 ~ 2026.12.30`
--     하나만 저장돼 카드의 신청 기간이 하루만 접수하는 것처럼 보였다(달력·알림도 하루 늦음).
--     시작일을 12.29 로, 일정 표의 접수 기간을 두 날로 고친다.
--
--   [지원대상] sh:315082 (옥류서원 토지임대부 사회주택)
--     공고문 대상은 “서울시에서 학업·취업 등으로 거주하고 있는 무주택 세대 구성원(서울시민)” 인데
--     자격 칸이 ‘심사 과정’ 문장(`입주자격요건 충족 여부`)에 걸려 뒤따르는 서식 머리글 `거주청년` 이
--     대상으로 올라갔다 — 1인 가구가 “청년만 신청 가능”으로 오해한다. 무주택세대구성원으로 고친다.
--
--   각 update 는 **아직 틀린 값일 때만** 고친다(where 절). 그 사이 수집·가공이 값을 바로잡았다면
--   덮어쓰지 않는다. status 는 건드리지 않는다.

begin;

-- ── 1) lh:2015122300021216 — 월세 60만원(보증금 복사) 지우기 ─────────────────────────
update public.home_programs
   set rent_min = null,
       rent_max = null,
       amount = '보증금 60만원',
       summary = replace(coalesce(summary, ''), '보증금 60만원 · 월 60만원', '보증금 60만원'),
       content_html = replace(coalesce(content_html, ''), '보증금 60만원 · 월 60만원', '보증금 60만원')
 where id = 'lh:2015122300021216'
   and coalesce(rent_min, 0) = 600000
   and coalesce(rent_max, 0) = 600000
   and coalesce(deposit_min, 0) = 600000;

-- ── 2) lh:2015122300021229 — 행복주택 → 국민임대 ──────────────────────────────────
update public.home_programs
   set category = '국민임대'
 where id = 'lh:2015122300021229'
   and category <> '국민임대';

-- ── 3) lh:2015122300021229 — 접수 시작일 12.29(가장 이른 단지) · 일정 표 두 날 ───────────
update public.home_programs
   set apply_start = '2026-12-29',
       extra = jsonb_set(
                 jsonb_set(
                   coalesce(extra, '{}'::jsonb),
                   '{schedule,접수}',
                   to_jsonb('2026.12.29 ~ 2026.12.30'::text),
                   true
                 ),
                 '{apply_note}',
                 to_jsonb('단지·주택형에 따라 접수일이 다릅니다: 2026.12.29, 2026.12.30'::text),
                 true
               )
 where id = 'lh:2015122300021229'
   and (coalesce(apply_start, '') = '2026-12-30' or coalesce(apply_start, '') = '');

-- ── 4) sh:315082 — 지원대상 '청년' → 무주택세대구성원 ───────────────────────────────
update public.home_programs
   set target = '무주택세대구성원'
 where id = 'sh:315082'
   and coalesce(target, '') = '청년';

commit;

-- 확인용 — 고친 글의 지금 값
select id, category, target, amount, deposit_min, rent_min, apply_start, apply_end,
       left(coalesce(summary, ''), 60) as 요약,
       extra -> 'schedule' ->> '접수' as 접수일정,
       extra ->> 'apply_note' as 접수_안내,
       status
  from public.home_programs
 where id in ('lh:2015122300021216', 'lh:2015122300021229', 'sh:315082')
 order by id;
