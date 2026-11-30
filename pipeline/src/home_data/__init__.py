"""공공임대모아 수집 파이프라인 — biz/gov/edu 프로젝트와 같은 인터페이스의 첨부 파서를 쓴다.

공개 진입점:

* ``home_data.sources`` — LH·SH·GH 공고 어댑터 (목록·상세·첨부)
* ``home_data.attachments`` — HWP v5 / HWPX / HWPML / PDF 텍스트 추출 (다른 저장소와 같은 파일)
* ``home_data.refine`` — 규칙 기반 2차 가공(임대조건·자격·일정·서류·함정·서식)
* ``home_data.pipeline`` — collect → refine → apply
"""

__version__ = "0.1.0"
