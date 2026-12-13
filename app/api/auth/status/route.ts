import type { NextRequest } from "next/server";
import { SESSION_COOKIE, authEnabled, readSessionToken } from "@/lib/auth";
import { sessionAlive } from "@/lib/session-store";

/** 给界面判断是否显示「退出」：口令是否启用、当前会话是否有效 */
export async function GET(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value ?? "";
  const info = token ? await readSessionToken(token) : null;
  const authed = info ? await sessionAlive(info.sid) : false;
  return Response.json(
    { enabled: await authEnabled(), authed },
    { headers: { "cache-control": "no-store" } },
  );
}
