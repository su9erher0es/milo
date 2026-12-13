import type { NextRequest } from "next/server";
import { findAdapter } from "@/lib/adapters";
import type { SiteAdapter } from "@/lib/adapters/types";
import { SESSION_COOKIE, authEnabled, readSessionToken } from "@/lib/auth";
import { buildMaccmsXml, looksLikeXml, parseMaccmsXml } from "@/lib/maccms-xml";
import { sessionAlive } from "@/lib/session-store";
import { isPublishedPayload } from "@/lib/sub-store";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

type CategoryRule = {
  id?: string;
  name?: string;
  alias?: string;
  hidden?: boolean;
  /** 上游 type_pid，补 class 时用来还原层级 */
  pid?: string;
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
    // 上游类型名已经等于用户改名时，同样视为命中，避免重复处理时丢掉规则
    rules.find((rule) => (rule.alias ?? "").trim() !== "" && rule.alias!.trim() === name) ??
    null
  );
}

function displayName(rule: CategoryRule): string {
  return (rule.alias ?? "").trim() || rule.name || "";
}

/** type_pid：非负整数转成数字，其余按 0（顶级）处理 */
function pidNumber(value: string | undefined): number {
  const text = (value ?? "").trim();
  return /^\d+$/.test(text) ? Number(text) : 0;
}

/** 用用户配置的分类规则生成苹果CMS class 数组 */
function buildClasses(rules: CategoryRule[]) {
  return rules
    .filter((rule) => !rule.hidden)
    .filter((rule) => ((rule.id ?? "").trim() || (rule.name ?? "").trim()))
    .map((rule) => {
      const id = rule.id ?? "";
      return {
        type_id: /^\d+$/.test(id) ? Number(id) : id || rule.name || "",
        type_pid: pidNumber(rule.pid),
        type_name: displayName(rule),
      };
    });
}

/** 上游 class 缺字段时的最小补全：type_pid 缺失按 0，type_name 统一成字符串 */
function normalizeClassItem(item: Record<string, unknown>, rule: CategoryRule | null) {
  const pid = item.type_pid;
  if (pid === undefined || pid === null || pid === "") {
    item.type_pid = pidNumber(rule?.pid);
  }
  if (typeof item.type_name !== "string") {
    item.type_name = item.type_name === undefined || item.type_name === null ? "" : String(item.type_name);
  }
}

