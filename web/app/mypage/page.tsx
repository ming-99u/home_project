"use client";

/**
 * 찜한 자료 — 로그인 계정(home_bookmarks) 또는 이 브라우저(localStorage)에 저장한 자료를 보여 준다.
 * 알림 설정·맞춤 조건은 두지 않는다: 공공임대모아는 ⑴ 새 자료 목록(/latest) ⑵ 찜 목록 두 가지로만 이어 간다.
 */
import { Banner } from "@astryxdesign/core/Banner";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Link as AxLink } from "@astryxdesign/core/Link";
import { Text } from "@astryxdesign/core/Text";
import { useSession } from "next-auth/react";
import BookmarkList from "@/components/BookmarkList";
import DeleteAccount from "@/components/DeleteAccount";

export default function MyPage() {
  const { status, data: session } = useSession();
  const loggedIn = status === "authenticated";
  const loading = status === "loading";

  return (
    <div className="mx-auto max-w-3xl px-4 py-8">
      <header className="mb-6">
        <Heading level={1}>찜한 자료</Heading>
        <Text as="p" display="block" color="secondary" className="mt-1">
          나중에 다시 볼 자료를 모아 둡니다. 로그인하면 계정에, 로그인하지 않으면 이 브라우저에 저장돼요.
        </Text>
      </header>

      {loading ? (
        <Card elevation="low" padding={6}><span className="skeleton-shimmer block h-24 w-full" /></Card>
      ) : loggedIn ? (
        <div className="space-y-4">
          <Card elevation="low" padding={5}>
            <Heading level={2} accessibilityLevel={3} className="mb-1">{session?.user?.name || "회원"} 님</Heading>
            <Text as="p" display="block" color="secondary" size="sm">
              {session?.user?.email || "소셜 계정으로 로그인했어요."}
            </Text>
          </Card>
          <BookmarkList />
          <div className="pt-2">
            <Text as="p" display="block" color="secondary" size="sm" className="mb-2">
              <AxLink href="/latest" weight="semibold">새로 올라온 자료 보기 →</AxLink>
            </Text>
          </div>
          <DeleteAccount />
        </div>
      ) : (
        <div className="space-y-4">
          <Banner
            status="info"
            title="로그인하면 찜한 자료가 계정에 저장돼요"
            description="다른 기기에서도 같은 목록을 보고, 자료가 정리되거나 신청 기간이 바뀌면 목록에서 바로 확인할 수 있어요."
          />
          <BookmarkList />
          <Card elevation="low" padding={5}>
            <Heading level={2} accessibilityLevel={3} className="mb-1">계정</Heading>
            <Text as="p" display="block" color="secondary" size="sm">
              <AxLink href="/auth/login?callbackUrl=%2Fmypage" weight="semibold">로그인</AxLink>{" "}
              또는 <AxLink href="/auth/signup?callbackUrl=%2Fmypage" weight="semibold">회원가입</AxLink>하면
              이 브라우저의 찜이 계정으로 옮겨져요.
            </Text>
          </Card>
        </div>
      )}
    </div>
  );
}
