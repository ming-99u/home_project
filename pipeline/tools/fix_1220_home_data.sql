-- 2026-12-20 점검 — 이미 공개된 다섯 글의 월세·지역·일정·주택형 표·지원대상 교정 + 대체된 옛 공고 내림
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   수집 코드(같은 PR)는 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 글은 여기서 고친다.
--
--   [월세 15,000원 — lh:2015122300021154 · 1186 청년 매입임대]
--     공고문은 "임대보증금 100만원(1순위)·200만원(2·3순위), 월임대료는 시중 시세 40~50% 수준(주택별 별도)"
--     인데, 전환 예시 "임대보증금을 300만원 추가 납부할 경우 월임대료 15,000원 감소" 의 15,000원이
--     월세 칸에 굳어 상세 '월임대료 1만원'·JSON-LD 15000·계산기 딥링크 monthly=15000 으로 나갔다.
--     월세 칸을 비우고 금액 한 줄을 바로잡는다. 해설(guide.rent)에 남은 예시 월세도 지운다.
--     두 글의 일정 '접수'에도 서류제출대상자 발표일(2026.12.24)이 들어가 있어 실제 접수기간
--     (2026-12-21 ~ 2026-12-23)으로 맞춘다.
--     1186 은 LH 목록의 지역 칸이 `대전광역시 외` 라 시군구에 '외' 가 남아 상세 '지역: 대전 외' 로
--     나갔다 — 시군구를 비운다.
--
--   [당첨자발표일 — lh:2015122300021170 정읍수성1 영구임대]
--     LH 상세의 공급일정 표는 `당첨자발표일 : 2027.04.23` 인데 첨부 공고문·해설·FAQ 는 2027.04.30 이다.
--     상세 표의 04.23 은 공고문 어디에도 없다 — 공고문의 같은 라벨(발표일) 날짜 2027.04.30 으로 맞춘다.
--
--   [표·신청방법·일정 — lh:2015122300021166 경기남부 집주인 임대주택]
--     · 주택형별 표가 `기본 | 주거급여수급자` 두 묶음인데 주거급여 월세(200,000·225,000)를 대표로 읽었다.
--       기본 묶음(보증금 153만원~1,700만원 · 월 25만 5,000원~40만 8,000원)으로 표·금액 칸을 다시 채운다.
--     · 신청 방법이 "우편 접수"(서류 제출)로 남아 있다 — 실제 신청은 LH청약플러스 인터넷·모바일 접수
--       (우선공급 주거급여수급자만 현장 방문).
--     · 일정 접수에 "서류제출대상자 발표일 : 2026.12.24" 가 들어가고, 임대차 계약기간
--       (2027.01.26~2030.12.31)이 모집 일정 '계약'으로 들어가 있다 — 접수 2026.12.16~22,
--       서류제출대상자발표 2026.12.24, 서류제출 2026.12.28~30, 당첨자발표 2027.01.26 으로 정리한다.
--
--   [주택형 표·지원대상 — lh:2015122300021228 양산사송 A-8BL 행복주택]
--     주택형 칸이 `21A`·`29A`·`29B (주거 약자용)`·`44A` 라 표를 통째로 건넜다 — 형별·계층별 9행으로
--     다시 채운다(월 68,750~176,660원). 지원대상에 붙은 '일반' 은 공고문에 없는 계층이라 뺀다
--     (일반공급 이라는 공급 구분에서 왔다).
--
--   [대체된 옛 공고 — sh:314244 옥류서원]
--     정정판 sh:315082(canonical 이 가리키는 글)가 공개 중인데 옛 글은 published 로 남아 마감 배너 없이
--     목록·운영자 집계(49건)에 섞였다 — status='expired' 와 extra.superseded_by 를 남긴다.
--
--   각 update 는 **아직 틀린 값일 때만** 고친다(where 절) — 그 사이 수집·가공이 값을 바로잡았다면
--   덮어쓰지 않는다. status 는 sh:314244 외에는 건드리지 않는다.

begin;

-- ── 1) lh:…1154 · 1186 — 월세 15,000원(전환 예시) 지우기 + 일정 접수 정리 ─────────────
update public.home_programs
   set rent_min = null,
       rent_max = null,
       amount = '보증금 100만원~200만원',
       extra = case
                 when extra ? 'schedule'
                   then jsonb_set(extra, '{schedule,접수}', to_jsonb('2026.12.21 ~ 2026.12.23'::text), true)
                 else extra
               end,
       guide = case
                 when guide is null then guide
                 else (
                   case
                     when guide ? 'schedule'
                       then jsonb_set(guide, '{schedule,접수}', to_jsonb('2026.12.21 ~ 2026.12.23'::text), true)
                     else guide
                   end
                 ) #- '{rent,monthly}'
               end
 where id in ('lh:2015122300021154', 'lh:2015122300021186')
   and coalesce(rent_min, 0) = 15000;

update public.home_programs
   set district = ''
 where id = 'lh:2015122300021186'
   and coalesce(district, '') = '외';

-- ── 2) lh:…1170 — 당첨자발표 2027.04.23 → 2027.04.30 ─────────────────────────────
update public.home_programs
   set extra = jsonb_set(extra, '{schedule,당첨자발표}', to_jsonb('2027.04.30'::text), true)
 where id = 'lh:2015122300021170'
   and extra -> 'schedule' ->> '당첨자발표' = '2027.04.23';

update public.home_programs
   set guide = jsonb_set(guide, '{schedule,당첨자발표}', to_jsonb('2027.04.30'::text), true)
 where id = 'lh:2015122300021170'
   and guide -> 'schedule' ->> '당첨자발표' = '2027.04.23';

