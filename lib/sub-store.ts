import { promises as fs } from "node:fs";
import { randomBytes } from "node:crypto";
import { atomicWriteFile, createMutex } from "./atomic-file";
import { dataDir, subscriptionsFile } from "./config";

export type StoredSubscription = {
  name: string;
  json: string;
  updatedAt: number;
};

/** 列表用的订阅摘要：不含完整 payload，只带界面需要的站点数量 */
export type StoredSubscriptionSummary = {
  id: string;
  name: string;
  updatedAt: number;
  /** 订阅 payload 里的站点数量；payload 无法解析时按 0 */
  siteCount: number;
};

type StoreFile = {
  version: number;
  items: Record<string, StoredSubscription>;
};

// 同一进程内把读-改-写串行化，避免并发保存订阅时丢失更新
const withLock = createMutex();

async function readStoreRaw(): Promise<StoreFile> {
  try {
    const raw = await fs.readFile(subscriptionsFile(), "utf8");
    const parsed = JSON.parse(raw) as Partial<StoreFile>;
    if (parsed && typeof parsed.items === "object" && parsed.items !== null) {
      return { version: 1, items: parsed.items };
    }
  } catch {
    // 文件不存在或损坏时返回空数据
  }
  return { version: 1, items: {} };
}

async function readStore(): Promise<StoreFile> {
  return withLock(readStoreRaw);
}

async function writeStore(store: StoreFile): Promise<void> {
  await fs.mkdir(dataDir(), { recursive: true });
  // 唯一临时名 + 原子 rename，避免并发写或进程中途崩溃留下截断/损坏的 JSON
  await atomicWriteFile(subscriptionsFile(), JSON.stringify(store, null, 2));
}

function newShortId(existing: Record<string, StoredSubscription>): string {
  let id = randomBytes(4).toString("hex");
  while (existing[id]) id = randomBytes(4).toString("hex");
  return id;
}

export async function putSubscription(input: {
  id?: string;
  name: string;
  json: string;
}): Promise<string> {
  return withLock(async () => {
    const store = await readStoreRaw();
    const wanted = input.id && /^[a-z0-9]{4,32}$/.test(input.id) ? input.id : "";
    const id = wanted || newShortId(store.items);
    store.items[id] = { name: input.name, json: input.json, updatedAt: Date.now() };
    await writeStore(store);
    return id;
  });
}

export async function getSubscription(id: string): Promise<StoredSubscription | null> {
  const store = await readStore();
  return store.items[id] ?? null;
}

/** 订阅 payload 里的站点数量，解析失败按 0，避免列表接口整体报错 */
function siteCountOf(json: string): number {
  try {
    const parsed = JSON.parse(json) as { sites?: unknown } | null;
    return parsed && Array.isArray(parsed.sites) ? parsed.sites.length : 0;
  } catch {
    return 0;
  }
}

export async function listSubscriptions(): Promise<StoredSubscriptionSummary[]> {
  const store = await readStore();
  return Object.entries(store.items).map(([id, item]) => ({
    id,
    name: item.name,
    updatedAt: item.updatedAt,
    siteCount: siteCountOf(item.json),
  }));
}

/** d 参数规范形式：base64 与 base64url、带不带末尾 = 都视作同一个值 */
function canonicalPayload(value: string): string {
  return value
    .trim()
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/=+$/, "");
}

/** 收集单份订阅内容里所有站点接口的 d 参数，坏数据跳过，不影响其余记录 */
function collectPayloads(json: string, into: Set<string>): void {
  try {
    const parsed = JSON.parse(json) as { sites?: unknown } | null;
    const sites = parsed && Array.isArray(parsed.sites) ? parsed.sites : [];
    for (const raw of sites) {
      if (!raw || typeof raw !== "object") continue;
      const api = (raw as { api?: unknown }).api;
      if (typeof api !== "string") continue;
      const match = /[?&]d=([A-Za-z0-9_+/=-]+)/.exec(api);
      if (!match) continue;
      const value = canonicalPayload(match[1]);
      if (value) into.add(value);
    }
  } catch {
    // 内容不是合法 JSON 时跳过
  }
}

let payloadCache: { stamp: string; payloads: Set<string> } | null = null;

/**
 * 已保存订阅里出现过的全部 d 参数。
 * 播放器每次分类请求都会走这里，文件没变（mtime + size 相同）时直接复用上次结果。
 */
export async function publishedPayloads(): Promise<Set<string>> {
  let stamp = "";
  try {
    const stat = await fs.stat(subscriptionsFile());
    stamp = `${stat.mtimeMs}:${stat.size}`;
  } catch {
    payloadCache = null;
    return new Set();
  }
  if (payloadCache && payloadCache.stamp === stamp) return payloadCache.payloads;

  const store = await readStore();
  const payloads = new Set<string>();
  for (const item of Object.values(store.items)) collectPayloads(item.json, payloads);
  payloadCache = { stamp, payloads };
  return payloads;
}

/** 该 d 参数是否来自已保存的订阅（启用口令后播放器凭订阅内容本身访问采集转发） */
export async function isPublishedPayload(raw: string): Promise<boolean> {
  const key = canonicalPayload(raw);
  if (!key) return false;
  return (await publishedPayloads()).has(key);
}

/**
 * 修改订阅名称：同时改写定义里的 name 与 payload 里的 name，
 * 短 id、链接和 sites 等其余内容原样保留。返回更新后的摘要。
 */
export async function renameSubscription(
  id: string,
  name: string,
): Promise<StoredSubscriptionSummary | null> {
  return withLock(async () => {
    const store = await readStoreRaw();
    const item = store.items[id];
    if (!item) return null;

    let json = item.json;
    try {
      const parsed = JSON.parse(item.json) as Record<string, unknown> | null;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        parsed.name = name;
        json = JSON.stringify(parsed);
      }
    } catch {
      // payload 不是合法 JSON 时只改定义名，避免把内容写坏
    }

    const updatedAt = Date.now();
    store.items[id] = { ...item, name, json, updatedAt };
    await writeStore(store);
    return { id, name, updatedAt, siteCount: siteCountOf(json) };
  });
}

export async function deleteSubscription(id: string): Promise<void> {
  await withLock(async () => {
    const store = await readStoreRaw();
    if (!store.items[id]) return;
    delete store.items[id];
    await writeStore(store);
  });
}
