import { Banner } from "@astryxdesign/core/Banner";
import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { ContactChannel } from "@/components/LegalPage";
import { OPERATOR, SITE_NAME, SITE_URL } from "@/lib/site";

const TITLE = "서비스 소개";
const DESCRIPTION =
  "공공임대모아는 LH·SH·GH에 흩어진 공공임대주택 모집공고를 한곳에 모아, 보증금·월세와 신청 자격을 쉬운 말로 정리한 서비스예요.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/about` },
  openGraph: { title: `${TITLE} | ${SITE_NAME}`, description: DESCRIPTION, url: `${SITE_URL}/about`, siteName: SITE_NAME },
};

export default function AboutPage() {
  return (
    <LegalPage
      path="/about"
      title={TITLE}
      lead="공공임대모아는 한국토지주택공사(LH)·서울주택도시개발공사(SH)·경기주택도시공사(GH)가 올리는 공공임대주택 모집공고를 한곳에서 찾아볼 수 있게 정리한 서비스예요. 같은 행복주택이라도 공사마다 소득·자산 기준과 접수 일정이 다르고, 30~60쪽짜리 공고문 PDF에 조건이 흩어져 있어 필요한 숫자를 찾기 어려워요. 그 부분을 먼저 보여 드려요."
    >
      <h2>무엇을 볼 수 있나요</h2>
      <ul>
        <li>
          <strong>공사·유형·지역별 공고</strong> — LH·SH·GH를 구분하고, 행복주택·국민임대·영구임대·매입·전세임대·장기전세·안심주택·신혼희망타운으로 나눠 보여 드려요.
        </li>
        <li>
          <strong>보증금과 월세</strong> — 공고문의 임대보증금·월임대료 범위를 카드와 상세 상단에 먼저 보여 드리고, 월세로/보증금으로 전환할 때 달라지는 금액을 계산기로 확인할 수 있어요.
        </li>
        <li>
          <strong>소득·자산·자동차 기준</strong> — 공고문에 적힌 문장 그대로 옮겨 적고, 내 조건으로 신청 가능한 유형은 자격 체크기로 확인할 수 있어요.
        </li>
        <li>
          <strong>모집 일정과 준비서류</strong> — 접수·서류제출·당첨자 발표·계약 일정을 한 표로 모으고, 챙겨야 할 서류를 체크리스트로 정리해요.
        </li>
        <li>
          <strong>놓치기 쉬운 함정</strong> — 중복 신청 무효, 서류 미제출 탈락처럼 실제로 탈락하는 이유를 공고문에서 찾아 3개까지 짚어 드려요.
        </li>
        <li>
          <strong>공식 문서</strong> — 공고문 PDF·HWP 원본을 우리 다운로드 안내 페이지를 거쳐 내려받을 수 있어요.
        </li>
      </ul>

      <h2>왜 만들었나요</h2>
      <p>
        공공임대 공고는 여러 사이트에 나뉘어 있고, 사이트마다 표 모양과 첨부 형식이 달라요. LH청약플러스, SH 홈페이지,
        GH청약센터를 번갈아 열어 보다 보면 정작 내가 신청할 수 있는지, 보증금이 얼마인지를 놓치기 쉬워요.
        공공임대모아는 같은 기준으로 정리해 &ldquo;내 조건으로 어디에 넣을 수 있는지&rdquo;를 빠르게 판단할 수 있게 도와요.
      </p>

      <h2>자료를 읽을 때 알아 두세요</h2>
      <ul>
        <li>
          <strong>공고일 기준</strong> — 무주택·나이·혼인 기간 같은 자격은 그 공고의 입주자모집공고일 기준으로 판단해요. 제목과 공고일을 먼저 확인해 주세요.
        </li>
        <li>
          <strong>공사·공고마다 다름</strong> — 같은 유형이라도 소득 기준(%)·자산 한도·순위 요건이 공고마다 달라요. 다른 공고의 숫자를 그대로 적용하면 안 돼요.
        </li>
        <li>
          <strong>최종 판단</strong> — 자격 확인과 당첨은 공사의 심사와 사회보장정보시스템 조회로 정해져요. 공공임대모아는 공고문을 읽기 쉽게 정리해 보여 드리는 곳이에요.
        </li>
      </ul>

      <h2>청약 팁·경험</h2>
      <p>
        실제로 청약해 본 분들의 팁과 경험을 <Link href="/community">게시판</Link>에서 볼 수 있어요. 팁·경험은 누구나
        끝까지 읽을 수 있고, 쓰기와 댓글은 로그인한 회원만 할 수 있어요. 잘못된 정보 제보나 사이트에 바라는 점은
        &lsquo;건의·제보&rsquo;로 받으며, 이 글은 작성자와 운영자만 볼 수 있어요.
      </p>

      <h2>오류 신고</h2>
      <p>
        공고문과 다른 내용을 발견하시면 <Link href="/contact">문의·오류 신고</Link>에 알려 주세요. 원문과 대조해 고치고, 고친 날짜를
        남겨요.
      </p>

      <h2>운영자</h2>
      <div className="not-prose mt-2">
        <Banner status="info" title="자격 확인과 당첨은 공사의 심사로 정해져요. 공공임대모아는 공고문을 읽기 쉽게 정리해 보여 드리는 곳이에요." />
      </div>
      <ul>
        <li>운영: {OPERATOR.name}</li>
        <li>
          문의: <ContactChannel email={OPERATOR.email} /> · <Link href="/contact">문의·오류 신고 안내</Link>
        </li>
      </ul>
    </LegalPage>
  );
}
