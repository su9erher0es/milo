import type { NextRequest } from "next/server";
import { SESSION_COOKIE, authState, clearedSessionCookie, isSecureRequest, readSessionToken } from "@/lib/auth";
import { disableAccessPassword, setAccessPassword } from "@/lib/auth-settings";
import { clearSessions, sessionAlive } from "@/lib/session-store";

const NO_STORE = { "cache-control": "no-store" };

type Body = { enabled?: unknown; password?: unknown };

/** 请求是否携带仍然有效的会话（签名 + 服务端登记都通过才算） */
async function hasValidSession(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(SESSION_COOKIE)?.value ?? "";
  if (!token) return false;
  const info = await readSessionToken(token);
  return info ? sessionAlive(info.sid) : false;
}

/** 界面用：当前口令状态与来源（环境变量 / 界面设置 / 未启用） */
export async function GET() {
  const state = await authState();
  return Response.json({ enabled: state.enabled, source: state.source }, { headers: NO_STORE });
}

/**
 * 保存界面设置：enabled=true 时设置（或修改）口令，enabled=false 时关闭并清除已存口令。
 * 环境变量 MILO_ACCESS_PASSWORD 存在时拒绝写入，避免界面覆盖部署配置。
 */
export async function POST(request: NextRequest) {
  const state = await authState();

  // 已启用口令时，改口令 / 关闭口令必须持有有效会话；未登录一律拒绝。
  // proxy 已经拦过一次，这里再校验一遍，避免代理白名单或 matcher 以后被改宽后直接裸奔。
  // 未启用口令时放行，否则任何人都无法完成首次开启。
  if (state.enabled && !(await hasValidSession(request))) {
    return Response.json({ error: "修改访问口令需要先登录" }, { status: 401, headers: NO_STORE });
  }

  if (state.source === "env") {
    return Response.json(
      { error: "当前由环境变量 MILO_ACCESS_PASSWORD 控制，界面设置不生效" },
      { status: 409, headers: NO_STORE },
    );
  }

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400, headers: NO_STORE });
  }

  if (body.enabled === false) {
    try {
      await disableAccessPassword();
      await clearSessions();
    } catch (error) {
      return Response.json(
        { error: `保存失败：${error instanceof Error ? error.message : String(error)}` },
        { status: 500, headers: NO_STORE },
      );
    }
    return Response.json(
      { ok: true, enabled: false, source: "none" },
      { headers: { ...NO_STORE, "set-cookie": clearedSessionCookie(isSecureRequest(request)) } },
    );
  }

  if (body.enabled !== true) {
    return Response.json({ error: "缺少启用状态" }, { status: 400, headers: NO_STORE });
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (password.length < 4) {
    return Response.json({ error: "新口令至少 4 个字符" }, { status: 400, headers: NO_STORE });
  }
  if (password.length > 128) {
    return Response.json({ error: "新口令不能超过 128 个字符" }, { status: 400, headers: NO_STORE });
  }

  try {
    await setAccessPassword(password);
    // 口令变更后旧会话全部作废，包括发起这次修改的当前会话
    await clearSessions();
  } catch (error) {
    return Response.json(
      { error: `保存失败：${error instanceof Error ? error.message : String(error)}` },
      { status: 500, headers: NO_STORE },
    );
  }

  return Response.json(
    { ok: true, enabled: true, source: "settings" },
    { headers: { ...NO_STORE, "set-cookie": clearedSessionCookie(isSecureRequest(request)) } },
  );
}
