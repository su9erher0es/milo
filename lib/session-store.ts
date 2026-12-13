import { promises as fs } from "node:fs";
import path from "node:path";
import { atomicWriteFile, createMutex } from "./atomic-file";
import { dataDir } from "./config";

/**
 * 服务端会话登记表：登录写入、退出删除。
 * 签名 Cookie 本身无法撤销，这里用数据目录里的小文件记录有效会话 id，
 * 保证「退出后旧 Cookie 立即失效」。
 */
type SessionsFile = { version: number; items: Record<string, number> };

const FILE = () => path.join(dataDir(), "auth-sessions.json");

// 同一进程内把读-改-写串行化，避免并发登录/退出互相覆盖
const withLock = createMutex();

async function readRaw(): Promise<Record<string, number>> {
  try {
    const raw = await fs.readFile(FILE(), "utf8");
    const parsed = JSON.parse(raw) as Partial<SessionsFile>;
    if (parsed && typeof parsed.items === "object" && parsed.items !== null) {
      return parsed.items;
    }
  } catch {
    // 文件不存在或损坏时按无会话处理
  }
  return {};
}

async function read(): Promise<Record<string, number>> {
  return withLock(readRaw);
}

async function write(items: Record<string, number>): Promise<void> {
  await fs.mkdir(dataDir(), { recursive: true });
  // 唯一临时名 + 原子 rename，避免并发写或进程中途崩溃留下截断/损坏的 JSON
  await atomicWriteFile(FILE(), JSON.stringify({ version: 1, items }, null, 2));
}

/** 登记一条新会话，顺带清理已过期的记录 */
export async function openSession(sid: string, expiresAt: number): Promise<void> {
  await withLock(async () => {
    const now = Date.now();
    const items = await readRaw();
    for (const [key, value] of Object.entries(items)) {
      if (typeof value !== "number" || value <= now) delete items[key];
    }
    items[sid] = expiresAt;
    await write(items);
  });
}

/** 退出登录：删除会话记录，旧 Cookie 立即失效 */
export async function closeSession(sid: string): Promise<void> {
  await withLock(async () => {
    const items = await readRaw();
    if (items[sid] === undefined) return;
    delete items[sid];
    await write(items);
  });
}

/** 作废全部会话：改口令或关闭访问保护时调用，已签发的 Cookie 立即失效 */
export async function clearSessions(): Promise<void> {
  await withLock(() => write({}));
}

/** 会话是否仍然有效（未被退出） */
export async function sessionAlive(sid: string, now = Date.now()): Promise<boolean> {
  const items = await read();
  const expiresAt = items[sid];
  return typeof expiresAt === "number" && expiresAt > now;
}
