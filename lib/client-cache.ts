/**
 * 浏览器端本地数据清理。
 *
 * 只清理当前站点（origin）在浏览器里的存储，不发任何请求，因此
 * 数据目录里的 subscriptions.json、访问口令与已导出的备份文件都不受影响，
 * 登录用的 Session Cookie 也刻意保留。
 */

/** 当前版本使用的 localStorage 键 */
const KNOWN_KEYS = ["milo.store.v1"];

/** 历史版本可能遗留的键（早期站点 / 订阅草稿 / jar 设置等） */
const LEGACY_KEYS = [
  "milo.store",
  "milo.store.v0",
  "milo.store.v2",
  "milo.sites",
  "milo.guides",
  "milo.settings",
  "milo.draft",
];

/** 项目键统一前缀：milo. / milo: / milo- / milo_ */
const KEY_PREFIXES = ["milo.", "milo:", "milo-", "milo_"];

/** 站点数据、缓存名、IndexedDB 库名都带 milo 标记 */
const MILO_NAME = /milo/i;

function isMiloKey(key: string): boolean {
  if (KNOWN_KEYS.includes(key) || LEGACY_KEYS.includes(key)) return true;
  const lower = key.toLowerCase();
  return KEY_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

/** 按「已知键 + 前缀」清空一个 Storage */
function clearStorage(area: Storage | undefined): void {
  if (!area) return;
  const keys: string[] = [];
  try {
    for (let index = 0; index < area.length; index += 1) {
      const key = area.key(index);
      if (key && isMiloKey(key)) keys.push(key);
    }
  } catch {
    return;
  }
  for (const key of keys) {
    try {
      area.removeItem(key);
    } catch {
      // 单个键删除失败不影响其余键
    }
  }
}

/** 清空 Cache Storage（同源缓存，本项目不依赖缓存离线可用） */
async function clearCacheStorage(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const names = await caches.keys();
    await Promise.allSettled(names.map((name) => caches.delete(name)));
  } catch {
    // 浏览器禁用缓存接口时忽略
  }
}

/** 注销已注册的 Service Worker（当前版本不注册，历史残留一并清理） */
async function unregisterServiceWorkers(): Promise<void> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    await Promise.allSettled(registrations.map((registration) => registration.unregister()));
  } catch {
    // 非安全上下文（局域网 http）没有 Service Worker 时忽略
  }
}

/** 删除属于本项目的 IndexedDB 库（当前版本不用，兼容历史版本） */
async function clearIndexedDatabases(): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  const factory = indexedDB as IDBFactory & { databases?: () => Promise<IDBDatabaseInfo[]> };
  if (typeof factory.databases !== "function") return;
  try {
    const databases = await factory.databases();
    const targets = databases
      .map((database) => database.name ?? "")
      .filter((name) => name && MILO_NAME.test(name));
    await Promise.allSettled(
      targets.map(
        (name) =>
          new Promise<void>((resolve) => {
            const request = indexedDB.deleteDatabase(name);
            request.onsuccess = () => resolve();
            request.onerror = () => resolve();
            // 其他标签页还开着时先放行，避免页面卡在刷新前
            request.onblocked = () => resolve();
          }),
      ),
    );
  } catch {
    // 浏览器不支持枚举 IndexedDB 时忽略
  }
}

/** 清除本项目在当前浏览器里的全部本地数据；调用方负责清完刷新页面 */
export async function clearClientCache(): Promise<void> {
  try {
    clearStorage(window.localStorage);
  } catch {
    // 隐私模式下访问 localStorage 可能抛错
  }
  try {
    clearStorage(window.sessionStorage);
  } catch {
    // 同上
  }
  await clearCacheStorage();
  await unregisterServiceWorkers();
  await clearIndexedDatabases();
}
