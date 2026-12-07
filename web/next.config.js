/** @type {import('next').NextConfig} */

/**
 * 모든 응답에 붙는 보안 헤더.
 *  - X-Frame-Options: DENY — 다른 사이트가 우리 화면을 iframe 에 넣어 클릭을 가로채지 못하게(클릭재킹)
 *  - X-Content-Type-Options: nosniff — 브라우저가 Content-Type 을 무시하고 파일을 해석하지 않게
 *  - Referrer-Policy — 바깥으로 나갈 때 경로·검색어는 빼고 출처만 알려 준다
 *  - Permissions-Policy — 이 사이트가 쓰지 않는 기기 기능(카메라·마이크·위치 등)은 끈다
 *  - Strict-Transport-Security — 한 번 HTTPS 로 온 브라우저는 계속 HTTPS 로만
 */
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-DNS-Prefetch-Control", value: "on" },
];

/**
 * 개인화 화면·개인 데이터 API 는 **어디에도 저장하지 않는다.**
 * 브라우저 캐시·중간 프록시가 남기면, 같은 기기를 다음에 쓰는 사람이 앞사람의 찜·조건·이메일을 본다.
 */
const noStore = [{ key: "Cache-Control", value: "private, no-store, max-age=0, must-revalidate" }];

/**
 * 공개 화면의 CDN 캐시 — 하루(86,400초). 공고는 하루 한 번(07:30 수집) 바뀐다.
 * worker.ts 의 엣지 캐시와 같은 규칙이고, Cloudflare Cache Rule 을 켜 두었을 때도 같은 값이 쓰인다.
 * 개인·운영 경로(`/mypage`·`/admin`·개인 API)는 아래 noStore 가 덮어쓴다.
 */
const publicCache = [{ key: "Cache-Control", value: "public, max-age=0, s-maxage=86400, stale-while-revalidate=86400" }];
const PUBLIC_PATHS = [
  "/",
  "/latest",
  "/open",
  "/post/:slug",
  "/post/:slug/download",
  "/category/:slug",
  "/region/:sido",
  "/compare",
  "/compare/:slug",
  "/calculator",
  "/calculator/deposit",
  "/calculator/eligibility",
  "/community",
  "/glossary",
  "/guide",
  "/prepare/:year",
  "/about",
  "/contact",
  "/privacy",
  "/terms",
];

/**
 * 배포 판 — 엣지 캐시(worker.ts)가 이 값으로 키를 나눈다.
 * 재배포하면 값이 바뀌므로 옛 HTML 이 계속 나가지 않고, 새 배포 전까지는 캐시가 유지된다.
 *
 * 2026-12-07: 커밋 SHA 만 쓰면 **같은 커밋으로 다시 배포**했을 때(수집 뒤 수동 Run workflow) 값이 그대로라
 * 엣지가 옛 HTML 을 계속 내보냈다. 워크플로가 BUILD_ID(커밋+실행번호)를 넘기면 그 값을 쓴다.
 */
const BUILD_ID =
  process.env.BUILD_ID ||
  // GitHub Actions 는 실행마다 GITHUB_RUN_ID 를 넣어 준다 — 같은 커밋으로 다시 배포해도 키가 바뀐다.
  // (워크플로를 고치지 않아도 되도록 기본 환경변수만 쓴다. GITHUB_RUN_ID 가 없으면 커밋 SHA 로 돌아간다)
  [process.env.GITHUB_SHA, process.env.GITHUB_RUN_ID].filter(Boolean).join("-") ||
  process.env.CF_PAGES_COMMIT_SHA ||
  "local";

/**
 * 공개 읽기 API 의 CORS — 허용 출처는 요청 Origin 을 보고 응답 코드(lib/api-guard.ts)가 정한다.
 * 여기서는 프리플라이트에 필요한 메서드·헤더만 알려 준다. `Access-Control-Allow-Origin: *` 는
 * 어느 사이트든 목록 JSON 을 읽어 갈 수 있어 2026-12-03 에 걷어냈다.
 */
const publicCors = [
  { key: "Access-Control-Allow-Methods", value: "GET,OPTIONS" },
  { key: "Access-Control-Allow-Headers", value: "Content-Type" },
];

const PERSONAL_PATHS = [
  "/mypage",
  "/mypage/:path*",
  "/admin",
  "/admin/:path*",
];

const PERSONAL_APIS = [
  "/api/notify-prefs",
  "/api/profile",
  "/api/bookmarks",
  "/api/push/:path*",
  "/api/account",
  "/api/match",
];

const nextConfig = {
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // 서버가 Next.js 라는 사실을 헤더로 알리지 않는다 (버전별 취약점 스캔의 실마리)
  poweredByHeader: false,
  generateBuildId: async () => BUILD_ID,
  // 외부 이미지 허용 도메인 (Next 16: images.domains 제거 → remotePatterns)
  images: {
    remotePatterns: [{ protocol: "https", hostname: "lh3.googleusercontent.com" }],
  },
  // 환경변수 (클라이언트 노출 허용)
  env: {
    NEXT_PUBLIC_URL: process.env.NEXT_PUBLIC_URL,
    NEXT_PUBLIC_ADSENSE_ID: process.env.NEXT_PUBLIC_ADSENSE_ID,
    NEXT_PUBLIC_OPERATOR_NAME: process.env.NEXT_PUBLIC_OPERATOR_NAME,
    NEXT_PUBLIC_CONTACT_EMAIL: process.env.NEXT_PUBLIC_CONTACT_EMAIL,
    NEXT_PUBLIC_GA_ID: process.env.NEXT_PUBLIC_GA_ID,
  },
  // vercel.json 에 있던 것 — Cloudflare 에서도 같게 돌도록 Next 설정으로 옮김
  async rewrites() {
    return [{ source: "/sitemap.xml", destination: "/api/sitemap" }];
  },
  // 예전에 퍼진 글별 공유 이미지 주소는 기본 이미지로
  async redirects() {
    return [{ source: "/og", destination: "/og-default.png", permanent: true }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: [...securityHeaders, { key: "x-build-id", value: BUILD_ID }] },
      ...PUBLIC_PATHS.map((source) => ({ source, headers: publicCache })),
      { source: "/api/:route(programs|stats|post|sitemap)/:path*", headers: publicCors },
      ...[...PERSONAL_PATHS, ...PERSONAL_APIS].map((source) => ({ source, headers: noStore })),
    ];
  },
};

module.exports = nextConfig;
