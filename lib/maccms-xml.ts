import type { RawCategory } from "./maccms";

/** 解析后的苹果CMS 数据结构（与 JSON 接口的字段保持一致，便于共用改写逻辑） */
export type MaccmsData = {
  code: number;
  msg: string;
  page: number;
  pagecount: number;
  limit: number;
  total: number;
  class: { type_id: number | string; type_pid?: number; type_name: string }[];
  list: Record<string, unknown>[];
};

function decodeEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripCdata(value: string): string {
  return value.replace(/<!\[CDATA\[/g, "").replace(/\]\]>/g, "");
}

function readAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of raw.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)) attrs[match[1]] = decodeEntities(match[2]);
  return attrs;
}

function toNumber(value: string): number | null {
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : null;
}

function pickTag(block: string, tag: string): string {
  const match = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? decodeEntities(stripCdata(match[1])).trim() : "";
}

function parseVideo(block: string): Record<string, unknown> {
  const dl = block.match(/<dl\b[^>]*>([\s\S]*?)<\/dl>/i)?.[1] ?? "";
  const groups = [...dl.matchAll(/<dd\b([^>]*)>([\s\S]*?)<\/dd>/gi)].map((match) => ({
    flag: readAttrs(match[1]).flag ?? "",
    url: decodeEntities(stripCdata(match[2])).trim(),
  }));

  const id = pickTag(block, "id");
  const tid = pickTag(block, "tid");

  return {
    vod_id: toNumber(id) ?? id,
    type_id: toNumber(tid) ?? 0,
    type_name: pickTag(block, "type"),
    vod_name: pickTag(block, "name"),
    vod_pic: pickTag(block, "pic"),
    vod_lang: pickTag(block, "lang"),
    vod_area: pickTag(block, "area"),
    vod_year: pickTag(block, "year"),
    vod_serial: pickTag(block, "state"),
    vod_remarks: pickTag(block, "note"),
    vod_actor: pickTag(block, "actor"),
    vod_director: pickTag(block, "director"),
    // 苹果CMS XML 用 <last> 表示最后更新时间
    vod_time: pickTag(block, "last"),
    vod_content: pickTag(block, "des"),
    // 列表模式（ac=list）只返回 <dt> 线路标记，没有 <dl><dd> 播放地址
    vod_play_from: groups.length > 0 ? groups.map((group) => group.flag).join("$$$") : pickTag(block, "dt"),
    vod_play_url: groups.map((group) => group.url).join("$$$"),
  };
}

/** 粗略判断响应是否为苹果CMS 的 XML 采集格式 */
export function looksLikeXml(text: string): boolean {
  const head = text.trimStart().slice(0, 400);
  return head.startsWith("<?xml") || /^<(rss|xml|list)\b/i.test(head);
}

/** XML 采集接口 → 与 JSON 接口一致的结构；不是苹果CMS XML 时返回 null */
export function parseMaccmsXml(text: string): MaccmsData | null {
  if (!/<(rss|list)\b/i.test(text)) return null;

  const listOpen = text.match(/<list\b([^>]*)>/i);
  const attrs = listOpen ? readAttrs(listOpen[1]) : {};
  const list = [...text.matchAll(/<video\b[^>]*>([\s\S]*?)<\/video>/gi)].map((match) => parseVideo(match[1]));

  const classBlock = text.match(/<class\b[^>]*>([\s\S]*?)<\/class>/i)?.[1] ?? "";
  const classes = [...classBlock.matchAll(/<ty\b([^>]*)>([\s\S]*?)<\/ty>/gi)]
    .map((match) => {
      const attrs = readAttrs(match[1]);
      const id = attrs.id ?? "";
      const name = decodeEntities(stripCdata(match[2])).trim();
      // 官方 XML 的 <ty> 只有 id；部分站点会额外带 pid，没有就保持未知
      return { id, name, pid: toNumber(attrs.pid ?? "") };
    })
    .filter((item) => item.id && item.name)
    .map((item) => ({
      type_id: toNumber(item.id) ?? item.id,
      type_pid: item.pid ?? undefined,
      type_name: item.name,
    }));

  return {
    code: 1,
    msg: "",
    page: toNumber(attrs.page ?? "") ?? 1,
    pagecount: toNumber(attrs.pagecount ?? "") ?? 1,
    limit: toNumber(attrs.pagesize ?? "") ?? list.length,
    total: toNumber(attrs.recordcount ?? "") ?? list.length,
    class: classes,
    list,
  };
}

