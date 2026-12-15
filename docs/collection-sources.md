# 수집 소스 — 실제 구조와 검증 결과

확인일: **2026-11-30**. 아래 결과는 모두 실제 요청으로 확인한 것입니다(HTTP 상태·응답 크기·첨부 텍스트 글자수).

## 검증 명령

```bash
cd pipeline
PYTHONPATH=src python tools/verify_sources.py            # 소스별 목록→상세→첨부→텍스트
PYTHONPATH=src python tools/verify_sources.py --source gh --limit 2
```

## 1. LH — 한국토지주택공사 (LH청약플러스)

| 단계 | 주소 | 결과 |
|---|---|---|
| 목록 | `https://apply.lh.or.kr/lhapply/apply/wt/wrtanc/selectWrtancList.do?mi=1026` | 200 · 222KB · 50건 (유형·공고명·지역·게시일·마감일·상태·조회수) |
| 상세 | `…/selectWrtancInfo.do?panId={panId}&ccrCnntSysDsCd=03&uppAisTpCd=06&aisTpCd={aisTpCd}&mi=1026` | 200 · 공급정보(소재지·전용면적·세대수·난방·입주예정월), 공급일정(접수·서류접수·당첨자발표), 접수처(1600-1004) |
| 첨부 목록 | `POST …/wrtFileDownl.do` (`uppAisTpCd1·aisTpCd1·ccrCnntSysDsCd1·lsSst1·panId1`) | 200 · JSON 배열 (`cmnAhflSn`, `cmnAhflNm`, `slPanAhflDsCdNm`) |
| 첨부 파일 | `https://apply.lh.or.kr/lhapply/lhFile.do?fileid={cmnAhflSn}` | 200 · PDF 625,458 bytes → **50,266자** / HWPX 1,035,805 bytes |
| 공식 API | `https://apis.data.go.kr/B552555/lhLeaseNoticeInfo1/lhLeaseNoticeInfo1` (15058530) | 키 없이는 `403 SERVICE_KEY_IS_NULL`. **목록 필드만 제공**(UPP_AIS_TP_NM·AIS_TP_CD_NM·PAN_NM·CNP_CD_NM·PAN_SS·DTL_URL) — 첨부 없음 |

주의

- 목록 공고명 링크는 `data-id1(panId)`, `data-id2(ccrCnntSysDsCd)`, `data-id3(uppAisTpCd)`, `data-id4(aisTpCd)` 를 씁니다. 첨부 목록 POST 는 **`X-Requested-With: XMLHttpRequest` 헤더가 없으면 오류 페이지**를 돌려줍니다.
- 같은 IP의 반복 요청을 잠시 막습니다("반복된 요청으로 차단되었습니다"). 어댑터는 요청 간 2초를 두고, 막히면 20·40·60초 쉬었다 다시 보냅니다. 하루 50건 수집이면 3~5분 걸립니다.
- 공고데이터 API 활용신청은 공공데이터포털에서 자동승인입니다(개발계정 1일 10,000회). 목록 교차 확인(`lh_api`)은 아직 구현되지 않았습니다 — 지금 수집은 청약플러스 화면만 씁니다.
- 공급일정 표의 **접수기간 칸은 비어 있는 공고가 있습니다**(2026-12-12 서울 4차 신혼·신생아·청년 매입임대). 바로 아랫줄이 `서류제출대상자 발표일 : 2026.12.18` 이라 줄을 넘겨 읽으면 그 날짜가 접수 기간으로 나갔습니다. 그래서 일정은 칸 이름과 값이 **같은 줄**에 있을 때만 읽고(`normalize.schedule_cell`), 접수 기간이 접수 시작·마감(`apply_start`·`apply_end`)과 다른 날을 가리키면 그 구간을 씁니다(`refine.schedule_facts` · 화면 `lib/schedule-facts.ts`).

## 2. SH — 서울주택도시개발공사

| 단계 | 주소 | 결과 |
|---|---|---|
| 목록 | `https://www.i-sh.co.kr/main/lay2/program/S1T294C297/www/brd/m_247/list.do` (주택임대) · `…/S1T294C295/www/brd/m_241/list.do` (장기안심·영구임대) | 200 · 222KB · 글 10건 |
| 상세 | `…/brd/m_247/view.do?seq={seq}` | 200 · 본문에 모집공고일·공급호수·신청자격·접수일·서류심사 발표일 |
| 첨부 | `https://www.i-sh.co.kr/main/com/file/innoFD.do?brdId=GS0401&seq={seq}&fileTp=A&fileSeq={0,1,2…}` | 200 · PDF 1,041,861 bytes → **34,327자** |

주의

