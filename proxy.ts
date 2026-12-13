import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, authEnabled, readSessionToken } from "@/lib/auth";
import { sessionAlive } from "@/lib/session-store";

/** 登录页与鉴权接口始终公开 */
const PUBLIC_PAGES = new Set(["/login"]);
const PUBLIC_APIS = new Set(["/api/auth/login", "/api/auth/logout", "/api/auth/status"]);

/** 播放器需要免登录下载的静态资源 */
const PUBLIC_FILES = new Set([
  "/spider.jar",
  "/favicon.ico",
  "/icon.svg",
  "/icon-192.png",
  "/icon-512.png",
  "/apple-touch-icon.png",
]);

/** 订阅 JSON 只读公开：影视仓 / 盒子无法登录 */
function isSubscriptionRead(request: NextRequest): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  // 校验规则与后端 sub-store / sub/[id] 路由的 /^[a-z0-9]{4,32}$/ 完全一致（含长度上限），
  // 仅允许小写字母与数字，排除点号、下划线、连字符与大写，避免覆盖范围宽于真实 id
  return /^\/api\/sub\/[a-z0-9]{4,32}\.json$/.test(request.nextUrl.pathname);
}

/**
 * 采集转发：播放器直接请求，无法登录。
 * 这里不直接放行，而是交给路由校验「会话有效，或 d 参数来自已保存的订阅」：
 * 订阅内容本身已经是公开的凭证，既不降低安全边界，也不会把任意 URL 代理能力公开。
 */
function isPlayerCollection(request: NextRequest): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  return request.nextUrl.pathname === "/api/maccms";
}

export async function proxy(request: NextRequest) {
  // 未启用口令时保持原来的无鉴权行为（环境变量与界面设置都没开）
  if (!(await authEnabled())) return NextResponse.next();

  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/_next/")) return NextResponse.next();
  if (PUBLIC_PAGES.has(pathname) || PUBLIC_APIS.has(pathname) || PUBLIC_FILES.has(pathname)) {
    return NextResponse.next();
  }
  if (isSubscriptionRead(request)) return NextResponse.next();
  if (isPlayerCollection(request)) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE)?.value ?? "";
  const info = token ? await readSessionToken(token) : null;
  if (info && (await sessionAlive(info.sid))) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json(
      { error: "未登录或会话已过期" },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  const login = new URL("/login", request.url);
  const next = `${pathname}${request.nextUrl.search}`;
  if (next && next !== "/") login.searchParams.set("next", next);
  return NextResponse.redirect(login);
}

export const config = {
  // 静态资源不走鉴权；其余路径（含页面与 API）统一在这里判断
  matcher: ["/((?!_next/static|_next/image).*)"],
};
