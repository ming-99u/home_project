"use client";

/**
 * 소득·자산 자격 체크기 — **주소(`?household=…&cat=…`)로 정해지는 초기값만** 브라우저가 읽는다.
 *
 * 왜: 이 화면이 `searchParams` 를 서버에서 읽으면 요청마다 SSR 이 되어 Workers 무료 플랜 CPU 10ms 를
 * 넘겼다(503 error code 1102, docs/isr-cache.md). 이제 서버는 기본값으로 그려 두고, 브라우저가 주소를
 * 읽어 입력칸 초기값을 채운다 — 홈의 `?cat=`·`?q=` 와 같은 방식(app/useUrlParams.ts).
 *
 * 규칙은 그대로다: 모르는 값·모양이 다른 값은 버리고 화면 기본값을 쓴다(lib/calc-params.ts).
 */
import { useMemo } from "react";
import { useUrlParams } from "@/app/useUrlParams";
import { parseEligibilityParams, queryRecord } from "@/lib/calc-params";
import type { EligibilityRules } from "@/lib/calc-rules";
import type { ProgramRecord } from "@/lib/db";
import EligibilityClient from "./EligibilityClient";

export default function EligibilityWithParams({
  rules,
  related,
}: {
  rules: EligibilityRules;
  related: Record<string, ProgramRecord[]>;
}) {
  const [params] = useUrlParams();
  const qs = params.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- qs 가 같으면 주소도 같다
  const initial = useMemo(() => parseEligibilityParams(queryRecord(params)), [qs]);
  // 주소는 마운트 뒤에 읽히므로 첫 렌더의 initial 은 늘 비어 있다. 화면 상태는 처음 값으로 한 번 정해지니
  // 주소 조건이 바뀌면 key 로 다시 마운트해 입력칸을 채운다(비즈모아 QueryPrefill 과 같은 방식).
  return <EligibilityClient key={qs} rules={rules} initial={initial} related={related} />;
}
