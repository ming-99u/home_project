-- 2026-12-24 점검 — 공공임대모아(home_project) 공개 글 데이터 교정
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   이 파일은 스키마 마이그레이션(sql/00N_*.sql)이 아니라 **데이터 한 번 교정**이다 —
--   번호가 붙은 마이그레이션 폴더에 두면 '마지막 마이그레이션이 함수를 다시 만든다'는 검사가 깨진다.
--   같은 PR 의 수집·가공 코드가 앞으로 들어오는 글을 바로잡고, 이미 라이브에 올라간 글은 여기서 고친다.
--
--   [sh:315316 — 2026년 3차 행복주택 입주자 모집공고 (서울 18개 자치구 44개 단지·486호)]
--     · complex_name = '차 행복주택' — 제목 "2026년 3차 행복주택…"에서 회차 접두를 반쪽만 먹고 잘렸다.
--       44개 단지를 한 단지명으로 쓸 수 없어 '서울 18개 자치구 44개 단지'로 둔다.
--     · apply_method = '우편 접수' — 공고문은 SH 인터넷청약시스템(www.i-sh.co.kr/app) 2027.1.11~13 접수
--       (방문 1.12~13은 고령자·장애인 등). 서류제출(등기우편) 문구를 신청 방법으로 읽은 값이다.
--       → 'SH 인터넷청약시스템(www.i-sh.co.kr/app) 온라인 접수'
--     · amount = '… 월 11만원~90만원' — krw_text 가 만원 아래를 버려 실제 월 119,000~904,000원이 깎였다.
--       → '보증금 2,856만원~2억 3,120만원 · 월 11만 9,000원~90만 4,000원'
--
--   [lh:2015122300021185 — 원주태장8 행복주택 예비입주자]
--     · apply_method = '우편 접수' — 공고문의 "인터넷 및 등기우편 접수만 가능"은 **서류 제출** 안내이고
--       청약은 LH청약플러스(apply.lh.or.kr)·모바일 앱이다. → 'LH청약플러스 온라인 접수(또는 모바일 앱)'
--
--   [lh:2015122300021167 — 동해천곡5단지 50년 공공임대 예비입주자]
--     · apply_method = '우편 접수' — 실제는 LH청약플러스 인터넷·모바일 신청(또는 동해천곡5 관리사무소 현장).
--       → 'LH청약플러스 온라인 접수(또는 모바일 앱)'
--
--   [lh:2015122300021234 — [부산]청년매입임대주택 예비입주자 82호]
--     · rent_min/rent_max 가 비어 계산기 딥링크가 monthly=0 → 월 150,000원 기본값으로 계산됐다.
--       실제 1순위 보증금 100만원·월 98,680~421,930원, 2·3순위 200만원·월 116,570~517,810원.
--       → rent_min 98680 · rent_max 517810,
--         amount '보증금 100만원~200만원 · 월 9만 8,680원~51만 7,810원'
--
--   [lh:2015122300021235 — [부산]기숙사형 청년주택 예비입주자 7실]
--     · 같은 원인. 보증금 60만원, 월 231,000~443,000원.
--       → rent_min 231000 · rent_max 443000,
--         amount '보증금 60만원 · 월 23만 1,000원~44만 3,000원'
--
--   [lh:2015122300021238 — 수원당수 A-5블록 신혼희망타운 행복주택 예비 120명]
--     · amount '… 월 37만원~44만원' → 실제 월 372,300~442,000원.
--       → '보증금 8,760만원~1억 400만원 · 월 37만 2,300원~44만 2,000원'
--
--   각 update 는 **아직 틀린 값일 때만** 고친다(where 절) — 그 사이 수집·가공이 바로잡았다면 덮지 않는다.
--   오늘 2차 가공본의 guide JSON 에는 rent·apply_method 키가 없고 quick.where 는 AI 본문이 정확해 건드리지 않는다.

begin;

-- 1) sh:315316 — 단지명 · 신청방법 · 지원금액
update public.home_programs
   set complex_name = '서울 18개 자치구 44개 단지',
       apply_method = 'SH 인터넷청약시스템(www.i-sh.co.kr/app) 온라인 접수',
       amount = '보증금 2,856만원~2억 3,120만원 · 월 11만 9,000원~90만 4,000원'
 where id = 'sh:315316'
   and (
     coalesce(complex_name, '') = '차 행복주택'
     or coalesce(apply_method, '') like '우편%'
     or coalesce(amount, '') like '%월 11만원~%'
     or coalesce(amount, '') like '%90만원%'
   );

-- 2) lh:…1185 — 신청방법 (서류 제출 '등기우편 접수만'을 신청 방법으로 읽은 값)
update public.home_programs
   set apply_method = 'LH청약플러스 온라인 접수(또는 모바일 앱)'
 where id = 'lh:2015122300021185'
   and coalesce(apply_method, '') like '우편%';

-- 3) lh:…1167 — 신청방법
update public.home_programs
   set apply_method = 'LH청약플러스 온라인 접수(또는 모바일 앱)'
 where id = 'lh:2015122300021167'
   and coalesce(apply_method, '') like '우편%';

-- 4) lh:…1234 — 매입임대 월세 구조값 · 지원금액
update public.home_programs
   set rent_min = 98680,
       rent_max = 517810,
       amount = '보증금 100만원~200만원 · 월 9만 8,680원~51만 7,810원'
 where id = 'lh:2015122300021234'
   and (
     coalesce(rent_min, 0) = 0
     or coalesce(rent_max, 0) = 0
     or coalesce(amount, '') not like '%9만 8,680원%'
   );

-- 5) lh:…1235 — 기숙사형 청년주택 월세 구조값 · 지원금액
update public.home_programs
   set rent_min = 231000,
       rent_max = 443000,
       amount = '보증금 60만원 · 월 23만 1,000원~44만 3,000원'
 where id = 'lh:2015122300021235'
   and (
     coalesce(rent_min, 0) = 0
     or coalesce(rent_max, 0) = 0
     or coalesce(amount, '') not like '%44만 3,000원%'
   );

-- 6) lh:…1238 — 지원금액 월세 절사분
update public.home_programs
   set amount = '보증금 8,760만원~1억 400만원 · 월 37만 2,300원~44만 2,000원'
 where id = 'lh:2015122300021238'
   and coalesce(amount, '') like '%월 37만원~%';

commit;

-- 확인용 — 고친 글의 지금 값
select id, complex_name, apply_method, amount,
       deposit_min, deposit_max, rent_min, rent_max
  from public.home_programs
 where id in (
         'sh:315316',
         'lh:2015122300021185',
         'lh:2015122300021167',
         'lh:2015122300021234',
         'lh:2015122300021235',
         'lh:2015122300021238'
       )
 order by id;
