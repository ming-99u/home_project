import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { CONTACT_BOARD_HREF } from "@/components/LegalPage";
import { OPERATOR, POLICY_EFFECTIVE_DATE, SITE_NAME, SITE_URL } from "@/lib/site";
import { enabledProviderNames } from "@/lib/oauth-providers";

const TITLE = "이용약관";
const DESCRIPTION =
  "공공임대모아 서비스를 이용할 때의 기본 약속이에요. 제공하는 정보의 성격, 회원과 운영자의 책임, 광고 게재에 대해 안내해요.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/terms` },
  openGraph: { title: `${TITLE} | ${SITE_NAME}`, description: DESCRIPTION, url: `${SITE_URL}/terms`, siteName: SITE_NAME },
};

export default function TermsPage() {
  // 소셜 로그인은 키가 들어온 것만 켜진다 — 약관도 켜진 것만 적는다 (lib/oauth-providers)
  const social = enabledProviderNames();
  return (
    <LegalPage path="/terms" title={TITLE} updated={POLICY_EFFECTIVE_DATE}>
      <h2>제1조 (목적)</h2>
      <p>
        이 약관은 {OPERATOR.name}(이하 &ldquo;운영자&rdquo;)가 제공하는 공공임대모아(이하 &ldquo;서비스&rdquo;)를 이용할 때 운영자와
        이용자 사이의 권리·의무와 책임을 정해요.
      </p>

      <h2>제2조 (서비스 내용)</h2>
      <ol>
        <li>공사(LH·SH·GH)가 공개한 공공임대주택 모집공고를 정리해 보여 주는 서비스</li>
        <li>공사가 공개한 공고를 공급 유형·지역별로 정리한 목록</li>
        <li>회원이 남긴 후기·꿀팁과 건의·제보 게시판</li>
      </ol>

      <h2>제3조 (정보의 성격과 한계)</h2>
      <ol>
        <li>
          서비스는 <strong>공사 공식 사이트가 아니며</strong>, 공사와 관계없는 민간 정보 서비스예요. 청약 접수나
          대행하지 않아요.
        </li>
        <li>
          자료는 공사가 공개한 원문을 바탕으로 정리한 것이고, 원문이 바뀌거나 정리 과정에서 차이가 생길 수 있어요.
          신청 전에 반드시 각 상세 페이지의 공식 링크나 담당 기관에서 최신 내용을 확인해 주세요.
        </li>
        <li>
          자료에 정리한 기간·보증금·자격은 원문을 옮겨 적은 참고값이에요. 실제 자격 확인과 당첨은 공사의 심사와 사회보장정보시스템 조회로 정해져요.
        </li>
      </ol>

      <h2>제4조 (회원가입과 계정)</h2>
      <ol>
        <li>
          {social ? `이메일 또는 ${social} 계정으로 가입할 수 있고, ` : "이메일로 가입할 수 있고, "}
          회원이 아니어도 자료 보기와 검색은 쓸 수 있어요.
        </li>
        <li>
          <strong>만 14세 이상만 가입할 수 있어요.</strong> 가입할 때 이용약관·개인정보 수집·이용과 함께 개인정보 국외 이전에 동의해야
          하고, 후기·건의 작성은 로그인한 회원만 할 수 있어요.
        </li>
        <li>회원은 본인 정보로 가입해야 하고, 계정을 다른 사람에게 넘기거나 빌려주면 안 돼요.</li>
        <li>
          회원은 언제든 <Link href="/mypage">찜한 자료</Link> 화면의 &lsquo;회원 탈퇴&rsquo;에서 탈퇴할 수 있어요. 자세한 내용은{" "}
          <Link href="/privacy">개인정보처리방침</Link> 5항을 확인해 주세요.
        </li>
      </ol>

      <h2>제5조 (이용자가 하면 안 되는 일)</h2>
      <ul>
        <li>자동화 도구로 서비스에 과도한 요청을 보내 운영을 방해하는 일</li>
        <li>서비스 정보를 &lsquo;공식 정부 정보&rsquo;처럼 꾸며 다른 사람을 속이는 일</li>
        <li>다른 사람의 계정·개인정보를 몰래 쓰는 일</li>
        <li>광고를 일부러 반복 클릭하거나 클릭을 부탁하는 일</li>
      </ul>
      <p>이런 일이 확인되면 운영자는 이용을 제한하거나 계정을 정지할 수 있어요.</p>

      <h2>제6조 (광고)</h2>
      <p>
        운영자는 서비스 운영비를 마련하려고 화면에 광고(Google 애드센스 등)를 게재할 수 있어요. 광고 내용과 광고주와의 거래는 각
        광고주의 책임이고, 운영자가 추천하거나 보증하지 않아요.
      </p>

      <h2>제7조 (서비스 변경·중단)</h2>
      <p>
        운영자는 공공 데이터 제공 중단, 시스템 점검, 운영상 이유로 서비스 전부나 일부를 바꾸거나 멈출 수 있어요. 중요한 변경은
        미리 서비스 화면에 알려요.
      </p>

      <h2>제8조 (저작권)</h2>
      <ol>
        <li>원문 공공 데이터의 권리는 각 제공 기관에 있고, 서비스는 공공 데이터 이용 조건에 따라 출처를 표시해 써요.</li>
        <li>서비스가 새로 쓴 설명문·화면 구성의 권리는 운영자에게 있어요. 출처를 밝히면 개인적·비영리적으로 인용할 수 있어요.</li>
      </ol>

      <h2>제9조 (책임의 한계)</h2>
      <p>
        운영자는 정보를 정확하게 정리하려고 노력하지만, 공공 데이터 자체의 오류나 원문 변경, 이용자가 공식 기관 확인 없이 내린
        판단으로 생긴 손해에 대해서는 고의 또는 중대한 과실이 없는 한 책임지지 않아요.
      </p>

      <h2>제10조 (분쟁 해결)</h2>
      <p>
        서비스 이용으로 분쟁이 생기면 먼저{" "}
        <Link href={CONTACT_BOARD_HREF}>회원 후기·건의 게시판의 &lsquo;건의·제보&rsquo;</Link>에 남겨 주세요.
        {OPERATOR.email ? (
          <>
            {" "}이메일(<a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>)로도 받아요.
          </>
        ) : null}{" "}
        협의가 안 되면 대한민국 법을 따르고, 「민사소송법」에 따른 관할 법원에서 해결해요.
      </p>

      <h2>부칙</h2>
      <p>
        <strong>이 약관은 {POLICY_EFFECTIVE_DATE}부터 시행해요.</strong>
      </p>
    </LegalPage>
  );
}
