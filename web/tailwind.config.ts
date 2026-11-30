import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        primary: "#3b82f6",
        "category-childbirth": "#e91e8c",
        "category-childcare": "#10b981",
        "category-youth": "#3b82f6",
        "category-housing": "#f59e0b",
        "category-startup": "#7c3aed",
        "category-other": "#64748b",
      },
      // 보조 글자를 한 단계 키웠다 (xs 12→13, sm 14→15) — 어르신 독자가 많다
      fontSize: { xs: ["0.8125rem", { lineHeight: "1.2rem" }], sm: ["0.9375rem", { lineHeight: "1.4rem" }] },
      fontFamily: {
        sans: [
          "-apple-system",
          "BlinkMacSystemFont",
          "Segoe UI",
          "Noto Sans KR",
          "sans-serif",
        ],
      },
    },
  },
  plugins: [require("@tailwindcss/typography")],
};

export default config;
