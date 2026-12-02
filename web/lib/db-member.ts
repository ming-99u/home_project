/**
 * 회원·프로필 — **개인정보가 지나가는 코드만** 여기 둔다.
 *
 * lib/db.ts 에서 떼어낸 이유: 공개 데이터 라우트 5개(/api/post·sitemap·programs·by-ids·stats)가
 * Edge 런타임으로 돌고, Edge 에는 node:crypto 가 없다. 암복호화(lib/pii.ts)를 lib/db.ts 에 두면
 * 그 라우트들이 빌드되지 않는다.
 *
 * 덕분에 경계가 하나 생긴다 — **공개 데이터 코드는 개인정보 코드를 임포트하지 않는다.**
 * 새 회원 관련 함수는 db.ts 가 아니라 여기에 추가할 것.
 */
import { randomUUID } from "node:crypto";
import { db } from "./supabase";
import {
  aad, blindIndex, decryptField,
  encryptField, normalizeEmail,
} from "./pii";

export interface MemberRow {
  id: string;
  name: string | null;
  email: string;
  phone: string | null;
  password_hash: string | null;
  active: boolean | null;
  /** 암호문 칸 — 전환기엔 NULL 일 수 있다. 읽을 때는 decryptMember 가 평문 우선으로 합친다 */
  email_enc?: string | null;
  email_lookup?: string | null;
  name_enc?: string | null;
  phone_enc?: string | null;
  social_provider: string | null;
  social_id: string | null;
  email_notify: boolean | null;
  sms_notify: boolean | null;
  last_login_at: string | null;
  /** 운영자 플래그(024_security_rls_and_admin.sql). 024 이전 DB 에는 없으므로 undefined 일 수 있다 */
  is_admin?: boolean | null;
}


// ── home_members ────────────────────────────────────────────────

/**
 * 암호문을 풀어 평문 MemberRow 로 되돌린다 — **평문 우선**.
 *
 * 전환기(docs/pii-encryption.md 1단계)에는 한 테이블에 평문 행과 암호문 행이 섞여 있다.
 * 아직 안 옮긴 행은 평문 칸에 값이 있으므로 그걸 쓰고, 옮긴 행만 복호화한다.
 * 호출부는 지금까지처럼 평문 MemberRow 를 받으므로 코드를 고칠 필요가 없다.
 */
function decryptMember(row: MemberRow | null): MemberRow | null {
  if (!row) return null;
  const at = (col: string) => aad("home_members", col, row.id);
  return {
    ...row,
    email: row.email ?? decryptField(row.email_enc, at("email")) ?? "",
    name: row.name ?? decryptField(row.name_enc, at("name")),
    phone: row.phone ?? decryptField(row.phone_enc, at("phone")),
  };
}

/**
 * 이메일로 회원 찾기 — 로그인·중복가입 차단·비밀번호 찾기가 전부 이걸 쓴다.
 *
 * 전환기라 두 번 찾는다: 아직 안 옮긴 행은 평문 칸에, 옮긴 행은 조회칸(HMAC)에 있다.
 * 3단계에서 평문 칸을 비우면 앞쪽은 자연히 아무것도 못 찾고 조회칸만 남는다.
 */
export async function findMemberByEmail(email: string): Promise<MemberRow | null> {
  const plain = await db().from("home_members").select("*").eq("email", email).limit(1).maybeSingle();
  if (plain.error) throw new Error(`home_members 조회 실패: ${plain.error.message}`);
  if (plain.data) return decryptMember(plain.data as MemberRow);

  // 대소문자·공백이 달라도 같은 계정으로 찾히게 — 조회칸은 정규화한 값으로 만든다
  const enc = await db().from("home_members").select("*").eq("email_lookup", blindIndex(email)).limit(1).maybeSingle();
  if (enc.error) throw new Error(`home_members 조회 실패: ${enc.error.message}`);
  return decryptMember((enc.data as MemberRow | null) ?? null);
}

export async function findMemberBySocial(
  provider: string,
  socialId: string
): Promise<MemberRow | null> {
  const { data, error } = await db()
    .from("home_members")
    .select("*")
    .eq("social_provider", provider)
    .eq("social_id", socialId)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`home_members 소셜 조회 실패: ${error.message}`);
  return decryptMember((data as MemberRow | null) ?? null);
}

