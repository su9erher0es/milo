import { classesFromXml, looksLikeXml } from "./maccms-xml";
import type { ApiFormat, Category, OriginalCategory } from "./types";

export type RawCategory = { id: string; name: string; pid?: string };

/**
 * 父分类 id：只认非负整数。缺失或无法识别时返回 undefined，
 * 用来区分「接口明确给了 0」和「站点根本没提供 type_pid」。
 */
function readPid(value: unknown): string | undefined {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  return /^\d+$/.test(text) ? text : undefined;
}

/** 由 API 地址推断返回格式：/at/xml 之类的地址按 XML 处理 */
export function apiFormatFromUrl(api: string): ApiFormat {
  return /\/at\/xml\b|\/xml\/?$|\.xml(\?|$)/i.test(api.trim()) ? "xml" : "json";
}

/**
 * 分类列表候选地址（通用写法）。站点需要特殊参数时，由 lib/adapters 下的适配器覆盖。
 */
export function categoryListUrls(api: string): string[] {
  const trimmed = api.trim();
  const separator = trimmed.includes("?") ? "&" : "?";
  return [`${trimmed}${separator}ac=list&pg=1`, `${trimmed}${separator}ac=list`];
}

export function apiOrigin(api: string): string {
  try {
    return new URL(api).origin;
  } catch {
    return "";
  }
}

/** 由 API 地址推断站点名称：取域名去掉 www./api. 前缀 */
export function siteNameFromApi(api: string): string {
  try {
    return new URL(api).hostname.replace(/^www\./i, "").replace(/^api\./i, "") || api.trim();
  } catch {
    return api.trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  }
}

/** 从 ac=list 的 JSON 响应里取分类 */
function classesFromJson(text: string): RawCategory[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (!parsed || typeof parsed !== "object") return [];
  const holder = parsed as Record<string, unknown>;
  const list = Array.isArray(holder.class)
    ? holder.class
    : Array.isArray(holder.classes)
      ? holder.classes
      : null;
  if (!list) return [];

  const result: RawCategory[] = [];
  const seen = new Set<string>();
  for (const raw of list) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const id = item.type_id === undefined || item.type_id === null ? "" : String(item.type_id);
    const name = typeof item.type_name === "string" ? item.type_name.trim() : "";
    if (!id || !name || seen.has(id)) continue;
    seen.add(id);
    result.push({ id, name, pid: readPid(item.type_pid) });
  }
  return result;
}

/** 按响应内容自动识别 JSON / XML 后取分类 */
export function classesFromText(text: string): RawCategory[] {
  return looksLikeXml(text) ? classesFromXml(text) : classesFromJson(text);
}

/** 以响应内容为准推断接口格式；内容既不像 XML 也不像 JSON 时沿用原格式 */
export function apiFormatFromText(text: string, fallback: ApiFormat = "json"): ApiFormat {
  if (looksLikeXml(text)) return "xml";
  const head = text.trimStart().slice(0, 1);
  return head === "{" || head === "[" ? "json" : fallback;
}

const LINK_PATTERNS = [
  /\/vodtype\/(\d+)\.html/i,
  /\/vodshow\/(\d+)/i,
  /\/index\.php\/vod\/type\/(\d+)/i,
  /\/type\/(\d+)\.html/i,
  /[#/]type\/(\d+)/i,
  /[#/]show\/(\d+)/i,
  /[?&]tid=(\d+)/i,
];

const IGNORED_NAMES = new Set([
  "首页",
  "更多",
  "全部",
  "专题",
  "明星",
  "排行榜",
  "最新",
  "留言",
  "搜索",
  "登录",
  "注册",
  "下载",
  "APP",
  "App",
  "app",
]);

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

type AnchorLike = { href: string; text: string };

/** 对提取出的锚点统一套用链接规则、忽略名单与去重，DOMParser 与正则降级共用 */
function collectCategories(anchors: AnchorLike[]): RawCategory[] {
  const result: RawCategory[] = [];
  const seen = new Set<string>();
  for (const anchor of anchors) {
    let id = "";
    for (const pattern of LINK_PATTERNS) {
      const match = anchor.href.match(pattern);
      if (match) {
        id = match[1];
        break;
      }
    }
    if (!id || seen.has(id)) continue;
    const name = anchor.text.replace(/\s+/g, " ").trim();
    if (!name || IGNORED_NAMES.has(name)) continue;
    seen.add(id);
    // 首页菜单只有链接和名字，没有层级信息，pid 留空表示未知
    result.push({ id, name });
  }
  return result.slice(0, 200);
}

/** 无 DOMParser 时（Node 服务端）的降级：用正则抽取 <a>，不引入第三方 HTML 解析库 */
function anchorsByRegex(html: string): AnchorLike[] {
  const anchors: AnchorLike[] = [];
  const tag = /<a\b[^>]*?\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = tag.exec(html)) !== null) {
    const href = match[1] ?? match[2] ?? match[3] ?? "";
    const text = decodeHtmlEntities(match[4].replace(/<[^>]*>/g, "")).replace(/\s+/g, " ").trim();
    if (href && text) anchors.push({ href, text });
  }
  return anchors;
}

