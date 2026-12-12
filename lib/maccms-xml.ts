import type { RawCategory } from "./maccms";

/** 解析后的苹果CMS 数据结构（与 JSON 接口的字段保持一致，便于共用改写逻辑） */
export type MaccmsData = {
  code: number;
  msg: string;
  page: number;
  pagecount: number;
  limit: number;
  total: number;
  class: { type_id: number | string; type_pid: number; type_name: string }[];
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
    vod_content: pickTag(block, "des"),
    vod_play_from: groups.map((group) => group.flag).join("$$$"),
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
      const id = readAttrs(match[1]).id ?? "";
      const name = decodeEntities(stripCdata(match[2])).trim();
      return { id, name };
    })
    .filter((item) => item.id && item.name)
    .map((item) => ({
      type_id: toNumber(item.id) ?? item.id,
      type_pid: 0,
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
    result.push({ id, name: item.type_name });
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

/** 把改写后的数据序列化回苹果CMS XML，供 type=0 的播放器使用 */
export function buildMaccmsXml(input: unknown): string {
  const data = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const videos = Array.isArray(data.list) ? (data.list as Record<string, unknown>[]) : [];
  const classes = Array.isArray(data.class) ? (data.class as Record<string, unknown>[]) : [];

  const listAttrs = [
    `page="${number(data.page, 1)}"`,
    `pagecount="${number(data.pagecount, 1)}"`,
    `pagesize="${number(data.limit, videos.length)}"`,
    `recordcount="${number(data.total, videos.length)}"`,
  ].join(" ");

  const videoXml = videos
    .map((video) => {
      const fields: [string, unknown][] = [
        ["id", video.vod_id],
        ["tid", video.type_id],
        ["name", video.vod_name],
        ["type", video.type_name],
        ["pic", video.vod_pic],
        ["lang", video.vod_lang],
        ["area", video.vod_area],
        ["year", video.vod_year],
        ["state", video.vod_serial],
        ["note", video.vod_remarks],
        ["actor", video.vod_actor],
        ["director", video.vod_director],
      ];

      const open = fields
        .map(([tag, value]) => `<${tag}>${escapeXml(text(value))}</${tag}>`)
        .join("");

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
      return `<video>${open}<dl>${groups}</dl><des><![CDATA[${description}]]></des></video>`;
    })
    .join("");

  const classXml = classes
    .map((item) => {
      const id = escapeXml(text(item.type_id));
      const name = escapeXml(text(item.type_name));
      return `<ty id="${id}">${name}</ty>`;
    })
    .join("");

  return `<?xml version="1.0" encoding="utf-8"?>
<rss version="5.1">
<list ${listAttrs}>${videoXml}</list>
<class>${classXml}</class>
</rss>`;
}
