/**
 * 2차 가공 규칙 관리 API (운영자만)
 *   GET            → { current, history }
 *   GET ?id=N      → { version }  특정 버전 본문
 *   PUT { body, note }  → 새 버전 저장 (내용이 같으면 저장하지 않음)
 * MCP 의 update_refine_rules 와 같은 테이블·같은 버전 규칙(sha256 앞 8자리)을 쓴다.
 */
import { createHash } from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { currentAdmin } from "@/lib/admin";
import { getCurrentRules, getRulesVersion, listRulesHistory, saveRules } from "@/lib/db";

export const dynamic = "force-dynamic";

const forbidden = () => NextResponse.json({ error: "운영자만 쓸 수 있어요" }, { status: 403 });
const version = (text: string) => createHash("sha256").update(text, "utf8").digest("hex").slice(0, 8);

export async function GET(req: NextRequest) {
  if (!(await currentAdmin())) return forbidden();
  try {
    const id = req.nextUrl.searchParams.get("id");
    if (id) {
      const row = await getRulesVersion(Number(id));
      return row ? NextResponse.json({ version: row }) : NextResponse.json({ error: "없는 버전" }, { status: 404 });
    }
    const [current, history] = await Promise.all([getCurrentRules(), listRulesHistory(20)]);
    return NextResponse.json({ current, history });
  } catch (err) {
    console.error("[api/admin/rules GET]", err);
    return NextResponse.json({ error: "규칙을 불러오지 못했어요" }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const admin = await currentAdmin();
  if (!admin) return forbidden();
  const body = await req.json().catch(() => null);
  const text = typeof body?.body === "string" ? body.body : "";
  const note = typeof body?.note === "string" ? body.note.slice(0, 200) : "";
  if (text.trim().length < 200) return NextResponse.json({ error: "규칙 본문이 너무 짧아요 (200자 이상)" }, { status: 400 });
  if (text.length > 200_000) return NextResponse.json({ error: "규칙 본문이 너무 길어요" }, { status: 400 });
  try {
    const cur = await getCurrentRules();
    if (cur && cur.body === text) return NextResponse.json({ changed: false, version: cur.version });
    const row = await saveRules(text, version(text), note, `web:${admin}`);
    return NextResponse.json({ changed: true, version: row.version, id: row.id, previous: cur?.version ?? null });
  } catch (err) {
    console.error("[api/admin/rules PUT]", err);
    return NextResponse.json({ error: "저장하지 못했어요" }, { status: 500 });
  }
}
