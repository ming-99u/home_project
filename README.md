# 공공임대모아

LH·SH·GH에 흩어진 **공공임대주택 모집공고**를 한곳에 모아, 보증금·월세와 신청 자격을 먼저 보여 주는 사이트입니다.

- 수집: LH청약플러스 · SH(서울주택도시개발공사) · GH(경기주택도시공사) — 목록 → 상세 → 첨부(공고문 HWP/HWPX/PDF)
- 정리: 공급 유형 · 지역 · 단지 · 임대보증금/월임대료 · 소득·자산·자동차 기준 · 모집 일정 · 준비서류 · 함정 TOP3
- 화면: 홈(공사·유형·지역·마감임박 필터) · 상세 · 공식 문서 다운로드 안내 · 계산기 2종 · 게시판(청약 팁·경험 / 건의·제보)

```
pipeline/   수집·정규화·2차 가공 (Python, 표준 라이브러리 + pypdf/olefile)
web/        Next.js 사이트 (Supabase, Cloudflare Workers 배포)
docs/       설계(architecture.md) · 설정(setup.md) · 수집 소스(collection-sources.md) · 워크플로 초안
```

## 빠르게 확인

```bash
# 수집 (공사 하나, 3건)
cd pipeline
pip install pypdf olefile
PYTHONPATH=src python -m home_data collect --source gh --limit 3 --out data/programs.json

# 화면
cd ../web
npm ci
npm run dev        # http://localhost:3003
```

## 계산기

| 계산기 | 주소 | 기준 |
|---|---|---|
| 보증금 ↔ 월세 전환 | `/calculator/deposit` | 전환이율 직접 입력 (기본 3.5%) · 전환 한도 반영 |
| 소득·자산 자격 체크 | `/calculator/eligibility` | 2026년 11월 공고문의 도시근로자 소득표·자산·자동차 한도 |

## 문서

- [설계](docs/architecture.md) — 무엇을 어떻게 모으고 어떤 칸으로 정리하는지
- [처음 설정](docs/setup.md) — Supabase → 첫 수집 → 환경변수 → 배포 → 예약
- [수집 소스](docs/collection-sources.md) — 사이트별 주소·응답·주의점, 검증 결과(2026-11-30)
- [AI 2차 가공](docs/ai-refine.md) — 새 글은 비공개(`pending`)로 들어가고, 피클·Claude(MCP)가 같은 함수(`ai_refine.py`)로 쓴 해설이 검사를 통과해야 공개
- [워크플로](docs/workflows/README.md) — GitHub Actions 파일 옮기는 방법

## 검사

```bash
cd pipeline && python -m pytest -q && ruff check src tests tools
cd web && npx tsc --noEmit && npx eslint . && npm test
```
