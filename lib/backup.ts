import { ORIGIN_TOKEN, SUBSCRIPTION_VERSION, subscriptionJson } from "./sub";
import { saveStoredSubscription } from "./sub-api";
import { apiUrl } from "./api-url";
import { normalizeStore } from "./storage";
import type { Guide, Store } from "./types";

/** 备份文件格式版本：结构变化时递增 */
export const BACKUP_VERSION = 1;
const BACKUP_APP = "milo";
const BACKUP_KIND = "milo-config";

export type BackupFile = {
  app: typeof BACKUP_APP;
  kind: typeof BACKUP_KIND;
  version: number;
  exportedAt: string;
  store: Store;
};

export type BackupSummary = {
  sites: number;
  categories: number;
  merged: number;
  guides: number;
  jarUrl: string;
  exportedAt: string;
};

export type ParsedBackup =
  | { ok: true; store: Store; summary: BackupSummary; exportedAt: string }
  | { ok: false; error: string };

/** 打包当前全部配置（站点、分类设置、订阅定义、jar 设置） */
export function buildBackup(store: Store): BackupFile {
  return {
    app: BACKUP_APP,
    kind: BACKUP_KIND,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    store,
  };
}

export function backupFileName(prefix = "milo-配置备份"): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours(),
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  return `${prefix}-${stamp}.json`;
}

export function summarize(store: Store, exportedAt: string): BackupSummary {
  const categories = store.sites.reduce((sum, site) => sum + site.categories.length, 0);
  const merged = store.sites.reduce(
    (sum, site) => sum + site.categories.filter((category) => (category.group?.length ?? 0) > 0).length,
    0,
  );
  return {
    sites: store.sites.length,
    categories,
    merged,
    guides: store.guides.length,
    jarUrl: store.settings.jarUrl,
    exportedAt,
  };
}

/** 校验并解析备份文件；结构不对时返回中文原因 */
export function parseBackup(text: string): ParsedBackup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "文件不是有效的 JSON" };
  }
  if (!raw || typeof raw !== "object") return { ok: false, error: "文件内容为空" };

  const data = raw as Record<string, unknown>;
  if (data.app !== BACKUP_APP || data.kind !== BACKUP_KIND) {
    return { ok: false, error: "这不是觅络 Milo 导出的配置文件" };
  }

  const version = Number(data.version);
  if (!Number.isFinite(version) || version < 1) {
    return { ok: false, error: "配置缺少格式版本号" };
  }
  if (version > BACKUP_VERSION) {
    return { ok: false, error: `文件版本 ${version} 高于当前支持的 ${BACKUP_VERSION}，请升级 Milo` };
  }

  const storeRaw = data.store;
  if (!storeRaw || typeof storeRaw !== "object") {
    return { ok: false, error: "配置文件里没有站点与订阅内容" };
  }
  const candidate = storeRaw as Record<string, unknown>;
  if (!Array.isArray(candidate.sites) || !Array.isArray(candidate.guides)) {
    return { ok: false, error: "配置结构不完整：缺少站点或订阅列表" };
  }

  const store = normalizeStore(candidate);
  if (store.sites.length !== candidate.sites.length) {
    return { ok: false, error: "站点数据有损坏（缺少 id 或 API 地址），已停止导入" };
  }

  const exportedAt = typeof data.exportedAt === "string" ? data.exportedAt : "";
  return { ok: true, store, summary: summarize(store, exportedAt), exportedAt };
}

/**
 * 把备份里的订阅定义写回服务端 data/subscriptions.json。
 * 沿用原有订阅链接，链接保持不变；同时清理服务端多余的旧定义。
 */
export async function restoreSubscriptions(
  store: Store,
): Promise<{ guides: Guide[]; failed: string[] }> {
  const guides: Guide[] = [];
  const failed: string[] = [];

  for (const guide of store.guides) {
    const json = subscriptionJson(guide, store.sites, ORIGIN_TOKEN, store.settings.jarUrl);
    try {
      const saved = await saveStoredSubscription({
        id: guide.shortId || undefined,
        name: guide.name,
        json,
      });
      guides.push({
        ...guide,
        shortId: saved.id,
        syncedAt: Date.now(),
        jsonVersion: SUBSCRIPTION_VERSION,
      });
    } catch (error) {
      failed.push(`订阅「${guide.name}」：${error instanceof Error ? error.message : String(error)}`);
      guides.push(guide);
    }
  }

  // 服务端只保留备份里的订阅链接，做到整体覆盖。
  // 用同源绝对地址，避免依赖相对路径在不同基础路径下的隐式解析。
  try {
    const response = await fetch(apiUrl("/api/sub"));
    if (response.ok) {
      const data = (await response.json()) as { items?: { id: string }[] };
      const keep = new Set(guides.map((guide) => guide.shortId).filter(Boolean));
      const extras = (data.items ?? []).filter((item) => !keep.has(item.id));
      await Promise.all(
        extras.map((item) => fetch(apiUrl(`/api/sub/${item.id}`), { method: "DELETE" }).catch(() => null)),
      );
    }
  } catch {
    // 清理失败不影响恢复结果
  }

  return { guides, failed };
}
