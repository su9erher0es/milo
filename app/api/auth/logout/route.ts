import type { NextRequest } from "next/server";
import { SESSION_COOKIE, clearedSessionCookie, isSecureRequest, readSessionToken } from "@/lib/auth";
import { closeSession } from "@/lib/session-store";

/** 退出登录：注销服务端会话并清掉 Cookie（未登录时调用同样返回成功） */
export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value ?? "";
  const info = token ? await readSessionToken(token) : null;
  if (info) {
    try {
      await closeSession(info.sid);
    } catch {
      // 注销文件写入失败时仍清 Cookie，避免界面卡在登录态
    }
  }

  return Response.json(
    { ok: true },
    {
      headers: {
        "cache-control": "no-store",
        "set-cookie": clearedSessionCookie(isSecureRequest(request)),
      },
    },
  );
}
