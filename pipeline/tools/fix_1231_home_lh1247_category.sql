-- 2026-12-31 점검 — 공공임대모아(home_project) lh:2015122300021247 유형 교정
--   ([서울지역본부] 집주인 임대주택 예비입주자 모집공고(건설개량형) · 2026.12.30. 공고)
--
--   실행: 머지 뒤 Supabase 대시보드 → SQL Editor 에 이 파일을 붙여 한 번 실행한다(멱등).
--   스키마 마이그레이션이 아니라 **데이터 한 번 교정**이다(pipeline/tools/ 규칙).
--   같은 PR 의 수집 코드(normalize.py — CATEGORY_KEYWORDS)가 앞으로 들어오는 글을 바로잡고,
--   이미 라이브에 올라간 이 글은 여기서 고친다.
--
--   지금 라이브 값: category = '행복주택' (상세 breadcrumb `홈 › 행복주택` · /category/haengbok 노출).
--   실제 유형: `집주인 임대주택(건설개량형)` — LH 매입·전세임대(같은 날 매입형 1248 과 같은 분류).
--   제목에 유형 낱말이 없어 본문 개인정보 동의서 문구 "행복주택 공급 시 …" 가 키워드 점수를 받아 이겼다.
--   guide·summary 는 이미 "집주인 임대주택(건설개량형)" 으로 맞게 적혀 있어 category 만 고친다.
--
--   적용 전 SELECT 로 실제 값을 먼저 확인한다:
--     select id, category, subcategory from public.home_programs
--      where id = 'lh:2015122300021247';
--   아직 '행복주택' 일 때만 고친다 — 그 사이 수집·가공이 값을 바로잡았다면 덮지 않는다.

begin;

update public.home_programs
   set category = '매입·전세임대'
 where id = 'lh:2015122300021247'
   and category = '행복주택';

commit;