export async function createMember(input: {
  /** 카카오는 이메일 동의를 안 받으면 주지 않으므로 null 을 허용한다 */
  email: string | null;
  name: string;
  phone?: string | null;
  passwordHash?: string | null;
  socialProvider?: string;
  socialId?: string | null;
  /** 이용약관·개인정보 수집 동의 시각 (가입 화면에서 체크한 때, 소셜은 버튼을 누른 때) */
  agreedAt?: string | null;
  /** 알림(이메일·SMS) 수신 — 선택 동의. 없으면 알림을 켜지 않는다 */
  marketingAgreedAt?: string | null;
  /** 개인정보 국외 이전 동의 시각 (「개인정보 보호법」 제28조의8) — 가입 화면에서 따로 받는다 */
  overseasAgreedAt?: string | null;
  /** 만 14세 이상 확인 시각 — 가입 화면에서 따로 받는다 */
  ageConfirmedAt?: string | null;
}): Promise<MemberRow> {
  const notify = !!input.marketingAgreedAt;
  // id 를 앱에서 만든다 — 암호문의 AAD 에 member_id 가 들어가야 해서 DB 가 만들어 주기를 기다릴 수 없다.
  // 컬럼 기본값(gen_random_uuid)과 같은 모양이라 넣어 줘도 그대로 쓴다.
  const id = randomUUID();
  const at = (col: string) => aad("home_members", col, id);
  const email = input.email ? normalizeEmail(input.email) : null;

  const row = {
    id,
    // 전환기 — 평문과 암호문 양쪽에 쓴다. 3단계에서 평문 칸을 비운다
    email,
    name: input.name,
    phone: input.phone ?? null,
    email_enc: encryptField(email, at("email")),
    email_lookup: email ? blindIndex(email) : null,
    name_enc: encryptField(input.name, at("name")),
    phone_enc: encryptField(input.phone ?? null, at("phone")),
    password_hash: input.passwordHash ?? null,
    social_provider: input.socialProvider ?? "email",
    social_id: input.socialId ?? null,
    email_notify: notify,
    sms_notify: notify && !!input.phone,
    active: true,
    agreed_at: input.agreedAt ?? null,
    marketing_agreed_at: input.marketingAgreedAt ?? null,
    // 024 이전 DB 에는 없는 칸 — 아래에서 없다고 하면 빼고 다시 넣는다
    overseas_agreed_at: input.overseasAgreedAt ?? null,
    age_confirmed_at: input.ageConfirmedAt ?? null,
  };

  let { data, error } = await db().from("home_members").insert(row).select().single();
  if (error && isMissingColumn(error)) {
    // 024 마이그레이션 전 DB — 동의 시각 두 칸만 빼고 다시 넣는다 (가입 자체를 막지는 않는다)
    const fallback: Record<string, unknown> = { ...row };
    delete fallback.overseas_agreed_at;
    delete fallback.age_confirmed_at;
    ({ data, error } = await db().from("home_members").insert(fallback).select().single());
  }
  if (error) throw new Error(`회원 생성 실패: ${error.message}`);
  return decryptMember(data as MemberRow)!;
}

/**
 * "그 칸이 없다" 로 읽히는 PostgREST 오류인지 — 마이그레이션 전 DB 에서도 가입이 죽지 않게.
 * 42703 = undefined_column, PGRST204 = PostgREST 스키마 캐시에 없는 칸.
 */
function isMissingColumn(error: { code?: string; message?: string }): boolean {
  const code = error.code ?? "";
  const msg = error.message ?? "";
  return code === "42703" || code === "PGRST204" || /column .* does not exist/i.test(msg);
}

export async function findMemberById(memberId: string): Promise<MemberRow | null> {
  const { data, error } = await db()
    .from("home_members")
    .select("*")
    .eq("id", memberId)
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`home_members id 조회 실패: ${error.message}`);
  return decryptMember((data as MemberRow | null) ?? null);
}

/** 비밀번호 재설정 — 새 bcrypt 해시로 바꾼다. 해시가 바뀌면 지난 재설정 링크는 모두 무효가 된다 */
export async function setMemberPassword(memberId: string, passwordHash: string): Promise<void> {
  const { error } = await db()
    .from("home_members")
    .update({ password_hash: passwordHash })
    .eq("id", memberId);
  if (error) throw new Error(`비밀번호 변경 실패: ${error.message}`);
}

export async function touchMemberLogin(memberId: string): Promise<void> {
  await db()
    .from("home_members")
    .update({ last_login_at: new Date().toISOString().split("T")[0] })
    .eq("id", memberId);
}

export async function deleteMember(memberId: string): Promise<void> {
  const { error: alertErr } = await db().from("home_alert_settings").delete().eq("member_id", memberId);
  if (alertErr) throw new Error(`home_alert_settings 삭제 실패: ${alertErr.message}`);
  const { error } = await db().from("home_members").delete().eq("id", memberId);
  if (error) throw new Error(`home_members 삭제 실패: ${error.message}`);
}

/**
 * 시·군·구 허브 — 그 시군구 전용 사업(local)과 시도 전체 사업(sidoWide)을 마감 순으로.
 * 마감이 지난 사업은 뺀다.
 */
