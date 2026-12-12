import type { NextRequest } from "next/server";
import { findAdapter } from "@/lib/adapters";
import type { SiteAdapter, VideoKind } from "@/lib/adapters/types";
import { buildMaccmsXml, looksLikeXml, parseMaccmsXml } from "@/lib/maccms-xml";
import { mapWithConcurrency } from "@/lib/concurrency";

/** 虚拟分类合并各成员时的最大并发请求数，避免成员过多时瞬间打满出站连接 */
const MEMBER_FETCH_CONCURRENCY = 3;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

type CategoryRule = {
  id?: string;
  name?: string;
  alias?: string;
  hidden?: boolean;
  /** 合并项：成员分类 id，本地转发用它并行取各分类列表 */
  group?: string[];
};

type SitePayload = {
  api?: string;
  /** 播放器期望的返回格式，由订阅生成时写入：xml → 影视仓 type=0 */
  format?: "json" | "xml";
  categories?: CategoryRule[];
};

const HEADERS = {
  "cache-control": "no-store",
  "access-control-allow-origin": "*",
};

function decodePayload(raw: string | null): SitePayload | null {
  if (!raw) return null;
  try {
    const normalized = raw.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(Buffer.from(normalized, "base64").toString("utf-8")) as SitePayload;
  } catch {
    return null;
  }
}

function fail(message: string, status = 400) {
  return Response.json({ code: 0, msg: message, class: [], list: [] }, { status, headers: HEADERS });
}

/** XML 站点失败时也要回 XML 体，避免播放器解析 JSON 报错 */
function failXml(message: string, status = 400) {
  const safe = message.replace(/--/g, "-").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return new Response(
    `<?xml version="1.0" encoding="utf-8"?>\n<!-- ${safe} -->\n<rss version="5.1"><list page="1" pagecount="0" pagesize="0" recordcount="0"></list><class></class></rss>`,
    { status, headers: { ...HEADERS, "content-type": "text/xml; charset=utf-8" } },
  );
}

function failAs(message: string, status: number, asXml: boolean) {
  return asXml ? failXml(message, status) : fail(message, status);
}

function ruleFor(rules: CategoryRule[], item: Record<string, unknown>): CategoryRule | null {
  const id = item.type_id === undefined || item.type_id === null ? "" : String(item.type_id);
  const name = typeof item.type_name === "string" ? item.type_name : "";
  return (
    rules.find((rule) => rule.id && rule.id === id) ??
    rules.find((rule) => rule.name && rule.name === name) ??
    null
  );
}

function displayName(rule: CategoryRule): string {
  return (rule.alias ?? "").trim() || rule.name || "";
}

/** 用用户配置的分类规则生成苹果CMS class 数组 */
function buildClasses(rules: CategoryRule[]) {
  return rules
    .filter((rule) => !rule.hidden)
    .map((rule) => {
      const id = rule.id ?? "";
      return {
        type_id: /^\d+$/.test(id) ? Number(id) : id || rule.name || "",
        type_pid: 0,
        type_name: displayName(rule),
      };
    });
}

/** 成员分类 id → 所属合并项规则 */
function memberRules(rules: CategoryRule[]): Map<string, CategoryRule> {
  const map = new Map<string, CategoryRule>();
  for (const rule of rules) {
    for (const member of rule.group ?? []) map.set(String(member), rule);
  }
  return map;
}

/** 按用户配置改写苹果CMS 响应：隐藏分类、调整顺序、使用改名、插入合并项 */
function rewriteClasses(data: Record<string, unknown>, rules: CategoryRule[], injectClass: boolean) {
  const classes = data.class;
  const members = memberRules(rules);

  if (Array.isArray(classes) && classes.length > 0) {
    const byId = new Map<string, Record<string, unknown>>();
    const byName = new Map<string, Record<string, unknown>>();
    const unknown: unknown[] = [];

    for (const raw of classes) {
      if (!raw || typeof raw !== "object") {
        unknown.push(raw);
        continue;
      }
      const item = raw as Record<string, unknown>;
      byId.set(String(item.type_id ?? ""), item);
      if (typeof item.type_name === "string") byName.set(item.type_name, item);
    }

    const result: unknown[] = [];
    for (const rule of rules) {
      // 隐藏分类：从上游结果里摘掉，避免最后又被「原样保留」补回来
      if (rule.hidden) {
        byId.delete(rule.id ?? "");
        if (rule.name) byName.delete(rule.name);
        continue;
      }
      const id = rule.id ?? "";

      // 合并项在接口里不存在，直接按配置插入虚拟分类
      if (rule.group && rule.group.length > 0) {
        result.push({
          type_id: /^\d+$/.test(id) ? Number(id) : id,
          type_pid: 0,
          type_name: displayName(rule),
        });
        continue;
      }

      const item = byId.get(id) ?? (rule.name ? byName.get(rule.name) : undefined);
      if (!item) continue;
      // 已并入合并项的原分类不再单独出现
      if (members.has(String(item.type_id ?? ""))) continue;
      byId.delete(String(item.type_id ?? ""));
      if (rule.name) byName.delete(rule.name);
      const alias = (rule.alias ?? "").trim();
      if (alias) item.type_name = alias;
      result.push(item);
    }

    // 配置里没有的上游分类原样保留，只剔除已合并的成员
    for (const [id, item] of byId) {
      if (!members.has(id)) result.push(item);
    }
    for (const item of unknown) result.push(item);

    data.class = result;
    return;
  }

  // 上游没有返回 class 时，用本地配置补一份，这样播放器请求分类时仍然能拿到菜单。
  if (injectClass && rules.length > 0) {
    data.class = buildClasses(rules);
  }
}

