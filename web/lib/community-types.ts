/**
 * 게시판 화면용 타입 — 클라이언트 컴포넌트가 쓰는 것만 모은 곳.
 *
 * lib/community.ts(supabase 클라이언트 보유)를 클라이언트에서 임포트하면 서버 키 안내 주석이
 * 번들에 섞이고, 실수로 값까지 넘어갈 수 있다. 그래서 타입만 이 파일에 둔다.
 */
import type { CommunityCategory, WritableCategory } from "./community-rules";

export type { CommunityCategory, WritableCategory } from "./community-rules";

export interface CommunityPost {
  id: string;
  category: CommunityCategory;
  title: string;
  /** 본문 전문 — 볼 수 있는 사람에게 그대로 보인다. 건의·제보는 작성자·운영자만 */
  body: string;
  /** 목록 한 줄 소개·검색 카드 설명화 — 본문 앞 2줄 */
  excerpt: string;
  author: string;
  mine: boolean;
  programId: string | null;
  programName: string | null;
  programSlug: string | null;
  tips: { outcome: string | null; duration: string | null; docs: string | null };
  commentCount: number;
  createdAt: string;
  /**
   * 글의 출처 구분(내부용) — member = 회원이 직접 쓴 글 / web_summary = 파이프라인이 채운 후기 글.
   * 화면에서는 둘을 나눠 보여 주지 않는다(글쓴이는 늘 같은 익명 닉네임). 026 전 DB 에서는 늘 member 로 온다.
   */
  sourceType?: "member" | "web_summary";
}

export interface CommunityComment {
  id: string;
  body: string;
  author: string;
  mine: boolean;
  createdAt: string;
  replies: CommunityComment[];
}

export interface PostList {
  items: CommunityPost[];
  /** 늘 0 — 예전 "로그인하면 더 볼 수 있는 글 수" 의 자리다. 응답 모양을 깨지 않게 남겨 둔다 */
  lockedCount: number;
  total: number;
  /** 지원사업 상세에서만 — 그 사업의 공개 후기·꿀팁 수(건의·제보 제외). 상단 메타의 "회원 후기 N" */
  reviewTotal?: number;
  /** false = 025 마이그레이션 전(테이블 없음) — 화면은 "준비 중" 안내 */
  ready: boolean;
}

/** 작성 폼이 서버로 보내는 값 — 검증은 서버(lib/community-rules.ts)가 다시 한다 */
export interface PostDraft {
  category: WritableCategory;
  title: string;
  content: string;
  tipOutcome?: string | null;
  tipDuration?: string | null;
  tipDocs?: string | null;
}
