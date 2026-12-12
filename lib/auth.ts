import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** 会话 Cookie 名 */
export const SESSION_COOKIE = "milo_session";
/** 会话有效期：7 天 */
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

/**
 * 访问口令：只在服务端读取 MILO_ACCESS_PASSWORD。
 * 未配置（空字符串）时保持原来的无鉴权行为。
 */
export function accessPassword(): string {
  return process.env.MILO_ACCESS_PASSWORD ?? "";
}

export function authEnabled(): boolean {
  return accessPassword().length > 0;
}

/** 会话签名密钥由口令派生：改口令后旧会话自动失效，无需额外存储 */
function sign(payload: string): string {
  return createHmac("sha256", `milo-session-v1:${accessPassword()}`).update(payload).digest("base64url");
}

export type SessionInfo = { sid: string; expiresAt: number };

/** 生成会话令牌：v1.<过期时间>.<会话 id>.<签名>，会话 id 用于服务端注销 */
export function createSessionToken(sid: string, now = Date.now()): { token: string; expiresAt: number } {
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  const payload = `v1.${expiresAt}.${sid}`;
  return { token: `${payload}.${sign(payload)}`, expiresAt };
}

/** 校验会话令牌的格式、过期时间与签名；通过后返回会话 id */
export function readSessionToken(token: string, now = Date.now()): SessionInfo | null {
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  const expiresAt = Number(parts[1]);
  const sid = parts[2];
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  if (!/^[a-f0-9]{16,64}$/.test(sid)) return null;
  const expected = Buffer.from(sign(`v1.${parts[1]}.${sid}`));
  const actual = Buffer.from(parts[3]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return { sid, expiresAt };
}

/** 口令比较：先哈希成定长再比较，避免长度与逐字符时间差泄露信息 */
export function passwordMatches(input: string): boolean {
  // 未配置口令时不存在「正确口令」这个概念，直接拒绝；
  // 否则空字符串会与空配置产生相同哈希，让空输入被判定为匹配
  if (!authEnabled()) return false;
  const digest = (value: string) => createHash("sha256").update(value).digest();
  return timingSafeEqual(digest(input), digest(accessPassword()));
}

/** HTTPS 反代下用 x-forwarded-proto 判断，直连时看请求协议 */
export function isSecureRequest(request: { url: string; headers: Headers }): boolean {
  const forwarded = (request.headers.get("x-forwarded-proto") ?? "").split(",")[0].trim().toLowerCase();
  if (forwarded) return forwarded === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function sessionCookie(token: string, secure: boolean): string {
  return [
    `${SESSION_COOKIE}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_SECONDS}`,
    secure ? "Secure" : "",
  ]
    .filter(Boolean)
    .join("; ");
}

export function clearedSessionCookie(secure: boolean): string {
  return [
    `${SESSION_COOKIE}=`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    "Max-Age=0",
    secure ? "Secure" : "",
  ]
    .filter(Boolean)
    .join("; ");
}
