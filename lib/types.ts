/** 采集接口的返回格式：苹果CMS 默认 JSON，/at/xml 之类路由为 XML */
export type ApiFormat = "json" | "xml";

/** 合并分组的成员快照：解除合并时按这个顺序与原名恢复 */
export type CategoryMember = {
  id: string;
  name: string;
  alias: string;
  hidden: boolean;
};

export type Category = {
  /** 接口/首页解析出的原始分类 ID；合并项是本地虚拟 id（m_1_2） */
  id: string;
  /** 原始分类名 */
  name: string;
  /** 用户改的名字，空字符串表示不改名 */
  alias: string;
  hidden: boolean;
  /** 合并分组的成员分类 id；有值即为合并项 */
  group?: string[];
  /** 合并时的成员快照 */
  members?: CategoryMember[];
};

/** 接口抓取时的原始分类，用于「恢复默认」 */
export type OriginalCategory = { id: string; name: string };

export type Site = {
  id: string;
  name: string;
  homepage: string;
  api: string;
  /** 该站点采集接口的格式，决定订阅里输出的 type（json → 1，xml → 0） */
  apiFormat: ApiFormat;
  categories: Category[];
  /** 最近一次抓取到的接口原始分类，用于「恢复默认」 */
  originalCategories?: OriginalCategory[];
  fetchedAt: number;
  fetchSource: "" | "api" | "homepage";
  fetchError: string;
  /** 站点配置最后修改时间，用于判断订阅是否需要更新 */
  updatedAt: number;
};

export type Guide = {
  id: string;
  name: string;
  siteIds: string[];
  /** 订阅链接末段，对应本机 data/subscriptions.json 中的一条记录 */
  shortId: string;
  createdAt: number;
  /** 最后一次同步到本机文件的时间 */
  syncedAt: number;
  /** 生成订阅时使用的格式版本，用于提示旧订阅更新 */
  jsonVersion: number;
};

export type Settings = {
  /** 自定义 jar 地址，留空则使用本机 /spider.jar */
  jarUrl: string;
};

export type Store = {
  sites: Site[];
  guides: Guide[];
  settings: Settings;
};
