import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import type { Metadata } from "next";
import Link from "next/link";
import LegalPage, { CONTACT_BOARD_HREF } from "@/components/LegalPage";
import { OPERATOR, POLICY_EFFECTIVE_DATE, SITE_NAME, SITE_URL } from "@/lib/site";
import { PROVIDER_META, enabledProviderNames, enabledProviders } from "@/lib/oauth-providers";

const TITLE = "개인정보처리방침";
const DESCRIPTION =
  "공공임대모아가 어떤 개인정보를 왜 받고 얼마나 보관하는지, 광고 쿠키를 어떻게 쓰는지, 내 정보를 보거나 지우려면 어떻게 하는지 안내해요.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: `${SITE_URL}/privacy` },
  openGraph: { title: `${TITLE} | ${SITE_NAME}`, description: DESCRIPTION, url: `${SITE_URL}/privacy`, siteName: SITE_NAME },
};

// 소셜 로그인 활성화 여부는 런타임 환경변수로 정해지므로 빌드 시점에 굳히지 않는다
export const dynamic = "force-dynamic";

const ext = { target: "_blank", rel: "noopener noreferrer" } as const;

export default function PrivacyPage() {
  // 소셜 로그인은 키가 들어온 것만 켜진다 — 방침에 적는 수집 항목·수탁자도 켜진 것만 (lib/oauth-providers)
  const social = enabledProviders();
  const socialNames = enabledProviderNames();
  const kakaoNaver = social.filter((id) => id !== "google").map((id) => PROVIDER_META[id].short);
  return (
    <LegalPage
      path="/privacy"
      title={TITLE}
      updated={POLICY_EFFECTIVE_DATE}
      lead={`${OPERATOR.name}(이하 "운영자")는 공공임대모아(${SITE_URL.replace(/^https?:\/\//, "")}, 이하 "서비스") 이용자의 개인정보를 「개인정보 보호법」에 따라 처리하고, 아래와 같이 안내해요.`}
    >
      <h2>1. 받는 개인정보와 이유</h2>
      <p>회원가입 없이도 공고 보기·검색·찜은 모두 쓸 수 있어요. 아래 정보는 해당 기능을 쓸 때만 받아요.</p>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHeaderCell>언제</TableHeaderCell>
              <TableHeaderCell>받는 항목</TableHeaderCell>
              <TableHeaderCell>왜</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>이메일로 가입</TableCell>
              <TableCell>(필수) 이메일, 비밀번호(복원할 수 없게 암호화해 저장), 이름</TableCell>
              <TableCell>회원 식별, 로그인</TableCell>
            </TableRow>
            {socialNames && (
              <TableRow>
                <TableCell>{socialNames}로 가입</TableCell>
                <TableCell>(필수) 각 서비스가 주는 회원 식별값, 이메일, 이름(닉네임)</TableCell>
                <TableCell>회원 식별, 로그인</TableCell>
              </TableRow>
            )}
            <TableRow>
              <TableCell>찜 사용</TableCell>
              <TableCell>(선택) 찜한 자료</TableCell>
              <TableCell>찜 목록 보관</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>후기·건의 쓰기</TableCell>
              <TableCell>(필수) 작성한 글·댓글, 작성자 표시 이름(가운데 글자를 가린 형태)</TableCell>
              <TableCell>게시판 표시, 작성자 본인 확인(수정·삭제)</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>서비스 이용 중 자동으로</TableCell>
              <TableCell>접속 IP, 브라우저 종류, 접속 일시, 방문 기록, 쿠키</TableCell>
              <TableCell>로그인 유지, 보안·부정 이용 방지, 광고 제공(6항)</TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </div>
      <p>
        <strong>만 14세 미만은 가입할 수 없어요.</strong> 만 14세 미만 아동의 개인정보는 법정대리인의 동의가 있어야 처리할 수 있는데
        (「개인정보 보호법」 제22조의2), 이 서비스는 법정대리인 동의를 확인하는 절차를 두지 않아 가입을 받지 않아요. 만 14세 미만 아동의
        정보가 동의 없이 들어온 것을 알게 되면 지체 없이 파기해요.
      </p>
      <p>
        로그인하지 않고 쓴 찜 목록과 최근 고른 지역은 운영자 서버가 아니라 <strong>이용자 브라우저 저장소에만</strong> 남아요.
        브라우저 데이터를 지우면 함께 사라져요.
      </p>

      <h2>2. 보관 기간</h2>
      <ul>
        <li>회원 정보·찜·게시글: 회원 탈퇴 때까지. 탈퇴하면 바로 지워요.</li>
        <li>접속 기록: 「통신비밀보호법」에 따라 3개월.</li>
        <li>
          장애 복구용 백업: 운영자가 직접 다운로드해 암호화해 둔 데이터베이스 백업을 <strong>최대 30일</strong> 보관한 뒤 파기해요. 탈퇴한
          회원의 정보도 백업에 남아 있을 수 있지만, 그 백업은 30일이 지나면 지워지고 다른 목적으로 쓰지 않아요. (호스팅·데이터베이스
          사업자가 자동 백업을 제공하는 경우에는 그 사업자의 보관 정책을 따르며, 보관 기간은 이 조항의 기간을 넘지 않아요.)
        </li>
      </ul>

      <h2>3. 다른 곳에 주는 경우</h2>
      <p>
        운영자는 이용자의 개인정보를 다른 회사나 기관에 <strong>제공하지 않아요.</strong> 법령에 따라 수사기관 등이 정해진 절차로
        요구하는 경우만 예외예요.
      </p>

      <h2 id="overseas">4. 처리를 맡기는 곳과 개인정보 국외 이전</h2>
      <p>서비스를 운영하려고 아래 회사에 일부 처리를 맡겨요. 이 가운데 일부는 해외에 있는 서버에서 정보를 처리하므로, 「개인정보 보호법」 제28조의8 에 따라 국외 이전에 대해 아래와 같이 알려 드려요.</p>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHeaderCell>회사 (이전받는 자)</TableHeaderCell>
              <TableHeaderCell>맡기는 일</TableHeaderCell>
              <TableHeaderCell>넘어가는 정보</TableHeaderCell>
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow>
              <TableCell>Vercel Inc. (미국)</TableCell>
              <TableCell>웹사이트 호스팅·화면 제공</TableCell>
              <TableCell>접속 기록(IP·브라우저 종류·접속 일시)</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Supabase Inc. (호주 · ap-southeast-2)</TableCell>
              <TableCell>데이터베이스 보관</TableCell>
              <TableCell>1항의 회원·찜·게시글 정보</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Resend Inc. (미국)</TableCell>
              <TableCell>비밀번호 재설정 메일 발송</TableCell>
              <TableCell>이메일 주소, 재설정 링크</TableCell>
            </TableRow>
            <TableRow>
              <TableCell>Google LLC (미국)</TableCell>
              <TableCell>
                광고 제공(애드센스){social.includes("google") ? ", 구글 로그인" : ""}
                {process.env.NEXT_PUBLIC_GA_ID ? ", 방문 통계(애널리틱스)" : ""}
              </TableCell>
              <TableCell>쿠키·광고 식별자{social.includes("google") ? ", 구글 계정 식별값" : ""}</TableCell>
            </TableRow>
            {kakaoNaver.length > 0 && (
              <TableRow>
                <TableCell>{kakaoNaver.join(", ")} (한국)</TableCell>
                <TableCell>소셜 로그인</TableCell>
                <TableCell>각 서비스 회원 식별값</TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <h3>국외 이전 고지</h3>
      <ul>
        <li>
          <strong>이전되는 개인정보 항목:</strong> 위 표의 &lsquo;넘어가는 정보&rsquo;. 회원이 아니어도 접속 기록·쿠키가 Vercel·Google 로
          넘어가요.
        </li>
        <li>
          <strong>이전되는 국가:</strong> 미국(Vercel·Resend·Google), 호주(Supabase). 카카오·네이버는 국내에서 처리해요.
        </li>
        <li>
          <strong>이전 시기와 방법:</strong> 회원가입·로그인·찜·게시글 작성처럼 해당 기능을 쓸 때마다 정보통신망(HTTPS)으로
          전송돼요. 따로 모아 두었다가 보내지 않아요.
        </li>
        <li>
          <strong>이전받는 자의 연락처:</strong> 위 표의 회사예요. 각 회사의 개인정보 문의 창구는{" "}
          <a href="https://vercel.com/legal/privacy-policy" {...ext}>Vercel</a>·{" "}
          <a href="https://supabase.com/privacy" {...ext}>Supabase</a>·{" "}
          <a href="https://resend.com/legal/privacy-policy" {...ext}>Resend</a>·{" "}
          <a href="https://policies.google.com/privacy?hl=ko" {...ext}>Google</a> 개인정보처리방침에 안내돼 있어요. 그 밖의 문의는 아래
          보호책임자에게 해 주세요.
        </li>
        <li>
          <strong>이전받는 자의 이용 목적과 보유 기간:</strong> 위 표의 &lsquo;맡기는 일&rsquo;을 하는 동안만 쓰고, 보관 기간은 2항과
          같아요. 회원 탈퇴나 목적 달성 시 지체 없이 파기해요.
        </li>
        <li>
          <strong>거부하는 방법과 절차, 거부했을 때 생기는 일:</strong> 국외 이전은 가입 화면에서 따로 동의를 받고, 동의하지 않으면
          회원으로 가입할 수 없어요(회원 기능을 쓰려면 꼭 필요한 처리라 필수 동의예요). 이미 가입했다면{" "}
          <Link href="/mypage">찜한 자료</Link> 화면의 &lsquo;회원 탈퇴&rsquo;로 동의를 철회할 수 있고, 그러면 찜·게시글 같은 회원
          기능을 쓸 수 없어요. 자료 보기·검색은 회원이 아니어도 그대로 쓸 수 있어요. 광고·통계 쿠키는 6항의 방법으로 따로 끌 수
          있어요.
        </li>
      </ul>

      <h2>5. 내 정보 보기·고치기·지우기</h2>
      <ul>
        <li>
          찜 목록은 로그인 후 <Link href="/mypage">찜한 자료</Link>에서 직접 보고 지울 수 있어요.
        </li>
        <li>
          회원 탈퇴는 로그인 후 <Link href="/mypage">찜한 자료</Link> 화면 맨 아래 &lsquo;회원 탈퇴&rsquo;에서 바로 할 수 있어요. 탈퇴하면 1항의
          회원 정보가 즉시 지워져요.
        </li>
        <li>
          그 밖의 개인정보 열람·정정·삭제·처리 정지는 아래 보호책임자에게 요청해 주세요. 본인 확인 후 10일 안에 처리해요.
        </li>
        <li>만 14세 미만 아동은 가입할 수 없어요. 법정대리인이 아동의 정보 삭제를 요청하려면 아래 보호책임자에게 알려 주세요.</li>
      </ul>

      <h2>6. 쿠키와 광고</h2>
      <p>
        서비스는 로그인 상태를 유지하려고 쿠키를 써요. 또 운영비를 마련하려고 <strong>Google 애드센스</strong> 광고를 보여 줘요.
      </p>
      <ul>
        <li>
          Google을 포함한 제3자 광고 업체는 쿠키를 써서 이용자가 이 사이트나 다른 사이트를 방문한 기록을 바탕으로 광고를 보여 줄 수
          있어요.
        </li>
        <li>
          Google은 광고 쿠키를 써서, Google과 파트너가 이 사이트·다른 사이트 방문 기록에 맞는 광고를 보여 줄 수 있게 해요. 자세한
          내용은{" "}
          <a href="https://policies.google.com/technologies/ads?hl=ko" {...ext}>Google 광고 정책</a>에서 볼 수 있어요.
        </li>
        <li>
          맞춤 광고를 원하지 않으면 <a href="https://adssettings.google.com" {...ext}>Google 광고 설정</a>에서 끌 수 있어요. 다른
          제3자 업체의 맞춤 광고 쿠키는 <a href="https://www.aboutads.info/choices" {...ext}>aboutads.info</a>에서 끌 수 있어요.
        </li>
        {process.env.NEXT_PUBLIC_GA_ID && (
          <li>
            어떤 페이지가 많이 읽히는지 알아보려고 <strong>Google 애널리틱스</strong>를 써요. 쿠키로 방문 페이지·머문 시간·기기 정보를
            개인을 알아볼 수 없는 통계로 모아요.{" "}
            <a href="https://tools.google.com/dlpage/gaoptout?hl=ko" {...ext}>Google 애널리틱스 차단 브라우저 부가 기능</a>으로 끌 수 있어요.
          </li>
        )}
        <li>
          브라우저 설정에서 쿠키를 모두 막을 수도 있어요. 다만 그러면 로그인을 유지할 수 없어요.
        </li>
      </ul>

      <h2>7. 파기 방법</h2>
      <p>보관 기간이 끝나거나 처리 목적을 이루면 데이터베이스에서 다시 살릴 수 없게 지워요. 종이로 출력한 개인정보는 없어요.</p>

      <h2>8. 안전하게 지키는 방법</h2>
      <ul>
        <li>비밀번호는 복원할 수 없는 방식(bcrypt)으로 암호화해 저장해요.</li>
        <li>모든 통신은 HTTPS로 암호화해요.</li>
        <li>데이터베이스 접근 권한은 운영자로만 제한하고, 접근 키는 암호화해 보관해요.</li>
        <li>
          회원·찜·게시글 정보가 있는 테이블은 <strong>행 수준 보안(RLS)</strong> 을 켜서, 서비스 서버가 쓰는 키로만
          접근할 수 있어요. 브라우저에서 데이터베이스로 직접 접근하는 경로는 없어요.
        </li>
      </ul>

      <h2>9. 개인정보가 유출됐을 때</h2>
      <p>
        개인정보가 유출된 것을 알게 되면 「개인정보 보호법」 제34조와 같은 법 시행령에 따라 <strong>지체 없이, 늦어도 72시간 안에</strong>{" "}
        정보주체에게 알려 드려요. 알릴 때는 유출된 개인정보 항목, 유출 시점과 경위, 피해를 줄이기 위해 할 수 있는 일, 운영자가 한 대응,
        신고·상담할 수 있는 곳을 함께 적어요. 일정 규모 이상의 유출이면 개인정보보호위원회와 한국인터넷진흥원에도 신고해요.
      </p>

      <h2>10. 개인정보 보호책임자</h2>
      <ul>
        <li>책임자: {OPERATOR.name}</li>
        <li>
          연락처: <Link href={CONTACT_BOARD_HREF}>회원 후기·건의 게시판의 &lsquo;건의·제보&rsquo;</Link>
          {OPERATOR.email ? (
            <>
              {" · "}
              <a href={`mailto:${OPERATOR.email}`}>{OPERATOR.email}</a>
            </>
          ) : null}{" "}
          — 개인정보 열람·정정·삭제·처리정지 요구와 유출 신고도 이곳으로 받아요. 글쓰기는 로그인한 회원만 할 수 있어요.
        </li>
      </ul>
      <p>개인정보 침해로 상담이나 구제가 필요하면 아래 기관에도 문의할 수 있어요.</p>
      <ul>
        <li>
          개인정보침해 신고센터: 국번 없이 118 (<a href="https://privacy.kisa.or.kr" {...ext}>privacy.kisa.or.kr</a>)
        </li>
        <li>
          개인정보 분쟁조정위원회: 1833-6972 (<a href="https://www.kopico.go.kr" {...ext}>kopico.go.kr</a>)
        </li>
        <li>대검찰청: 국번 없이 1301 · 경찰청: 국번 없이 182</li>
      </ul>

      <h2>11. 바뀔 때 알리는 방법</h2>
      <p>
        이 방침을 바꾸면 시행 7일 전부터 이 페이지에 알려요. 이용자 권리에 중요한 변경이면 30일 전에 알려요.
      </p>
      <p>
        <strong>시행일: {POLICY_EFFECTIVE_DATE}</strong>
      </p>
    </LegalPage>
  );
}
