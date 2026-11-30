"use client";

import { useEffect, useState } from "react";

/**
 * 주소의 쿼리 문자열(?cat=·?q=…)을 **브라우저에서만** 읽는다.
 *
 * `next/navigation` 의 `useSearchParams()` 를 쓰면, 정적으로 미리 만든 페이지에서는
 * "이 훅을 쓰는 컴포넌트 트리를 가장 가까운 Suspense 경계까지 클라이언트에서만 그린다" 로 빠진다.
 * 그러면 서버가 보내는 HTML 에 지원사업 목록이 사라져 검색엔진·AI 크롤러가 첫 화면을 못 읽는다
 * (이 사이트의 첫 화면 SSR 목적이 그것이다).
 *
 * 그래서 첫 그림은 서버가 그린 그대로 두고 — 서버 렌더에서는 빈 조건 — 브라우저가 붙은 뒤
 * 주소를 읽어 필터를 맞춘다. 주소를 바꾸는 쪽(update)도 이 값을 바로 갱신해 다시 불러오게 한다.
 */
export function useUrlParams(): [URLSearchParams, (qs: string) => void] {
  // 서버 렌더와 첫 하이드레이션이 같은 결과가 되도록 빈 값에서 시작한다
  const [qs, setQs] = useState("");

  useEffect(() => {
    const read = () => setQs(window.location.search.replace(/^\?/, ""));
    read(); // 첫 마운트 — ?cat=·?q= 로 들어온 주소를 반영
    // 뒤로 가기·앞으로 가기로 주소만 바뀌면 라우터가 다시 그리지 않는다
    window.addEventListener("popstate", read);
    return () => window.removeEventListener("popstate", read);
  }, []);

  return [new URLSearchParams(qs), setQs];
}
