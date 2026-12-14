import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// 개인 화면·API·로그인은 색인 제외. 검색엔진과 AI 검색 크롤러는 명시적으로 허용.
const PRIVATE = ["/api/", "/mypage", "/auth/", "/admin/"];
// AI 에이전트·검색봇이 읽어야 하는 **읽기 전용 GET** API — llms.txt 가 "여기서 받아 가라"고 안내하는 경로.
// 2026-12-14 점검: robots 가 /api/ 를 통째로 막아 llms.txt 의 안내가 스스로 무효였다(robots 를 지키는
// 크롤러는 /api/programs 에 닿을 수 없었다). 아래 경로만 연다 — 쓰기·인증 경로(/api/bookmarks,
// /api/community/posts 의 POST, /api/account, /api/auth/…)는 /api/ 차단을 그대로 따른다.
// 길이가 긴 경로가 이기므로(robots 표준) /api/ 차단과 공존한다.
// Cloudflare WAF·봇 규칙은 이 파일 밖에서 관리된다 — 배포 뒤 이 세 경로가 200 으로 열리는지 확인할 것.
const PUBLIC_API = ["/api/programs", "/api/post", "/api/stats"];
const AI_BOTS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User",
  "ClaudeBot", "Claude-SearchBot", "Claude-User",
  "PerplexityBot", "Perplexity-User",
  "Google-Extended", "Applebot-Extended",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: ["/", ...PUBLIC_API], disallow: PRIVATE },
      { userAgent: AI_BOTS, allow: ["/", ...PUBLIC_API], disallow: PRIVATE },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
