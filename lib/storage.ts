import { apiFormatFromUrl } from "./maccms";
import type { Category, CategoryMember, Guide, OriginalCategory, Settings, Site, Store } from "./types";

const STORAGE_KEY = "milo.store.v1";
/** 本机数据结构版本：只用于标记，读取时仍按字段默认值兼容旧数据 */
const STORE_VERSION = 2;

export function emptyStore(): Store {
  return { sites: [], guides: [], settings: { jarUrl: "" } };
}

function normalizeMember(raw: unknown): CategoryMember | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" || typeof item.id === "number" ? String(item.id) : "";
  const name = typeof item.name === "string" ? item.name : "";
  if (!id) return null;
  return {
    id,
    name: name || id,
    alias: typeof item.alias === "string" ? item.alias : "",
    hidden: item.hidden === true,
  };
}

function normalizeCategory(raw: unknown): Category | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" || typeof item.id === "number" ? String(item.id) : "";
  const name = typeof item.name === "string" ? item.name : "";
  if (!id || !name) return null;
  const group = Array.isArray(item.group)
    ? item.group
        .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
        .map((value) => String(value))
    : [];
  const members = Array.isArray(item.members)
    ? item.members.map(normalizeMember).filter((member): member is CategoryMember => member !== null)
    : [];
  return {
    id,
    name,
    alias: typeof item.alias === "string" ? item.alias : "",
    hidden: item.hidden === true,
    ...(group.length > 0 ? { group } : {}),
    ...(members.length > 0 ? { members } : {}),
  };
}

function normalizeOriginal(raw: unknown): OriginalCategory | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const id = typeof item.id === "string" || typeof item.id === "number" ? String(item.id) : "";
  const name = typeof item.name === "string" ? item.name : "";
  if (!id || !name) return null;
  return { id, name };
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
    categories: Array.isArray(item.categories)
      ? item.categories.map(normalizeCategory).filter((c): c is Category => c !== null)
      : [],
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
