import type { Guide, Site } from "./types";

/** 存入本机文件时用该占位符代替访问地址，取订阅时再替换为实际域名/IP */
export const ORIGIN_TOKEN = "__MILO_ORIGIN__";

/** 订阅 JSON 格式版本，改动结构时递增，界面会提示旧订阅更新 */
export const SUBSCRIPTION_VERSION = 5;

/** 本机自带的 spider jar 路径，随应用一起提供 */
export const DEFAULT_JAR_PATH = "/spider.jar";

/** 订阅里的 jar 地址：优先用自定义地址，否则指向本机 /spider.jar */
export function jarAddress(apiBase: string, customJar = ""): string {
  const custom = customJar.trim();
  return custom || `${apiBase}${DEFAULT_JAR_PATH}`;
}

/**
 * base64url 编码（UTF-8 安全）。
 * 服务端（Node）优先用 Buffer，避免旧版本 Node 没有全局 btoa 导致 ReferenceError；
 * 浏览器环境回退到 TextEncoder + btoa。两端输出一致，解码端统一用 Buffer.from(x, "base64")。
 */
function encodeBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let base64: string;
  if (typeof Buffer !== "undefined" && typeof Buffer.from === "function") {
    base64 = Buffer.from(bytes).toString("base64");
  } else {
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    base64 = btoa(binary);
  }
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function siteEntry(site: Site, apiBase: string) {
  const rules = site.categories.map((category) => ({
    id: category.id,
    name: category.name,
    alias: category.alias.trim(),
    hidden: category.hidden,
    // 合并项：成员 id 交给本机转发去并行取各分类列表
    ...(category.group && category.group.length > 0 ? { group: category.group } : {}),
  }));
  const payload = encodeBase64Url(
    JSON.stringify({ api: site.api, format: site.apiFormat, categories: rules }),
  );
  return {
    key: `milo_${site.id}`,
    name: site.name,
    // 影视仓站点类型：1 = JSON 采集接口，0 = XML 采集接口
    type: site.apiFormat === "xml" ? 0 : 1,
    api: `${apiBase}/api/maccms?d=${payload}`,
    searchable: 1,
    quickSearch: 1,
    filterable: 1,
  };
}

export function guideSites(guide: Guide, sites: Site[]): Site[] {
  // 按站点列表的当前顺序输出，保证订阅里的站点顺序与界面一致
  const ids = new Set(guide.siteIds);
  return sites.filter((site) => ids.has(site.id));
}

export function buildSubscription(guide: Guide, sites: Site[], apiBase: string, customJar = "") {
  return {
    name: guide.name,
    // 影视仓 3.x 需要可加载的 jar；默认使用本机 public/spider.jar，不依赖外网
    spider: jarAddress(apiBase, customJar),
    sites: guideSites(guide, sites).map((site) => siteEntry(site, apiBase)),
    // 影视仓 / TVBox 的部分版本会直接读取这几个字段，补空数组避免解析异常
    parses: [],
    lives: [],
    flags: [],
  };
}

export function subscriptionJson(guide: Guide, sites: Site[], apiBase: string, customJar = ""): string {
  return JSON.stringify(buildSubscription(guide, sites, apiBase, customJar));
}

export function subscriptionLink(origin: string, shortId: string): string {
  // 带 .json 后缀，兼容按扩展名识别配置的播放器
  return `${origin}/api/sub/${shortId}.json`;
}

/** 默认订阅名：按当前时间生成，例如 订阅1212135854 */
export function defaultSubscriptionName(): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, "0");
  return `订阅${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(
    now.getMinutes(),
  )}${pad(now.getSeconds())}`;
}
