#!/usr/bin/env node
/**
 * 배포 전에 **미리 HTML 로 구워 둘 게시판 글 id** 목록을 만든다 (`npm run build` 앞에서 자동 실행).
 *
 * 왜 필요한가 — `/community/[id]` 는 배포 때 HTML 을 만들어 두고 그대로 쓴다(revalidate=false).
 * 배포 뒤에 새로 쓴 글은 구워 둔 HTML 이 없어서, 그대로 두면 그 주소의 **첫 요청이 서버에서
 * DB 를 읽고 화면을 그린다**. Workers 무료 플랜은 요청당 CPU 10ms 라 그 렌더가 넘기면 503(1102) 이 난다.
 * 그래서 배포 때 구운 id 목록을 화면과 같이 보고, 목록에 없는 id 는 DB 를 읽지 않는 가벼운 껍데기
 * (components/CommunityPostShell)로 바로 보낸다 — 내용은 브라우저가 /api/community/posts/[id] 로 받는다.
 *
 * 목록을 한 곳(lib/community-static-ids.json)에 두고 **구울 때(generateStaticParams)와 화면이 같은 파일**을
 * 보게 한다. 두 곳이 어긋나면 "구웠는데 껍데기가 나가거나, 안 구웠는데 서버 렌더가 도는" 조용한 버그가 된다.
 *
 * 환경값이 없거나 DB 가 잠깐 막혀도 빌드는 계속된다 — 그때는 지난 목록을 그대로 두고 넘어간다.
 * (목록이 비면 미리 굽는 글은 없고 모든 글이 껍데기로 열린다. 기능은 그대로, 첫 그림만 브라우저가 채운다.)
 *
 * 실행: node scripts/community-ids.mjs   (package.json 의 prebuild 가 부른다)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

/** 게시판 글 표 — 사이트마다 접두사만 다르다 */
export const TABLE = "home_community_posts";
/** 한 번에 구울 최대 글 수 — 넘는 옛 글은 껍데기로 열린다(기능은 그대로, 첫 그림만 브라우저가 채운다) */
export const LIMIT = 1000;

const HERE = dirname(fileURLToPath(import.meta.url));
export const OUT = join(HERE, "..", "lib", "community-static-ids.json");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** DB 응답(행 배열) → 구울 id 목록. uuid 모양이 아닌 값·중복은 버린다 */
export function idsFromRows(rows) {
  const seen = new Set();
  for (const row of rows ?? []) {
    const id = typeof row === "string" ? row : row?.id;
    if (typeof id === "string" && UUID.test(id)) seen.add(id.toLowerCase());
  }
  return [...seen];
}

function env(...names) {
  for (const name of names) {
    const value = process.env[name];
    if (value) return value;
  }
  return null;
}

/** 공개 글 id 목록 — 환경값이 없으면 null(그때는 지난 목록을 그대로 둔다) */
export async function fetchIds() {
  const base = env("SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL");
  const key = env("SUPABASE_SERVICE_KEY", "SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY");
  if (!base || !key) return null;
  // 화면과 같은 조건: 숨긴 글 제외, 건의·제보(비공개) 제외, 최신순
  const query = `select=id&is_hidden=eq.false&category=neq.suggestion&order=created_at.desc&limit=${LIMIT}`;
  const res = await fetch(`${base.replace(/\/+$/, "")}/rest/v1/${TABLE}?${query}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
  return idsFromRows(await res.json());
}

/** 지난 목록 — 실패했을 때 그대로 두기 위해 읽어 둔다 */
export function readExisting(file = OUT) {
  try {
    const ids = JSON.parse(readFileSync(file, "utf8"));
    return Array.isArray(ids) ? ids : [];
  } catch {
    return [];
  }
}

async function main() {
  let ids = null;
  try {
    ids = await fetchIds();
  } catch (err) {
    console.warn(`[community-ids] 글 목록을 받지 못했습니다 — 지난 목록을 그대로 둡니다: ${err?.message ?? err}`);
    return;
  }
  if (ids === null) {
    console.warn("[community-ids] SUPABASE_URL·SUPABASE_SERVICE_KEY 가 없어 지난 목록을 그대로 둡니다.");
    return;
  }
  writeFileSync(OUT, `${JSON.stringify(ids, null, 0)}\n`);
  console.log(`[community-ids] 배포 때 구울 게시판 글 ${ids.length}건 — ${OUT}`);
}

// 직접 실행했을 때만 돈다 — 테스트가 import 할 때는 목록을 건드리지 않는다
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await main();
}