-- ── 3) lh:…1166 — 기본 묶음 금액·신청방법·표·일정 ───────────────────────────────────
update public.home_programs
   set deposit_min = 1530000,
       deposit_max = 17000000,
       rent_min = 255000,
       rent_max = 408000,
       amount = '보증금 153만원~1,700만원 · 월 25만원~40만원',
       apply_method = 'LH청약플러스 온라인 접수(또는 모바일 앱)',
       content_html = replace(
         coalesce(content_html, ''),
         '보증금 140만원~1,700만원 · 월 17만원~38만원',
         '보증금 153만원~1,700만원 · 월 25만원~40만원'
       ),
       extra = case
                 when extra ? 'schedule'
                   then jsonb_set(
                     extra,
                     '{schedule}',
                     $extra1166${"접수":"2026.12.16 ~ 2026.12.22","서류제출대상자발표":"2026.12.24","서류제출":"2026.12.28 ~ 2026.12.30","당첨자발표":"2027.01.26"}$extra1166$::jsonb,
                     true
                   )
                 else extra
               end,
       guide = jsonb_set(
                 jsonb_set(
                   guide,
                   '{units}',
                   $units1166$[
{"area":"22.17㎡","group":"","deposit":"4,250,000원","monthly":"340,000원"},
{"area":"23.88㎡","group":"","deposit":"4,250,000원","monthly":"340,000원"},
{"area":"36.11㎡","group":"","deposit":"17,000,000원","monthly":"382,500원"},
{"area":"18.09㎡","group":"","deposit":"2,380,000원","monthly":"340,000원"},
{"area":"18.07㎡","group":"","deposit":"2,380,000원","monthly":"340,000원"},
{"area":"18.38㎡","group":"","deposit":"2,380,000원","monthly":"340,000원"},
{"area":"18.34㎡","group":"","deposit":"2,380,000원","monthly":"340,000원"},
{"area":"18.52㎡","group":"","deposit":"2,380,000원","monthly":"340,000원"},
{"area":"20.52㎡","group":"","deposit":"2,380,000원","monthly":"340,000원"},
{"area":"21.77㎡","group":"","deposit":"2,499,000원","monthly":"357,000원"},
{"area":"21.85㎡","group":"","deposit":"2,499,000원","monthly":"357,000원"},
{"area":"19.68㎡","group":"","deposit":"2,550,000원","monthly":"340,000원"}
]$units1166$::jsonb,
                   true
                 ),
                 '{schedule}',
                 $guide1166${"마감":"2026-12-22","접수":"2026.12.16 ~ 2026.12.22","서류제출대상자발표":"2026.12.24","서류제출":"2026.12.28 ~ 2026.12.30","당첨자발표":"2027.01.26"}$guide1166$::jsonb,
                 true
               )
 where id = 'lh:2015122300021166'
   and coalesce(rent_min, 0) = 170000;

-- ── 4) lh:…1228 — 주택형별 표(21A·29B) 9행·지원대상 '일반' 제거 ───────────────────────
update public.home_programs
   set guide = jsonb_set(
                 guide,
                 '{units}',
                 $units1228$[
{"area":"21A","group":"대학생","deposit":"18,700,000원","monthly":"77,910원"},
{"area":"21A","group":"청년","deposit":"19,800,000원","monthly":"82,500원"},
{"area":"21A","group":"주거급여 수급자","deposit":"16,500,000원","monthly":"68,750원"},
{"area":"29A","group":"대학생","deposit":"25,500,000원","monthly":"106,250원"},
{"area":"29A","group":"청년","deposit":"27,000,000원","monthly":"112,500원"},
{"area":"29A","group":"신혼부부· 한부모가족","deposit":"30,000,000원","monthly":"125,000원"},
{"area":"29B","group":"고령자","deposit":"28,500,000원","monthly":"118,750원"},
{"area":"29B","group":"주거급여 수급자","deposit":"22,500,000원","monthly":"93,750원"},
{"area":"44A","group":"신혼부부· 한부모가족","deposit":"42,400,000원","monthly":"176,660원"}
]$units1228$::jsonb,
                 true
               )
 where id = 'lh:2015122300021228'
   and guide is not null;

update public.home_programs
   set target = '대학생, 청년, 신혼부부, 한부모가족, 주거급여수급자, 고령자, 무주택세대구성원'
 where id = 'lh:2015122300021228'
   and coalesce(target, '') like '%일반%';

-- ── 5) sh:314244 — 정정판 sh:315082 로 대체된 옛 공고 내림 ──────────────────────────
update public.home_programs
   set status = 'expired',
       extra = coalesce(extra, '{}'::jsonb)
               || '{"superseded_by":"sh-315082","superseded_name":"[토지임대부 사회주택] 옥류서원 입주자 모집 공고문"}'::jsonb,
       updated_at = now()
 where id = 'sh:314244'
   and status in ('published', 'draft');

commit;

-- 확인용 — 고친 글의 지금 값
select id, status, region, district, apply_method, target,
       deposit_min, deposit_max, rent_min, rent_max, amount,
       jsonb_array_length(coalesce(guide -> 'units', '[]'::jsonb)) as units_rows,
       extra -> 'schedule' ->> '접수' as extra_접수,
       extra -> 'schedule' ->> '당첨자발표' as extra_당첨자발표,
       guide -> 'schedule' ->> '접수' as guide_접수,
       guide -> 'schedule' ->> '당첨자발표' as guide_당첨자발표,
       extra ->> 'superseded_by' as superseded_by
  from public.home_programs
 where id in (
         'lh:2015122300021154',
         'lh:2015122300021186',
         'lh:2015122300021170',
         'lh:2015122300021166',
         'lh:2015122300021228',
         'sh:314244'
       )
 order by id;
