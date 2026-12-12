import type { RawCategory } from "../maccms";

export type AdapterContext = {
  /** 站点 API 地址 */
  api: string;
  /** 用户填写的官网地址，可能为空 */
  homepage: string;
};

/** 苹果CMS 视频条目（vod_* 字段），适配器只做就地改写 */
export type AdapterVideo = Record<string, unknown>;

export type VideoKind = "list" | "detail";

/**
 * 站点适配器。所有钩子都可选，未实现的部分走通用苹果CMS 行为。
 */
export type SiteAdapter = {
  /** 唯一标识，用于说明与日志 */
  id: string;
  /** 展示名 */
  name: string;
  /** 域名列表，匹配该域名及其子域名 */
  hosts: string[];
  /** 一句话说明：匹配方式与改了什么 */
  notes: string;

  /** 分类抓取候选地址，按顺序尝试；返回空/未实现时用通用写法 */
  categoryListUrls?: (api: string) => string[];
  /** 首页兜底候选地址；未实现时用官网或 API 站点根 */
  homepageUrls?: (context: AdapterContext) => string[];
  /** 自定义首页菜单解析；未实现时用通用的栏目链接解析 */
  parseHomepage?: (html: string) => RawCategory[];

  /** 上游列表响应没有 class 时，是否用本地分类补一份（默认 true） */
  injectClassWhenMissing?: boolean;
  /** 改写单个视频条目：过滤播放线路、补字段等 */
  filterVideo?: (video: AdapterVideo, kind: VideoKind) => void;
};