function rewrite(
  data: unknown,
  rules: CategoryRule[],
  options: { injectClass: boolean; adapter: SiteAdapter | null; kind: VideoKind },
) {
  if (!data || typeof data !== "object") return;
  const holder = data as Record<string, unknown>;

  const injectClass =
    options.injectClass && (options.adapter?.injectClassWhenMissing ?? true);
  rewriteClasses(holder, rules, injectClass);

  const members = memberRules(rules);
  const videos = holder.list;
  if (Array.isArray(videos)) {
    for (const raw of videos) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const memberId = item.type_id === undefined || item.type_id === null ? "" : String(item.type_id);
      const merged = members.get(memberId);
      if (merged) {
        // 成员分类的视频归到合并项下，播放器显示的分类名才一致
        item.type_id = merged.id ?? memberId;
        item.type_name = (merged.alias ?? "").trim() || merged.name || item.type_name;
      } else {
        const alias = ruleFor(rules, item)?.alias?.trim();
        if (alias) item.type_name = alias;
      }
      options.adapter?.filterVideo?.(item, options.kind);
    }
  }
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * 兼容播放器的两种参数拼接方式：
 * - api?d=xxx&ac=list（常规，判断到已有 ? 后用 &）
 * - api?d=xxx?ac=list（直接把 ?ac=list 追加到已有查询串之后）
 * 后者会让 ac 混进 d 的值里，这里手动拆出来。
 */
function parseQuery(request: NextRequest): { d: string; params: URLSearchParams } {
  const raw = request.nextUrl.search.replace(/^\?/, "");
  const params = new URLSearchParams();
  let d = "";

  for (const chunk of raw.split("&")) {
    if (!chunk) continue;
    const eq = chunk.indexOf("=");
    const key = safeDecode(eq >= 0 ? chunk.slice(0, eq) : chunk);
    const value = safeDecode(eq >= 0 ? chunk.slice(eq + 1) : "");

    if (key === "d") {
      const question = value.indexOf("?");
      if (question >= 0) {
        d = value.slice(0, question);
        for (const tail of value.slice(question + 1).split("&")) {
          if (!tail) continue;
          const i = tail.indexOf("=");
          params.set(
            safeDecode(i >= 0 ? tail.slice(0, i) : tail),
            safeDecode(i >= 0 ? tail.slice(i + 1) : ""),
          );
        }
      } else {
        d = value;
      }
    } else {
      params.set(key, value);
    }
  }

  return { d, params };
}

type UpstreamResult = { ok: boolean; status: number; text: string; contentType: string };

