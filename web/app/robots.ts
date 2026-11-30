import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

// 개인 화면·API·로그인은 색인 제외. 검색엔진과 AI 검색 크롤러는 명시적으로 허용.
const PRIVATE = ["/api/", "/mypage", "/auth/", "/admin/"];
const AI_BOTS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User",
  "ClaudeBot", "Claude-SearchBot", "Claude-User",
  "PerplexityBot", "Perplexity-User",
  "Google-Extended", "Applebot-Extended",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE },
      { userAgent: AI_BOTS, allow: "/", disallow: PRIVATE },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