/** 按用户配置改写苹果CMS 响应：隐藏分类、调整顺序、使用改名 */
function rewriteClasses(data: Record<string, unknown>, rules: CategoryRule[], injectClass: boolean) {
  // 少数站点把 class 写成 classes，播放器只认 class，这里做一次兼容
  if (!Array.isArray(data.class) && Array.isArray(data.classes)) {
    data.class = data.classes;
    delete data.classes;
  }
  const classes = data.class;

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
        if (rule.alias) byName.delete(rule.alias);
        continue;
      }
      const id = rule.id ?? "";

      const item = byId.get(id) ?? (rule.name ? byName.get(rule.name) : undefined);
      if (!item) continue;
      byId.delete(String(item.type_id ?? ""));
      if (rule.name) byName.delete(rule.name);
      const alias = (rule.alias ?? "").trim();
      if (alias) item.type_name = alias;
      // 上游 class 缺 type_pid 时，用本地分类里保存的层级补齐
      normalizeClassItem(item, rule);
      result.push(item);
    }

    // 配置里没有的上游分类原样保留（字段缺失时同样做最小补全）
    for (const item of byId.values()) {
      normalizeClassItem(item, null);
      result.push(item);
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

/**
 * 分页字段缺失时补一份自洽的值（不覆盖上游已给出的值）。
 * 官方响应固定包含 page / pagecount / limit / total，少数站点会漏字段。
 */
function normalizePagination(data: Record<string, unknown>) {
  const videos = Array.isArray(data.list) ? data.list : [];
  const missing = (value: unknown) => value === undefined || value === null || value === "";
  const toNumber = (value: unknown): number | null => {
    const value2 = Number(value);
    return Number.isFinite(value2) ? value2 : null;
  };

  if (missing(data.page)) data.page = 1;
  // 官方默认每页 20 条；list 为空时也保留这个默认值，避免 limit=0
  if (missing(data.limit)) data.limit = videos.length || 20;
  if (missing(data.total)) data.total = videos.length;
  if (missing(data.pagecount)) {
    const total = toNumber(data.total) ?? videos.length;
    const limit = toNumber(data.limit) ?? videos.length;
    data.pagecount = limit > 0 ? Math.ceil(total / limit) : 0;
  }
}

function rewrite(
  data: unknown,
  rules: CategoryRule[],
  options: {
    /** list 模式才按配置改写 / 补齐 class；detail 模式原样透传上游字段，不删也不补 */
    listMode: boolean;
    adapter: SiteAdapter | null;
  },
) {
  if (!data || typeof data !== "object") return;
  const holder = data as Record<string, unknown>;

  // 上游明确报错（code 非 1）时保持原样，避免用本地分类把错误响应伪装成正常结果
  const code = holder.code;
  const success = code === undefined || code === null || String(code) === "1";
  if (!success) return;

  if (options.listMode) {
    const injectClass = options.adapter?.injectClassWhenMissing ?? true;
    rewriteClasses(holder, rules, injectClass);
  }
  normalizePagination(holder);

  const videos = holder.list;
  if (Array.isArray(videos)) {
    for (const raw of videos) {
      if (!raw || typeof raw !== "object") continue;
      const item = raw as Record<string, unknown>;
      const rule = ruleFor(rules, item);
      const alias = (rule?.alias ?? "").trim();
      if (alias) {
        item.type_name = alias;
      } else if (typeof item.type_name !== "string" || !item.type_name.trim()) {
        // 只补缺失的 type_name，不覆盖上游已有值，避免硬改站点数据
        const fallback = rule ? displayName(rule) : "";
        if (fallback) item.type_name = fallback;
      }
      options.adapter?.filterVideo?.(item, options.listMode ? "list" : "detail");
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
 * 查询串里的 + 按表单编码解释为空格（和 PHP 接收参数一致）；
 * 只有 d 参数例外：它是 base64 / base64url，+ 必须原样保留。
 */
function decodeQueryPart(value: string, plusAsSpace: boolean): string {
  return safeDecode(plusAsSpace ? value.replace(/\+/g, " ") : value);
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
    const key = decodeQueryPart(eq >= 0 ? chunk.slice(0, eq) : chunk, true);
    const value = decodeQueryPart(eq >= 0 ? chunk.slice(eq + 1) : "", key !== "d");

    if (key === "d") {
      const question = value.indexOf("?");
      if (question >= 0) {
        d = value.slice(0, question);
        // 播放器可能连续追加多个 ? / &，统一按分隔符拆开
        for (const tail of value.slice(question + 1).split(/[?&]/)) {
          if (!tail) continue;
          const i = tail.indexOf("=");
          params.set(
            decodeQueryPart(i >= 0 ? tail.slice(0, i) : tail, true),
            decodeQueryPart(i >= 0 ? tail.slice(i + 1) : "", true),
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

/**
 * 采集转发的访问控制（纵深防御，与 /api/proxy 同样的理由：不能只依赖根 proxy.ts）。
 * 播放器无法登录，所以启用口令时额外放行「d 参数来自已保存订阅」的请求：
 * 订阅内容本身已经是公开凭证，未命中白名单的 d 仍然需要有效会话，
 * 避免把任意 URL 转发能力开放成公网 SSRF 入口。
 */
async function requirePlayerAccess(request: NextRequest, d: string): Promise<Response | null> {
  if (!(await authEnabled())) return null;

  const token = request.cookies.get(SESSION_COOKIE)?.value ?? "";
  const info = token ? await readSessionToken(token) : null;
  if (info && (await sessionAlive(info.sid))) return null;

  if (d && (await isPublishedPayload(d))) return null;

  return new Response(JSON.stringify({ error: "未登录或会话已过期" }), {
    status: 401,
    headers: { ...HEADERS, "content-type": "application/json; charset=utf-8" },
  });
}

export async function GET(request: NextRequest) {
  const query = parseQuery(request);
  const denied = await requirePlayerAccess(request, query.d);
  if (denied) return denied;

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
  // 官方语义：ac=videolist / ac=detail 返回完整字段且不带 class；
  // 其余（含缺省 ac）都按 list 处理，返回精简字段 + class。
  const detailMode = ac === "detail" || ac === "videolist";

  // 透传影视仓的请求参数（ac / t / pg / wd / ids 等），只去掉本应用自己的 d 参数。
  // t 原样透传：官方按 type_id 精确匹配，父分类本身没有直属数据时返回空是正常行为。
  query.params.forEach((value, key) => {
    if (key === "d") return;
    target.searchParams.set(key, value);
  });

  const adapter = findAdapter(target.toString());

  try {
    const upstream = await requestText(target.toString());
    const text = upstream.text;
    // 以响应内容为准识别格式：声明过 format 的按声明，未声明时跟随上游
    const upstreamIsXml = looksLikeXml(text);
    const asXml = declared === "xml" || (declared === undefined && upstreamIsXml);

    if (!upstream.ok) {
      return failAs(`上游站点返回 HTTP ${upstream.status}`, upstream.status, asXml);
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
        // 声明过返回格式时给出结构化的错误，避免播放器拿到 HTML 解析失败
        if (declared === "json") return fail("上游返回了无法解析的 JSON", 502);
        if (declared === "xml") return failXml("上游返回了无法解析的内容", 502);
        return new Response(text, {
          status: 200,
          headers: { ...HEADERS, "content-type": upstream.contentType },
        });
      }
    }

    rewrite(data, rules, {
      listMode: !detailMode,
      adapter,
    });

    if (asXml) {
      return new Response(buildMaccmsXml(data, { detail: detailMode }), {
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