/** 接口不可用时，退回解析首页导航菜单 */
export function categoriesFromHomepage(html: string): RawCategory[] {
  // 浏览器环境用 DOMParser；Node 服务端没有该全局对象，走正则降级而不是直接返回空
  if (typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(html, "text/html");
    const anchors: AnchorLike[] = [];
    doc.querySelectorAll("a[href]").forEach((anchor) => {
      const href = anchor.getAttribute("href") || "";
      const text = (anchor.textContent || "").replace(/\s+/g, " ").trim();
      if (href && text) anchors.push({ href, text });
    });
    return collectCategories(anchors);
  }
  return collectCategories(anchorsByRegex(html));
}

/** 恢复默认：有接口原始快照就整体还原，否则只清掉改名 / 隐藏 */
export function resetCategories(
  categories: Category[],
  original: OriginalCategory[] = [],
): Category[] {
  if (original.length > 0) {
    return original.map((item) => ({
      id: item.id,
      name: item.name,
      alias: "",
      hidden: false,
      pid: item.pid,
    }));
  }
  return categories.map((category) => ({ ...category, alias: "", hidden: false }));
}

/** 恢复默认排序：按接口原始分类顺序重排，改名 / 隐藏状态一个都不动 */
export function restoreDefaultOrder(
  categories: Category[],
  original: OriginalCategory[] = [],
): Category[] {
  if (original.length === 0) return categories;
  const rank = new Map(original.map((item, index) => [item.id, index]));
  return categories
    .map((category, index) => ({
      category,
      index,
      key: rank.get(category.id) ?? Number.MAX_SAFE_INTEGER,
    }))
    .sort((a, b) => a.key - b.key || a.index - b.index)
    .map((entry) => entry.category);
}

/** 把新抓到的分类与用户已有设置合并：保留顺序、改名与隐藏 */
export function mergeCategories(existing: Category[], fetched: RawCategory[]): Category[] {
  const pending = new Map(fetched.map((item) => [item.id, item]));
  const result: Category[] = [];

  for (const category of existing) {
    const fresh = pending.get(category.id);
    if (!fresh) continue;
    pending.delete(category.id);
    // 本次抓取结果为准：站点这次没给 pid 就回到未知，不沿用上一次的层级
    result.push({ ...category, name: fresh.name, pid: fresh.pid });
  }

  for (const fresh of fetched) {
    if (!pending.has(fresh.id)) continue;
    pending.delete(fresh.id);
    result.push({ id: fresh.id, name: fresh.name, alias: "", hidden: false, pid: fresh.pid });
  }

  return result;
}

/**
 * 分类层级的展示文案，只依据抓取时接口给的 type_pid，不额外发请求：
 * - 没提供 type_pid → 无法识别
 * - type_pid 为 0 → 父分类
 * - type_pid 非 0 且在本次列表里能找到 → 子 · 父分类名
 * - type_pid 非 0 但找不到对应分类 → 无法识别
 */
export function categoryPidLabel(
  category: Category,
  categories: Category[],
): { text: string; title: string } {
  const pid = category.pid?.trim();
  if (!pid) {
    return { text: "无法识别", title: "站点没有提供 type_pid，无法判断分类层级" };
  }
  if (pid === "0") {
    return { text: "父分类", title: "接口 type_pid = 0，父分类" };
  }
  const parent = categories.find((item) => item.id === pid);
  if (!parent) {
    return {
      text: "无法识别",
      title: `接口 type_pid = ${pid}，但本次分类列表里没有这个父分类`,
    };
  }
  const parentName = parent.alias.trim() || parent.name;
  return {
    text: `子 · ${parentName}`,
    title: `子分类，父分类：${parentName}（type_pid = ${pid}）`,
  };
}
