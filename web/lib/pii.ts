/**
 * 회원 개인정보 암·복호화 — 설계는 docs/pii-encryption.md
 *
 * AES-256-GCM. 새 라이브러리를 넣지 않고 node:crypto 만 쓴다.
 * **서버에서만 임포트해야 한다** (열쇠를 읽는다). 클라이언트 컴포넌트에서 쓰면 번들에 딸려 간다.
 *
 * 저장 형식:  v1.<base64url(iv)>.<base64url(authTag)>.<base64url(암호문)>
 *
 * `v1.` 접두사를 두는 이유는 두 가지다.
 *  1) 전환기에 평문과 암호문이 한 칸에 섞여 있어도 구분할 수 있다 (3단계 마이그레이션).
 *  2) 나중에 알고리즘이나 열쇠를 바꿀 때 v2 를 더하면 된다.
 */
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const PREFIX = "v1";
const IV_BYTES = 12; // GCM 권장
const KEY_BYTES = 32; // AES-256

function readKey(name: "PII_ENC_KEY" | "PII_INDEX_KEY"): Buffer {
  const raw = process.env[name];
  if (!raw) {
    // 조용히 평문으로 저장하면 안 된다 — 터뜨려서 배포 전에 알게 한다
    throw new Error(`${name} 환경변수가 없습니다 — 개인정보를 암호화할 수 없습니다`);
  }
  const key = Buffer.from(raw, "base64");
  if (key.length !== KEY_BYTES) {
    throw new Error(`${name} 가 ${KEY_BYTES}바이트가 아닙니다 (지금 ${key.length}). openssl rand -base64 32 로 만드세요`);
  }
  return key;
}

/**
 * 추가인증데이터(AAD) — 암호문이 **제자리에서만** 풀리게 묶는다.
 * A 회원의 암호문을 B 회원 행에 복사하거나, name 칸 값을 phone 칸에 옮기면 복호화가 깨진다.
 */
export function aad(table: string, column: string, rowId: string): string {
  return `${table}.${column}.${rowId}`;
}

/** 이미 암호화된 값인지 — 전환기에 평문과 섞여 있어도 구분한다 */
export function isEncrypted(value: unknown): boolean {
  return typeof value === "string" && value.startsWith(`${PREFIX}.`);
}

/** 암호화. null·undefined 는 그대로 null 로 둔다 (빈 값은 숨길 게 없다) */
export function encryptField(plain: string | null | undefined, aadStr: string): string | null {
  if (plain === null || plain === undefined || plain === "") return null;
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", readKey("PII_ENC_KEY"), iv);
  cipher.setAAD(Buffer.from(aadStr, "utf8"));
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [PREFIX, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), enc.toString("base64url")].join(".");
}

/**
 * 복호화. 전환기에는 평문이 그대로 들어 있을 수 있으므로 **접두사가 없으면 그대로 돌려준다**.
 * 변조되었거나 AAD 가 맞지 않으면 **던진다** — 조용히 쓰레기를 돌려주면 안 된다.
 */
export function decryptField(stored: string | null | undefined, aadStr: string): string | null {
  if (stored === null || stored === undefined || stored === "") return null;
  if (!isEncrypted(stored)) return stored; // 아직 안 옮긴 평문

  const parts = stored.split(".");
  if (parts.length !== 4) throw new Error("개인정보 복호화 실패: 형식이 올바르지 않습니다");
  const [, ivB64, tagB64, dataB64] = parts;

  const decipher = createDecipheriv("aes-256-gcm", readKey("PII_ENC_KEY"), Buffer.from(ivB64, "base64url"));
  decipher.setAAD(Buffer.from(aadStr, "utf8"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  try {
    return Buffer.concat([decipher.update(Buffer.from(dataB64, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // 원인(변조·다른 열쇠·AAD 불일치)은 구분해 주지 않는다. 값도 로그에 남기지 않는다
    throw new Error("개인정보 복호화 실패: 값이 변조되었거나 열쇠가 다릅니다");
  }
}

/** 숫자 칸(소득·가구원수)용 얇은 껍데기 */
export function encryptNumber(n: number | null | undefined, aadStr: string): string | null {
  return n === null || n === undefined ? null : encryptField(String(n), aadStr);
}

export function decryptNumber(stored: string | null | undefined, aadStr: string): number | null {
  const s = decryptField(stored, aadStr);
  if (s === null || s === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** 배열 칸(conditions)용 — JSON 으로 말아서 한 칸에 넣는다 */
export function encryptJson(value: unknown, aadStr: string): string | null {
  if (value === null || value === undefined) return null;
  return encryptField(JSON.stringify(value), aadStr);
}

export function decryptJson<T>(stored: string | null | undefined, aadStr: string, fallback: T): T {
  const s = decryptField(stored, aadStr);
  if (s === null || s === "") return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}

// ── 이메일 조회칸 ──────────────────────────────────────────

/**
 * 이메일 정규화 — **조회칸과 저장이 반드시 같은 규칙을 써야 한다.**
 * 어긋나면 "가입은 됐는데 로그인이 안 되는" 사고가 난다.
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * 조회칸(blind index) — 암호문은 매번 달라서 못 찾으므로, 찾기용 결정적 값을 따로 만든다.
 * HMAC 이라 열쇠 없이는 원문을 되돌리거나 사전공격을 할 수 없다.
 * 대신 "이 두 행은 같은 이메일" 이라는 사실은 드러난다 — 그게 목적이다 (중복 가입 차단).
 */
export function blindIndex(email: string): string {
  return createHmac("sha256", readKey("PII_INDEX_KEY")).update(normalizeEmail(email), "utf8").digest("base64url");
}

/** 조회칸 비교 — 길이가 같을 때만 상수 시간 비교 */
export function blindIndexEquals(a: string, b: string): boolean {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}
