"use client";

import { Badge } from "@astryxdesign/core/Badge";
import { TabList, Tab } from "@astryxdesign/core/TabList";
import { useRouter, usePathname } from "next/navigation";
import { ALL_CATEGORIES, categoryLabel } from "@/lib/constants";

interface RegionCategoryTabsProps {
  activeCat: string;
  counts?: Record<string, number>;
}

export default function RegionCategoryTabs({ activeCat, counts }: RegionCategoryTabsProps) {
  const router = useRouter();
  const pathname = usePathname();

  const handleChange = (cat: string) => {
    if (cat === "전체") {
      router.push(pathname);
    } else {
      router.push(`${pathname}?cat=${encodeURIComponent(cat)}`);
    }
  };

  // 홈(HomeClient)의 분야 탭과 같은 모양 — 좁으면 가로로 밀린다
  return (
    <TabList value={activeCat} onChange={handleChange} hasDivider>
      {ALL_CATEGORIES.map(({ name }) => {
        const count = name === "전체" ? undefined : counts?.[name];
        return (
          <Tab
            key={name}
            value={name}
            label={categoryLabel(name)}
            endContent={count !== undefined && count > 0 ? <Badge label={count} /> : undefined}
          />
        );
      })}
    </TabList>
  );
}
