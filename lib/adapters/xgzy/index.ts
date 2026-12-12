import type { AdapterVideo, SiteAdapter } from "../types";

function withSeparator(api: string): string {
  const trimmed = api.trim();
  return `${trimmed}${trimmed.includes("?") ? "&" : "?"}`;
}

/** 该站唯一可直连播放的线路标记，也是 /from/<flag>/ 路由的取值 */
const DIRECT_FLAG = "xiguam3u8";

/**
 * 苹果CMS 的 /from/<flag>/ 路由只输出指定播放线路：
 * `.../vod/from/xiguam3u8/` 返回的每条记录 vod_play_from 都是 xiguam3u8，
 * 不会混入需要网页解析的 xigua 线路。地址里已经带 /from/ 段时原样返回。
 */
function withFromFlag(api: string, flag = DIRECT_FLAG): string {
  const trimmed = api.trim();
  try {
    const url = new URL(trimmed);
    const path = url.pathname.replace(/\/+$/, "");
    if (/\/from\/[^/]+$/i.test(path)) return trimmed;
    url.pathname = `${path}/from/${flag}/`;
    return url.toString();
  } catch {
    return trimmed;
  }
}

/** 只保留直链媒体线路，去掉需要网页播放器解析的线路 */
function stripHtmlPlayGroups(item: AdapterVideo) {
  const from = typeof item.vod_play_from === "string" ? item.vod_play_from : "";
  const urls = typeof item.vod_play_url === "string" ? item.vod_play_url : "";
  if (!from.includes("$$$") || !urls.includes("$$$")) return;

  const fromGroups = from.split("$$$");
  const urlGroups = urls.split("$$$");
  if (fromGroups.length !== urlGroups.length) return;

  const kept: number[] = [];
  urlGroups.forEach((group, index) => {
    const first = group.split("#")[0] ?? "";
    const dollar = first.indexOf("$");
    const url = dollar >= 0 ? first.slice(dollar + 1) : first;
    if (/\.(m3u8|mp4|mkv|flv|ts|m4v|mov|mp3|aac)(\?|#|$)/i.test(url)) kept.push(index);
  });

  if (kept.length === 0 || kept.length === urlGroups.length) return;
  item.vod_play_from = kept.map((index) => fromGroups[index]).join("$$$");
  item.vod_play_url = kept.map((index) => urlGroups[index]).join("$$$");
}

export const xgzyAdapter: SiteAdapter = {
  id: "xgzy",
  name: "西瓜资源（xgzy.tv）",
  hosts: ["xgzy.tv", "xgzyapi.com"],
  notes:
    "取分类首选 /from/xiguam3u8/ 路由（服务端只返回 m3u8 直链线路），失败再退回不带 from 的地址并带 pg=1；上游缺 class 时用本地菜单补；列表/详情仍会过滤掉 HTML 播放页线路。采集域名 caiji.xgzyapi.com 的 /at/xml 路由返回 XML，Milo 会自动按 XML 解析并以 type=0 输出订阅。",
  categoryListUrls: (api) => {
    const flagged = withFromFlag(api);
    const urls = [
      `${withSeparator(flagged)}ac=list&pg=1`,
      `${withSeparator(flagged)}ac=list`,
    ];
    // 兜底：/from/ 路由不可用时回到站点原始地址
    if (flagged !== api.trim()) {
      urls.push(`${withSeparator(api)}ac=list&pg=1`, `${withSeparator(api)}ac=list`);
    }
    return urls;
  },
  injectClassWhenMissing: true,
  filterVideo: (video) => stripHtmlPlayGroups(video),
};
