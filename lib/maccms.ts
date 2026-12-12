import { classesFromXml, looksLikeXml, parseMaccmsXml } from "./maccms-xml";
import type { ApiFormat, Category, OriginalCategory } from "./types";

export type RawCategory = { id: string; name: string };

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
export function classesFromJson(text: string): RawCategory[] {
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
    result.push({ id, name });
  }
  return result;
}

/** 按响应内容自动识别 JSON / XML 后取分类 */
export function classesFromText(text: string): RawCategory[] {
  return looksLikeXml(text) ? classesFromXml(text) : classesFromJson(text);
}

/** 从 ac=list 响应里取视频数组（JSON / XML 都支持），用于分类健康检测 */
export function videosFromText(text: string): Record<string, unknown>[] {
  if (looksLikeXml(text)) return parseMaccmsXml(text)?.list ?? [];
  try {
    const parsed = JSON.parse(text) as { list?: unknown };
    return Array.isArray(parsed?.list) ? (parsed.list as Record<string, unknown>[]) : [];
  } catch {
    return [];
  }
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

/** 合并项判定：带 group 的分类是本地虚拟分类 */
export function isMergeCategory(category: Category): boolean {
  return Array.isArray(category.group) && category.group.length > 0;
}

/** 合并项的虚拟 id：m_成员1_成员2（成员升序，保证同一组 id 稳定） */
export function mergeCategoryId(memberIds: string[]): string {
  const sorted = [...memberIds].sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a.localeCompare(b);
  });
  return `m_${sorted.join("_")}`;
}

/**
 * 把选中的分类合并成一个菜单项。
 * 合并项按合并先后排在最上方：新合并项插到已有合并项之后、普通分类之前；
 * 普通分类保持原有相对顺序。手动排序后的位置不会被重新排序覆盖。
 */
export function mergeCategoriesInto(
  categories: Category[],
  ids: string[],
  name: string,
): Category[] {
  const selected = new Set(ids);
  const members = categories
    .filter((category) => selected.has(category.id) && !isMergeCategory(category))
    .map((category) => ({
      id: category.id,
      name: category.name,
      alias: category.alias,
      hidden: category.hidden,
    }));
  if (members.length < 2) return categories;

  const rest = categories.filter((category) => !selected.has(category.id));
  const entry: Category = {
    id: mergeCategoryId(members.map((member) => member.id)),
    name: name.trim() || members.map((member) => member.name).join("+"),
    alias: "",
    hidden: false,
    group: members.map((member) => member.id),
    members,
  };

  // 插到最后一个合并项之后；没有合并项时置顶
  let insertAt = 0;
  rest.forEach((category, index) => {
    if (isMergeCategory(category)) insertAt = index + 1;
  });
  const next = [...rest];
  next.splice(insertAt, 0, entry);
  return next;
}

/** 解除合并：成员按快照顺序放回合并项原来的位置 */
export function unmergeCategory(categories: Category[], id: string): Category[] {
  const index = categories.findIndex((category) => category.id === id);
  const entry = categories[index];
  if (!entry || !isMergeCategory(entry)) return categories;

  const restored: Category[] = (
    entry.members ??
    (entry.group ?? []).map((memberId) => ({ id: memberId, name: memberId, alias: "", hidden: false }))
  ).map((member) => ({
    id: member.id,
    name: member.name,
    alias: member.alias,
    hidden: member.hidden,
  }));

  const next = [...categories];
  next.splice(index, 1, ...restored);
  return next;
}

/** 恢复默认：有接口原始快照就整体还原，否则只清掉改名 / 隐藏 / 合并 */
export function resetCategories(
  categories: Category[],
  original: OriginalCategory[] = [],
): Category[] {
  if (original.length > 0) {
    return original.map((item) => ({ id: item.id, name: item.name, alias: "", hidden: false }));
  }
  return categories.flatMap((category) =>
    isMergeCategory(category)
      ? unmergeCategory([category], category.id)
      : [{ ...category, alias: "", hidden: false }],
  );
}

/** 恢复默认排序：按接口原始分类顺序重排，改改名 / 隐藏 / 合并状态一个都不动 */
export function restoreDefaultOrder(
  categories: Category[],
  original: OriginalCategory[] = [],
): Category[] {
  if (original.length === 0) return categories;
  const rank = new Map(original.map((item, index) => [item.id, index]));
  // 合并项取成员里最靠前的原始位置，保持它和成员相近的相对位置
  const positionOf = (category: Category) => {
    const ids = category.group && category.group.length > 0 ? category.group : [category.id];
    const ranks = ids
      .map((id) => rank.get(id))
      .filter((value): value is number => value !== undefined);
    return ranks.length > 0 ? Math.min(...ranks) : Number.MAX_SAFE_INTEGER;
  };

  return categories
    .map((category, index) => ({ category, index, key: positionOf(category) }))
    .sort((a, b) => a.key - b.key || a.index - b.index)
    .map((entry) => entry.category);
}

/** 把新抓到的分类与用户已有设置合并：保留顺序、改名、隐藏与合并分组 */
export function mergeCategories(existing: Category[], fetched: RawCategory[]): Category[] {
  const freshById = new Map(fetched.map((item) => [item.id, item]));
  const memberIds = new Set(existing.flatMap((category) => category.group ?? []));
  const pending = new Map(fetched.map((item) => [item.id, item]));
  const result: Category[] = [];

  for (const category of existing) {
    if (isMergeCategory(category)) {
      // 合并项不在接口里，保留它并顺手更新成员原名
      const members = (category.members ?? []).map((member) => ({
        ...member,
        name: freshById.get(member.id)?.name ?? member.name,
      }));
      result.push({ ...category, members });
      continue;
    }
    const fresh = pending.get(category.id);
    if (!fresh) continue;
    pending.delete(category.id);
    result.push({ ...category, name: fresh.name });
  }

  for (const fresh of fetched) {
    if (!pending.has(fresh.id) || memberIds.has(fresh.id)) continue;
    pending.delete(fresh.id);
    result.push({ id: fresh.id, name: fresh.name, alias: "", hidden: false });
  }

  return result;
}