/** 从 ac=list 的 XML 响应里取分类 */
export function classesFromXml(text: string): RawCategory[] {
  const data = parseMaccmsXml(text);
  if (!data) return [];
  const result: RawCategory[] = [];
  const seen = new Set<string>();
  for (const item of data.class) {
    const id = String(item.type_id);
    if (!id || !item.type_name || seen.has(id)) continue;
    seen.add(id);
    // <ty> 没带 pid 时保留为未知，交给界面显示「无法识别」
    result.push({
      id,
      name: item.type_name,
      pid: typeof item.type_pid === "number" ? String(item.type_pid) : undefined,
    });
  }
  return result;
}

function text(value: unknown): string {
  if (value === undefined || value === null) return "";
  return String(value);
}

function number(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : toNumber(text(value)) ?? fallback;
}

/**
 * 把改写后的数据序列化回苹果CMS XML，供 type=0 的播放器使用。
 * 按官方 Provide::vod_xml 的结构输出：
 * - list 模式（ac=list / 无 ac）：每条只有 last/id/tid/name/type/dt/note；
 * - detail 模式（ac=videolist / ac=detail）：完整字段 + dl/des；
 * - class 为空时不输出 <class>，与官方 detail/videolist 响应一致。
 */
export function buildMaccmsXml(
  input: unknown,
  options: { detail?: boolean } = {},
): string {
  const data = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const videos = Array.isArray(data.list) ? (data.list as Record<string, unknown>[]) : [];
  const classes = Array.isArray(data.class) ? (data.class as Record<string, unknown>[]) : [];
  const detail =
    options.detail ??
    videos.some((video) => text(video.vod_play_url).trim() !== "");

  const listAttrs = [
    `page="${number(data.page, 1)}"`,
    `pagecount="${number(data.pagecount, 1)}"`,
    `pagesize="${number(data.limit, videos.length)}"`,
    `recordcount="${number(data.total, videos.length)}"`,
  ].join(" ");

  const tag = (name: string, value: unknown) => `<${name}>${escapeXml(text(value))}</${name}>`;

  const videoXml = videos
    .map((video) => {
      const head = [
        tag("last", video.vod_time),
        tag("id", video.vod_id),
        tag("tid", video.type_id),
        tag("name", video.vod_name),
        tag("type", video.type_name),
      ].join("");

      if (!detail) {
        // 列表模式：官方用 <dt> 表示线路标记（逗号分隔），不返回播放地址
        const from = text(video.vod_play_from).replace(/\$\$\$/g, ",");
        return `<video>${head}${tag("dt", from)}${tag("note", video.vod_remarks)}</video>`;
      }

      const open = [
        tag("pic", video.vod_pic),
        tag("lang", video.vod_lang),
        tag("area", video.vod_area),
        tag("year", video.vod_year),
        tag("state", video.vod_serial),
        tag("note", video.vod_remarks),
        tag("actor", video.vod_actor),
        tag("director", video.vod_director),
      ].join("");

      const from = text(video.vod_play_from).split("$$$");
      const urls = text(video.vod_play_url).split("$$$");
      const groups =
        urls.length === 0 || (urls.length === 1 && !urls[0])
          ? ""
          : urls
              .map((url, index) => {
                const flag = from.length === urls.length ? from[index] : from[0] ?? "";
                return `<dd flag="${escapeXml(flag)}">${escapeXml(url)}</dd>`;
              })
              .join("");

      const description = text(video.vod_content).replace(/\]\]>/g, "]]&gt;");
      return `<video>${head}${open}<dl>${groups}</dl><des><![CDATA[${description}]]></des></video>`;
    })
    .join("");

  const classXml =
    classes.length === 0
      ? ""
      : `<class>${classes
          .map((item) => {
            const id = escapeXml(text(item.type_id));
            const name = escapeXml(text(item.type_name));
            return `<ty id="${id}">${name}</ty>`;
          })
          .join("")}</class>`;

  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="5.1">
<list ${listAttrs}>${videoXml}</list>${classXml}
</rss>`;
}
