import { apiOrigin, categoryListUrls as defaultCategoryListUrls } from "../maccms";
import type { SiteAdapter } from "./types";
import { xgzyAdapter } from "./xgzy";

/** 适配器注册表：新增站点只需在这里登记 */
export const SITE_ADAPTERS: SiteAdapter[] = [xgzyAdapter];

/** 按域名查找适配器，未命中返回 null（走通用苹果CMS 行为） */
export function findAdapter(urlLike: string): SiteAdapter | null {
  let host = "";
  try {
    host = new URL(urlLike).hostname.toLowerCase();
  } catch {
    return null;
  }
  return (
    SITE_ADAPTERS.find((adapter) =>
      adapter.hosts.some((item) => host === item.toLowerCase() || host.endsWith(`.${item.toLowerCase()}`)),
    ) ?? null
  );
}

/** 分类抓取候选地址：适配器优先，否则通用写法 */
export function categoryListUrlsFor(api: string): string[] {
  return findAdapter(api)?.categoryListUrls?.(api) ?? defaultCategoryListUrls(api);
}

/** 首页兜底候选地址：适配器优先，最后回落到官网或 API 站点根 */
export function homepageUrlsFor(api: string, homepage: string): string[] {
  const fromAdapter = findAdapter(api)?.homepageUrls?.({ api, homepage }) ?? [];
  const fallback = homepage.trim() || apiOrigin(api);
  return [...new Set([...fromAdapter, fallback].filter(Boolean))];
}

export type { SiteAdapter } from "./types";
