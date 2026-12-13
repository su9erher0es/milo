import type { NextRequest } from "next/server";
import { SESSION_COOKIE, authEnabled, readSessionToken } from "@/lib/auth";
import { sessionAlive } from "@/lib/session-store";
import { assertPublicTarget } from "@/lib/ssrf";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const RETRYABLE = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "EPIPE",
  "EAI_AGAIN",
  "UND_ERR_SOCKET",
  "UND_ERR_CONNECT_TIMEOUT",
  "ETIMEDOUT",
]);

/** 单次上游请求超时：慢站点放宽到 12 秒，超时后仍会重试一次 */
const UPSTREAM_TIMEOUT_MS = 12000;
const MAX_ATTEMPTS = 2;

function errorCode(error: unknown): string {
  const e = error as { code?: string; cause?: { code?: string } } | undefined;
  return e?.cause?.code || e?.code || "";
}

function isRetryable(error: unknown): boolean {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return true;
  return RETRYABLE.has(errorCode(error));
}

/** 把 Node 的网络异常翻译成能看懂的中文 */
function describeNetworkError(error: unknown): { code: string; message: string } {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return { code: "TIMEOUT", message: "请求超时：目标站点在规定时间内没有响应" };
  }
  const code = errorCode(error);
  switch (code) {
    case "ECONNRESET":
    case "ECONNABORTED":
    case "EPIPE":
      return {
        code,
        message: "连接被重置：目标站点或其网络中途断开了连接（可能是站点限制、网络屏蔽或防火墙拦截）",
      };
    case "ENOTFOUND":
      return { code, message: "域名解析失败：找不到该域名，请检查 API 地址是否写错" };
    case "EAI_AGAIN":
      return { code, message: "域名解析暂时失败（DNS 无响应），请稍后重试" };
    case "ECONNREFUSED":
      return { code, message: "连接被拒绝：目标服务器没有开放该端口" };
    case "ETIMEDOUT":
    case "UND_ERR_CONNECT_TIMEOUT":
      return { code, message: "连接超时：目标服务器没有响应" };
    case "UND_ERR_SOCKET":
      return { code, message: "连接被中断：目标服务器关闭了连接" };
    case "EHOSTUNREACH":
    case "ENETUNREACH":
      return { code, message: "网络不可达：本机无法路由到目标站点" };
    case "CERT_HAS_EXPIRED":
    case "DEPTH_ZERO_SELF_SIGNED_CERT":
    case "SELF_SIGNED_CERT_IN_CHAIN":
    case "UNABLE_TO_VERIFY_LEAF_SIGNATURE":
    case "ERR_TLS_CERT_ALTNAME_INVALID":
      return { code, message: "HTTPS 证书校验失败：该站点的证书无效或已过期" };
    default: {
      const cause = (error as { cause?: { message?: string } } | undefined)?.cause?.message;
      const raw = cause || (error instanceof Error ? error.message : String(error));
      if (!raw || raw === "fetch failed") return { code: code || "UNKNOWN", message: "网络请求失败：无法连接到目标站点" };
      return { code: code || "UNKNOWN", message: `网络请求失败：${raw}` };
    }
  }
}

/** 上游 HTTP 状态码的中文说明 */
function describeStatus(status: number): string {
  if (status === 401 || status === 403) {
    return `站点拒绝访问（HTTP ${status}），可能需要特定的 UA/Referer 或访问权限`;
  }
  if (status === 404) return "接口地址不存在（HTTP 404），请检查 API 路径";
  if (status === 429) return "请求过于频繁（HTTP 429），请稍后重试";
  if (status >= 500) return `目标站点服务器出错（HTTP ${status}）`;
  return `接口返回 HTTP ${status}`;
}

/** 最多跟随的重定向跳数，超过即放弃，避免重定向环 */
const MAX_REDIRECTS = 5;
/** 需要跟随并重新校验的重定向状态码 */
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/** 重定向跳到了被拦截的地址：需要单独区分，翻译成 403 而不是网络错误 */
class BlockedTargetError extends Error {
  readonly reason: string;
  constructor(reason: string) {
    super(reason);
    this.name = "BlockedTargetError";
    this.reason = reason;
  }
}

/**
 * 跟随重定向，但每一跳都重新做 SSRF 校验。
 * 关键点：fetch 的 redirect: "follow" 由底层直接跟随，中间件只校验过首个 URL，
 * 一个公网地址 302 到 192.168.x.x / 169.254.169.254 就能绕过 assertPublicTarget；
 * 因此这里用 redirect: "manual" 自己跳（Node 的 undici 会返回真实状态码与 location
 * 头，不是浏览器的 opaque 响应），在每次真正发起请求前再校验一次目标。
 */
