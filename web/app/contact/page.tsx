import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { CONTACT_BOARD_HREF } from "@/components/LegalPage";
import { OPERATOR, SITE_NAME, SITE_URL } from "@/lib/site";

const TITLE = "문의·오류 신고";
const DESCRIPTION =
  "공공임대모아 정보가 틀렸거나 바뀌었을 때, 서비스 이용 중 불편한 점이 있을 때 연락하는 방법을 안내해요. 접수·자격 같은 신청 문의는 해당 공사(LH·SH·GH)로 해 주세요.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/contact` },
  openGraph: { title: `${TITLE} | ${SITE_NAME}`, description: DESCRIPTION, url: `${SITE_URL}/contact`, siteName: SITE_NAME },
};

export default function ContactPage() {
  return (
    <LegalPage
      path="/contact"
      title={TITLE}
      lead="정보가 틀렸거나 바뀐 것을 발견하셨다면 알려 주세요. 원문과 대조해서 고치고, 고친 날짜로 정보 확인일을 바꿔요."
    >
      <h2>문의·오류 제보는 게시판으로 받아요</h2>
      <p>
        정보가 틀렸거나 바뀐 것을 발견하셨다면{" "}
        <Link href={CONTACT_BOARD_HREF}>청약 팁·경험 게시판의 &lsquo;건의·제보&rsquo;</Link>에 남겨 주세요. 로그인한 뒤{" "}
        <strong>글쓰기</strong>에서 분류를 &lsquo;건의·제보&rsquo;로 고르면 올라가요. 글쓰기는 스팸을 막으려고 회원만 할 수 있고,
        남긴 글은 <strong>작성한 본인과 관리자만</strong> 볼 수 있어요. 계정·개인 사정을 적어도 괜찮아요.
      </p>
      <ul>
        <li>운영: {OPERATOR.name}</li>
        {OPERATOR.email ? (
          <li>
            이메일: <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>
          </li>
        ) : null}
      </ul>
      <p>
        남겨 주신 글을 확인하고, 정보를 고친 경우에는 그 게시판에 댓글로 알려 드려요. 보통 영업일 기준 3일 안에 확인해요.
      </p>

      <h2>오류 신고할 때 적어 주시면 좋은 것</h2>
      <ol>
        <li>제목에 페이지 주소 (예: home.mmiinngg.com/post/…)</li>
        <li>틀린 부분 (예: &ldquo;신청 기간이 12월 31일까지로 바뀌었어요&rdquo;)</li>
        <li>바른 정보를 확인한 곳 (공고문 링크, 담당 기관 안내 등)</li>
      </ol>

      <h2>이런 문의는 공식 기관으로 해 주세요</h2>
      <p>
        공공임대모아는 <strong>공사 공식 사이트가 아니라서</strong> 청약 접수, 자격 확인, 서류 심사는 할 수 없어요.
        아래 공사나 각 공고 페이지에 적힌 문의처로 연락해 주세요.
      </p>
      <ul>
        <li>
          LH(한국토지주택공사): LH콜센터 <strong>1600-1004</strong> ·{" "}
          <a href="https://apply.lh.or.kr" target="_blank" rel="noopener noreferrer">LH청약플러스</a>
        </li>
        <li>
          SH(서울주택도시개발공사): 대표전화 <strong>1600-3456</strong> ·{" "}
          <a href="https://www.i-sh.co.kr" target="_blank" rel="noopener noreferrer">SH 홈페이지</a>
        </li>
        <li>
          GH(경기주택도시공사): 대표전화 <strong>1588-0466</strong> ·{" "}
          <a href="https://apply.gh.or.kr" target="_blank" rel="noopener noreferrer">GH청약센터</a>
        </li>
      </ul>

      <h2>개인정보·계정 관련</h2>
      <p>
        회원 탈퇴는 로그인 후 <Link href="/mypage">찜한 공고</Link> 화면 맨 아래에서 바로 할 수 있어요. 그 밖의 내 정보 열람·수정·삭제는{" "}
        <Link href={CONTACT_BOARD_HREF}>청약 팁·경험 게시판의 &lsquo;건의·제보&rsquo;</Link>에 가입한 계정(이메일 또는 소셜 로그인 종류)을 적어
        남겨 주세요. 자세한 내용은 <Link href="/privacy">개인정보처리방침</Link>을 확인해 주세요.
      </p>
    </LegalPage>
  );
}
