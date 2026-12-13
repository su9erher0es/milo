import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { loadAuthSettings, verifyAccessPassword } from "./auth-settings";

/** 会话 Cookie 名 */
export const SESSION_COOKIE = "milo_session";
/** 会话有效期：7 天 */
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

export type AuthSource = "env" | "settings" | "none";
export type AuthState = { enabled: boolean; source: AuthSource };

/** 环境变量口令：优先级高于界面设置，方便已有部署沿用 */
function envPassword(): string {
  return process.env.MILO_ACCESS_PASSWORD ?? "";
}

/** 当前鉴权状态：环境变量 > 界面设置（data/auth.json）> 未启用 */
export async function authState(): Promise<AuthState> {
  if (envPassword().length > 0) return { enabled: true, source: "env" };
  const settings = await loadAuthSettings();
  return settings.enabled ? { enabled: true, source: "settings" } : { enabled: false, source: "none" };
}

export async function authEnabled(): Promise<boolean> {
  return (await authState()).enabled;
}

/** 会话签名密钥：环境变量用口令派生；界面设置用 auth.json 里的随机密钥，改口令即换钥 */
async function signingKey(): Promise<string> {
  const password = envPassword();
  if (password.length > 0) return `env:${password}`;
  const settings = await loadAuthSettings();
  return `settings:${settings.secret}`;
}

async function sign(payload: string): Promise<string> {
  return createHmac("sha256", `milo-session-v1:${await signingKey()}`).update(payload).digest("base64url");
}

export type SessionInfo = { sid: string; expiresAt: number };

/** 生成会话令牌：v1.<过期时间>.<会话 id>.<签名>，会话 id 用于服务端注销 */
export async function createSessionToken(
  sid: string,
  now = Date.now(),
): Promise<{ token: string; expiresAt: number }> {
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  const payload = `v1.${expiresAt}.${sid}`;
  return { token: `${payload}.${await sign(payload)}`, expiresAt };
}

/** 校验会话令牌的格式、过期时间与签名；通过后返回会话 id */
export async function readSessionToken(token: string, now = Date.now()): Promise<SessionInfo | null> {
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  const expiresAt = Number(parts[1]);
  const sid = parts[2];
  if (!Number.isFinite(expiresAt) || expiresAt <= now) return null;
  if (!/^[a-f0-9]{16,64}$/.test(sid)) return null;
  const expected = Buffer.from(await sign(`v1.${parts[1]}.${sid}`));
  const actual = Buffer.from(parts[3]);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return { sid, expiresAt };
}

/** 口令比较：环境变量走定长哈希比较，界面设置走带盐慢哈希；未启用时直接拒绝 */
export async function passwordMatches(input: string): Promise<boolean> {
  const password = envPassword();
  // 未配置口令时不存在「正确口令」这个概念，直接拒绝；
  // 否则空字符串会与空配置产生相同哈希，让空输入被判定为匹配
  if (password.length > 0) {
    const digest = (value: string) => createHash("sha256").update(value).digest();
    return timingSafeEqual(digest(input), digest(password));
  }
  return verifyAccessPassword(input);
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