async function requestUpstream(url: string): Promise<Response> {
  const signal = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
  let current = new URL(url);

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const response = await fetch(current.toString(), {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json, text/plain, */*",
        "Accept-Language": "zh-CN,zh;q=0.9",
        Referer: `${current.origin}/`,
      },
      cache: "no-store",
      redirect: "manual",
      signal,
    });

    const location = response.headers.get("location");
    if (!REDIRECT_STATUS.has(response.status) || !location) return response;

    // 释放这一跳的响应体，避免占用连接
    await response.body?.cancel().catch(() => undefined);

    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      throw new Error("重定向地址无效");
    }

    const check = await assertPublicTarget(next.toString());
    if (!check.allowed) {
      throw new BlockedTargetError(check.reason || "重定向目标被拦截");
    }
    current = next;
  }

  throw new Error("重定向次数过多");
}

/**
 * 路由内会话校验（纵深防御）：代理能发起任意出站请求，属于高风险 SSRF 面，
 * 不能只依赖根 proxy.ts 中间件的 matcher——matcher 被改动或重构时覆盖可能静默丢失。
 * 未启用口令时保持原有内网无鉴权行为；启用后必须携带有效会话 Cookie。
 */
async function requireSession(request: NextRequest): Promise<Response | null> {
  if (!(await authEnabled())) return null;
  const token = request.cookies.get(SESSION_COOKIE)?.value ?? "";
  const info = token ? await readSessionToken(token) : null;
  if (info && (await sessionAlive(info.sid))) return null;
  return Response.json(
    { ok: false, status: 401, text: "", error: "未登录或会话已过期" },
    { status: 401, headers: { "cache-control": "no-store" } },
  );
}

/**
 * 本机转发通道：只接受 http/https 目标，服务端抓取后以文本形式返回，
 * 让浏览器端的分类抓取不受 CORS 限制。网络错误会翻译成中文原因。
 */
export async function GET(request: NextRequest) {
  // 先鉴权，再处理任何目标地址，避免未授权访问者利用本接口发起出站请求
  const denied = await requireSession(request);
  if (denied) return denied;

  const target = request.nextUrl.searchParams.get("url") ?? "";

  let parsed: URL;
  try {
    parsed = new URL(target);
  } catch {
    return Response.json({ ok: false, status: 0, text: "", error: "地址无效" }, { status: 400 });
  }

  if (!/^https?:$/.test(parsed.protocol)) {
    return Response.json({ ok: false, status: 0, text: "", error: "只支持 http/https" }, { status: 400 });
  }

  // SSRF 防护：开启 MILO_BLOCK_PRIVATE_TARGETS 后拦截内网 / 回环 / 元数据地址
  const targetCheck = await assertPublicTarget(parsed.toString());
  if (!targetCheck.allowed) {
    return Response.json({ ok: false, status: 0, text: "", error: targetCheck.reason || "目标地址被拦截" }, { status: 403 });
  }

  try {
    let upstream: Response | null = null;
    let failure: unknown = null;

    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
      try {
        upstream = await requestUpstream(parsed.toString());
        break;
      } catch (error) {
        failure = error;
        if (attempt < MAX_ATTEMPTS - 1 && isRetryable(error)) {
          await new Promise((resolve) => setTimeout(resolve, 300 + attempt * 400));
          continue;
        }
        break;
      }
    }

    if (!upstream) {
      if (failure instanceof BlockedTargetError) {
        return Response.json(
          { ok: false, status: 0, text: "", error: failure.reason, errorCode: "SSRF_BLOCKED" },
          { status: 403, headers: { "cache-control": "no-store" } },
        );
      }
      const described = describeNetworkError(failure);
      return Response.json({
        ok: false,
        status: 0,
        text: "",
        error: described.message,
        errorCode: described.code,
      });
    }

    const text = await upstream.text();
    return Response.json({
      ok: upstream.ok,
      status: upstream.status,
      contentType: upstream.headers.get("content-type") ?? "",
      finalUrl: upstream.url,
      text,
      error: upstream.ok ? "" : describeStatus(upstream.status),
      errorCode: upstream.ok ? "" : `HTTP_${upstream.status}`,
    });
  } catch (error) {
    if (error instanceof BlockedTargetError) {
      return Response.json(
        { ok: false, status: 0, text: "", error: error.reason, errorCode: "SSRF_BLOCKED" },
        { status: 403, headers: { "cache-control": "no-store" } },
      );
    }
    const described = describeNetworkError(error);
    return Response.json({
      ok: false,
      status: 0,
      text: "",
      error: described.message,
      errorCode: described.code,
    });
  }
}