async function requestText(url: string): Promise<UpstreamResult> {
  const response = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json, text/xml, application/xml, text/plain, */*",
      Referer: `${new URL(url).origin}/`,
    },
    cache: "no-store",
    redirect: "follow",
    signal: AbortSignal.timeout(20000),
  });
  return {
    ok: response.ok,
    status: response.status,
    text: await response.text(),
    contentType: response.headers.get("content-type") ?? "text/plain; charset=utf-8",
  };
}

type ParsedList = { list: Record<string, unknown>[]; total: number; sawXml: boolean };

function parseListResponse(result: UpstreamResult): ParsedList | null {
  if (!result.ok) return null;
  if (looksLikeXml(result.text)) {
    const parsed = parseMaccmsXml(result.text);
    return parsed ? { list: parsed.list, total: parsed.total, sawXml: true } : null;
  }
  try {
    const parsed = JSON.parse(result.text) as { list?: unknown; total?: unknown };
    const list = Array.isArray(parsed?.list) ? (parsed.list as Record<string, unknown>[]) : [];
    const total = Number(parsed?.total);
    return { list, total: Number.isFinite(total) ? total : list.length, sawXml: false };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const query = parseQuery(request);
  const payload = decodePayload(query.d || null);
  // 订阅里写入的期望格式优先；未声明时按上游响应自动识别
  const declared = payload?.format;
  const wantsXml = declared === "xml";
  const api = (payload?.api ?? "").trim();
  if (!/^https?:\/\/\S+$/i.test(api)) return failAs("缺少有效的站点 API", 400, wantsXml);

  const rules = Array.isArray(payload?.categories) ? payload.categories : [];

  let target: URL;
  try {
    target = new URL(api);
  } catch {
    return failAs("站点 API 无效", 400, wantsXml);
  }

  const ac = (query.params.get("ac") ?? "").toLowerCase();
  const t = query.params.get("t") ?? "";
  const ids = query.params.get("ids") ?? "";
  // 合并项：t 命中虚拟 id 时，由本机并行取各成员分类列表
  const virtual = rules.find((rule) => rule.id === t && (rule.group?.length ?? 0) > 0) ?? null;
  const isDetail = ac === "detail" || Boolean(ids);

  // 透传影视仓的请求参数（ac / t / pg / wd / ids 等），只去掉本应用自己的 d 参数
  query.params.forEach((value, key) => {
    if (key === "d") return;
    // 虚拟分类 id 上游不认，不能透传
    if (key === "t" && virtual) return;
    target.searchParams.set(key, value);
  });

  const adapter = findAdapter(target.toString());

  try {
    if (virtual && !isDetail) {
      const page = Math.max(1, Number(query.params.get("pg") ?? "1") || 1);
      const members = virtual.group ?? [];

      const results = await mapWithConcurrency(
        members,
        MEMBER_FETCH_CONCURRENCY,
        async (memberId) => {
          const url = new URL(api);
          query.params.forEach((value, key) => {
            if (key === "d" || key === "t") return;
            url.searchParams.set(key, value);
          });
          url.searchParams.set("t", memberId);
          url.searchParams.set("pg", String(page));
          try {
            return parseListResponse(await requestText(url.toString()));
          } catch {
            return null;
          }
        },
      );

      const rows: Record<string, unknown>[] = [];
      let total = 0;
      let sawXml = false;
      for (const result of results) {
        if (!result) continue;
        total += result.total;
        sawXml = sawXml || result.sawXml;
        rows.push(...result.list);
      }

      // 按更新时间倒序混排，时间相同看 vod_id
      rows.sort((a, b) => {
        const ta = String(a.vod_time ?? a.vod_time_add ?? "");
        const tb = String(b.vod_time ?? b.vod_time_add ?? "");
        if (ta !== tb) return tb.localeCompare(ta);
        return Number(b.vod_id ?? 0) - Number(a.vod_id ?? 0);
      });

      const seen = new Set<string>();
      const merged: Record<string, unknown>[] = [];
      for (const row of rows) {
        const vodId = String(row.vod_id ?? "");
        if (vodId) {
          if (seen.has(vodId)) continue;
          seen.add(vodId);
        }
        merged.push(row);
        if (merged.length >= 20) break;
      }

      const data = {
        code: 1,
        msg: "",
        page,
        pagecount: Math.max(1, Math.ceil(total / 20)),
        limit: 20,
        total,
        class: buildClasses(rules),
        list: merged,
      };

      rewrite(data, rules, { injectClass: true, adapter, kind: "list" });

      if (wantsXml || (declared === undefined && sawXml)) {
        return new Response(buildMaccmsXml(data), {
          status: 200,
          headers: { ...HEADERS, "content-type": "text/xml; charset=utf-8" },
        });
      }
      return Response.json(data, { headers: HEADERS });
    }

    const upstream = await requestText(target.toString());
    const text = upstream.text;
    // 以响应内容为准识别格式：声明过 format 的按声明，未声明时跟随上游
    const upstreamIsXml = looksLikeXml(text);
    const asXml = declared === "xml" || (declared === undefined && upstreamIsXml);

    if (!upstream.ok) {
      if (asXml) return failXml(`上游站点返回 HTTP ${upstream.status}`, upstream.status);
      return new Response(text, {
        status: upstream.status,
        headers: { ...HEADERS, "content-type": upstream.contentType },
      });
    }

    let data: unknown;
    if (upstreamIsXml) {
      const parsed = parseMaccmsXml(text);
      // 不是标准苹果CMS XML 时原样透传，至少让播放器看到真实内容
      if (!parsed) {
        return new Response(text, {
          status: 200,
          headers: { ...HEADERS, "content-type": "text/xml; charset=utf-8" },
        });
      }
      data = parsed;
    } else {
      try {
        data = JSON.parse(text);
      } catch {
        return new Response(text, {
          status: 200,
          headers: { ...HEADERS, "content-type": upstream.contentType },
        });
      }
    }

    rewrite(data, rules, {
      injectClass: ac === "list" || (upstreamIsXml && !ac),
      adapter,
      kind: ac === "detail" ? "detail" : "list",
    });

    if (asXml) {
      return new Response(buildMaccmsXml(data), {
        status: 200,
        headers: { ...HEADERS, "content-type": "text/xml; charset=utf-8" },
      });
    }
    return Response.json(data, { headers: HEADERS });
  } catch (error) {
    return failAs(
      `转发失败：${error instanceof Error ? error.message : String(error)}`,
      502,
      wantsXml,
    );
  }
}