- 화면의 다운로드 버튼은 Innorix 클라이언트를 부르지만, 위 `innoFD.do` 주소는 **HTTP 로 바로 내려받힙니다**(`Content-Disposition` 에 원래 파일 이름).
- `htmlConverter.do` 미리보기는 PDF를 **이미지 페이지**로 바꿔 주기 때문에 텍스트를 뽑을 수 없습니다. 원본 파일을 받아야 합니다.
- 서울주거포털(`housing.seoul.go.kr/site/main/sh/publicLease/list?supplyType=publicLease`)은 같은 공고의 모집상태·발표일을 보여 주지만 본문·첨부는 i-sh 로 넘깁니다. 수집은 i-sh 한 곳만 봅니다.
- **모집일정을 두 자리 연도로, 머리글과 다른 줄에 적는 공고문이 있습니다**(2026-12-15 `sh:314674` 특화형 매입임대 — `26.12.14 26.12.14~26.12.15 26.12.16 ~ 개별안내 …`). 네 자리 연도 규칙(`20\d{2}`)은 이 모양을 읽지 못해 접수 기간이 비었습니다. 이제 `normalize._period_in_cell` 이 점으로 나눈 숫자가 **셋**인 표기만 두 자리 연도로 읽고(월.일 `12.14` 와 구분), `normalize.schedule_block_period` 가 모집일정 블록의 **구간 하나**를 접수 기간으로 잡습니다.
- 공급주택 표의 월임대료가 머리글('보증금 … 임대료')과 다른 줄에 있어 라벨 규칙으로 읽히지 않는 경우가 있습니다(`sh:314674` — `501호 0 34.29 … 55,000,000 511,000 1호`). `normalize.rent_from_unit_table` 이 그 행에서 보증금·월임대료를 고릅니다.
- 상세 페이지 본문 앞머리가 **사이트 전체 메뉴**라, 본문 글자만 보고 대상 계층을 고르면 "장애인 생산품 구매실적" 같은 메뉴가 대상으로 붙습니다(2026-12-15). 대상은 공고문의 '입주대상자·신청자격' 칸 근처에서만 읽습니다(`sources/base.target_labels`).

## 3. GH — 경기주택도시공사

| 단계 | 주소 | 결과 |
|---|---|---|
| 목록 | `https://apply.gh.or.kr/sb/sr/sr7150/selectPbancRentHouseList.do` | 200 · 68KB · 글 10건 (유형·지역·첨부·게시일·마감일·상태·조회수) |
| 상세 | `…/selectPbancDetailView.do?pbancNo={}&pbancKndCd={}&bizTyNm={}` | 200 · 공급정보(지구명·소재지·전용면적·모집호수·난방·입주예정월), 공급일정(온라인·현장접수·서류제출대상자 발표·서류제출·당첨자발표·계약), 접수처(주소·전화) |
| 첨부 | `https://apply-cdn.gh.or.kr/sr/sr7150/selectFileDown.do?pbancNo={}&atchFileSn={}&atchFileDtlSn={}&mode=1` | 200 · HWP 1,154,048 bytes → **60,001자**(표 133개) / PDF 동시 제공 |

주의

- 원래 화면은 폼 POST 로 상세를 열지만, 위 주소로 **GET 해도 200** 입니다 — 그대로 공개 링크로 씁니다.
- 첨부는 HWP5 와 PDF 를 함께 주는 공고가 많습니다. `pick_text_attachments` 가 "공고/모집"이 들어간 파일을 먼저 고릅니다.

## 수집 기준 — 이미 마감된 공고는 새로 넣지 않는다 (2026-12-04)

- 목록의 마감일(`ListEntry.deadline`)이 KST 오늘보다 앞선 공고는 **상세를 받기 전에** 건너뜁니다 — 마감된 공고가 소스별 `--limit` 자리와 첨부 다운로드를 쓰지 않습니다.
- 목록에 마감일이 없는 공고는 상세 본문의 신청 기간(`apply_end`)을 읽은 뒤 한 번 더 봅니다. 지나 있으면 첨부를 내려받지 않고 버립니다.
- 마감일 **당일**은 아직 접수 중으로 봅니다. 상시모집·기간 미상(빈 값)은 그대로 수집합니다.
- 이미 DB에 있던 공고의 마감 처리는 그대로입니다: `apply-refined` 가 끝나면 `home_close_expired` 가 지난 공고를 `status='expired'` 로 내리고, 목록·검색에서만 빠지며 상세 주소는 남습니다.
- 마감된 공고까지 다시 받아야 할 때(점검·백필)는 `collect --include-closed`.

## 새 공사를 붙이는 법

1. `pipeline/src/home_data/sources/<code>.py` 에 `list()·detail()·to_program()` 을 구현합니다 (`lh.py` 를 본보기로).
2. `sources/__init__.py` 의 `SOURCES` 에 등록합니다.
3. `tools/verify_sources.py --source <code> --limit 2` 로 목록→상세→첨부→텍스트를 확인합니다.
4. `web/lib/regions.ts` 의 `AGENCIES`·`AGENCY_NAMES` 에 코드와 이름을 추가합니다(카드 배지·필터).
