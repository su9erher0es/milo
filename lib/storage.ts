import { apiFormatFromUrl } from "./maccms";
import type { Category, Guide, OriginalCategory, Settings, Site, Store } from "./types";

const STORAGE_KEY = "milo.store.v1";
/** 本机数据结构版本：只用于标记，读取时仍按字段默认值兼容旧数据 */
const STORE_VERSION = 2;

export function emptyStore(): Store {
  return { sites: [], guides: [], settings: { jarUrl: "" } };
}

/** 旧版合并项里的成员快照，只在读档迁移时使用 */
type LegacyMember = { id: string; name: string; alias: string; hidden: boolean };

/**
 * 父分类 id：只接受非负整数。缺失或无法识别时返回 undefined，
 * 表示站点没提供过 type_pid（旧存档里没有这个字段也算未知）。
 */
function normalizePid(raw: unknown): string | undefined {
  const value = typeof raw === "string" || typeof raw === "number" ? String(raw).trim() : "";
  return /^\d+$/.test(value) ? value : undefined;
}

function normalizeLegacyMember(raw: unknown): LegacyMember | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" || typeof item.id === "number" ? String(item.id) : "";
  if (!id) return null;
  return {
    id,
    name: typeof item.name === "string" && item.name ? item.name : id,
    alias: typeof item.alias === "string" ? item.alias : "",
    hidden: item.hidden === true,
  };
}

/**
 * 读取站点分类。历史版本支持过「合并分类」，合并项是本地虚拟 id（`m_1_2` 或数值 id），
 * 带 group / members 字段。合并功能移除后，这里把合并项拆回普通分类：
 * 成员按快照顺序放回合并项原来的位置，保留各自的名称、改名与隐藏状态，合并项本身丢弃。
 */
function normalizeCategories(raw: unknown): Category[] {
  if (!Array.isArray(raw)) return [];
  const result: Category[] = [];
  const seen = new Set<string>();

  const push = (category: Category) => {
    if (seen.has(category.id)) return;
    seen.add(category.id);
    result.push(category);
  };

  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === "string" || typeof item.id === "number" ? String(item.id) : "";
    const name = typeof item.name === "string" ? item.name : "";
    if (!id || !name) continue;

    const snapshot = Array.isArray(item.members)
      ? item.members
          .map(normalizeLegacyMember)
          .filter((member): member is LegacyMember => member !== null)
      : [];
    const group = Array.isArray(item.group)
      ? item.group
          .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
          .map((value) => String(value))
      : [];
    const members: LegacyMember[] =
      snapshot.length > 0
        ? snapshot
        : group.map((memberId) => ({ id: memberId, name: memberId, alias: "", hidden: false }));

    // 带成员信息的分类是旧的合并项：拆回普通分类，虚拟 id 本身不再保留
    if (members.length > 0) {
      const mergedHidden = item.hidden === true;
      for (const member of members) {
        push({
          id: member.id,
          name: member.name,
          alias: member.alias,
          hidden: mergedHidden || member.hidden,
          // 旧版合并项没有层级信息，保持未知
          pid: undefined,
        });
      }
      continue;
    }

    push({
      id,
      name,
      alias: typeof item.alias === "string" ? item.alias : "",
      hidden: item.hidden === true,
      pid: normalizePid(item.pid),
    });
  }

  return result;
}

function normalizeOriginal(raw: unknown): OriginalCategory | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" || typeof item.id === "number" ? String(item.id) : "";
  const name = typeof item.name === "string" ? item.name : "";
  if (!id || !name) return null;
  return { id, name, pid: normalizePid(item.pid) };
}

function normalizeSite(raw: unknown): Site | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.api !== "string") return null;
  return {
    id: item.id,
    name: typeof item.name === "string" ? item.name : item.api,
    homepage: typeof item.homepage === "string" ? item.homepage : "",
    api: item.api,
    apiFormat:
      item.apiFormat === "xml" || item.apiFormat === "json" ? item.apiFormat : apiFormatFromUrl(item.api),
    categories: normalizeCategories(item.categories),
    originalCategories: Array.isArray(item.originalCategories)
      ? item.originalCategories
          .map(normalizeOriginal)
          .filter((c): c is OriginalCategory => c !== null)
      : [],
    fetchedAt: typeof item.fetchedAt === "number" ? item.fetchedAt : 0,
    fetchSource: item.fetchSource === "api" || item.fetchSource === "homepage" ? item.fetchSource : "",
    fetchError: typeof item.fetchError === "string" ? item.fetchError : "",
    updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : 0,
  };
}

function normalizeGuide(raw: unknown): Guide | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || typeof item.name !== "string") return null;
  return {
    id: item.id,
    name: item.name,
    siteIds: Array.isArray(item.siteIds) ? item.siteIds.filter((id): id is string => typeof id === "string") : [],
    shortId: typeof item.shortId === "string" ? item.shortId : "",
    createdAt: typeof item.createdAt === "number" ? item.createdAt : 0,
    syncedAt: typeof item.syncedAt === "number" ? item.syncedAt : 0,
    jsonVersion: typeof item.jsonVersion === "number" ? item.jsonVersion : 0,
  };
}

function normalizeSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== "object") return { jarUrl: "" };
  const item = raw as Record<string, unknown>;
  return { jarUrl: typeof item.jarUrl === "string" ? item.jarUrl : "" };
}

export function normalizeStore(raw: unknown): Store {
  const parsed = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    sites: Array.isArray(parsed.sites)
      ? parsed.sites.map(normalizeSite).filter((s): s is Site => s !== null)
      : [],
    guides: Array.isArray(parsed.guides)
      ? parsed.guides.map(normalizeGuide).filter((g): g is Guide => g !== null)
      : [],
    settings: normalizeSettings(parsed.settings),
  };
}

export function loadStore(): Store {
  if (typeof window === "undefined") return emptyStore();
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return emptyStore();
  try {
    return normalizeStore(JSON.parse(raw));
  } catch {
    return emptyStore();
  }
}

export function saveStore(store: Store): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: STORE_VERSION, ...store }));
  } catch {
    // 配额不足等异常直接忽略，界面仍然可用
  }
}
