import { randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import {
  authEnabled,
  createSessionToken,
  isSecureRequest,
  passwordMatches,
  sessionCookie,
} from "@/lib/auth";
import { openSession } from "@/lib/session-store";
import { getClientIp } from "@/lib/client-ip";

/** 连续失败窗口与阈值：10 分钟内错 5 次，锁定 1 分钟 */
const FAIL_WINDOW_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;
const BLOCK_MS = 60 * 1000;

type Attempt = { count: number; firstAt: number; blockedUntil: number; delayMs: number };
const attempts = new Map<string, Attempt>();

const NO_STORE = { "cache-control": "no-store" };

/**
 * 取用于防暴力破解的客户端标识。
 * 不直接信任 X-Forwarded-For 首段（可被任意伪造来拆分限流桶），
 * 统一交给 getClientIp：仅在配置了可信反代网段时才解析转发头，否则保守聚合为 unknown。
 */
function clientIp(request: NextRequest): string {
  return getClientIp(request.headers);
}

function recordFailure(ip: string): Attempt {
  const now = Date.now();
  const current = attempts.get(ip);
  const entry =
    current && now - current.firstAt < FAIL_WINDOW_MS
      ? current
      : { count: 0, firstAt: now, blockedUntil: 0, delayMs: 0 };
  entry.count += 1;
  // 延迟在计数递增的同一同步临界区内计算，保证与失败次数严格对应，
  // 避免延迟计算留在调用方时被未来插入的异步逻辑打乱时序
  entry.delayMs = 300 + Math.min(entry.count, 4) * 250;
  if (entry.count >= MAX_FAILURES) entry.blockedUntil = now + BLOCK_MS;
  attempts.set(ip, entry);

  // 简单清理，避免长期运行后 Map 无限增长。
  // 触发时最多只扫描 100 个条目就退出，把单次清理耗时钉在上限内，
  // 未扫完的过期项留到下一次触发再清，避免高并发下一次遍历整个大 Map。
  if (attempts.size > 500) {
    let limit = 100;
    for (const [key, value] of attempts) {
      if (value.blockedUntil < now && now - value.firstAt > FAIL_WINDOW_MS) attempts.delete(key);
      if (--limit <= 0) break;
    }
  }
  return entry;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** 登录：校验访问口令，成功后写入 HttpOnly 会话 Cookie */
export async function POST(request: NextRequest) {
  if (!(await authEnabled())) {
    return Response.json({ error: "当前未启用访问口令" }, { status: 400, headers: NO_STORE });
  }

  const ip = clientIp(request);
  const now = Date.now();
  const entry = attempts.get(ip);
  if (entry && entry.blockedUntil > now) {
    return Response.json({ error: "尝试过于频繁，请稍后再试" }, { status: 429, headers: NO_STORE });
  }

  let body: { password?: unknown };
  try {
    body = (await request.json()) as { password?: unknown };
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400, headers: NO_STORE });
  }

  const password = typeof body.password === "string" ? body.password : "";
  if (!(await passwordMatches(password))) {
    const next = recordFailure(ip);
    // 失败越多延迟越长，降低暴力尝试速度；延迟值在 recordFailure 内与计数同步算好
    await sleep(next.delayMs);
    if (next.blockedUntil > Date.now()) {
      return Response.json({ error: "尝试过于频繁，请稍后再试" }, { status: 429, headers: NO_STORE });
    }
    return Response.json({ error: "口令不正确" }, { status: 401, headers: NO_STORE });
  }

  attempts.delete(ip);
  const sid = randomBytes(16).toString("hex");
  const { token, expiresAt } = await createSessionToken(sid);
  try {
    await openSession(sid, expiresAt);
  } catch {
    return Response.json(
      { error: "登录失败：会话无法保存，请检查数据目录是否可写" },
      { status: 500, headers: NO_STORE },
    );
  }
  return Response.json(
    { ok: true },
    {
      headers: {
        ...NO_STORE,
        "set-cookie": sessionCookie(token, isSecureRequest(request)),
      },
    },
  );
}
