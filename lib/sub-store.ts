import { promises as fs } from "node:fs";
import { randomBytes } from "node:crypto";
import { atomicWriteFile, createMutex } from "./atomic-file";
import { dataDir, subscriptionsFile } from "./config";

export type StoredSubscription = {
  name: string;
  json: string;
  updatedAt: number;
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

export async function listSubscriptions(): Promise<
  { id: string; name: string; updatedAt: number }[]
> {
  const store = await readStore();
  return Object.entries(store.items).map(([id, item]) => ({
    id,
    name: item.name,
    updatedAt: item.updatedAt,
  }));
}

export async function deleteSubscription(id: string): Promise<void> {
  await withLock(async () => {
    const store = await readStoreRaw();
    if (!store.items[id]) return;
    delete store.items[id];
    await writeStore(store);
  });
}
