import { ORIGIN_TOKEN } from "@/lib/sub";
import {
  deleteSubscription,
  getSubscription,
  renameSubscription,
  type StoredSubscription,
} from "@/lib/sub-store";

const TEXT_HEADERS = {
  "content-type": "text/plain; charset=utf-8",
  "cache-control": "no-store",
};

function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  const host = (request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? url.host)
    .split(",")[0]
    .trim();
  const proto = (request.headers.get("x-forwarded-proto") ?? url.protocol.replace(":", ""))
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id: raw } = await params;
  const id = raw.replace(/\.json$/i, "");

  if (!/^[a-z0-9]{4,32}$/.test(id)) {
    return new Response(
      "该订阅链接已失效：Milo 已改为本机生成的订阅链接，请在 Milo 页面重新生成订阅。",
      { status: 410, headers: TEXT_HEADERS },
    );
  }

  let item: StoredSubscription | null = null;
  try {
    item = await getSubscription(id);
  } catch {
    return new Response("读取订阅失败", { status: 500, headers: TEXT_HEADERS });
  }

  if (!item) {
    return new Response("订阅不存在，请在 Milo 页面重新生成。", { status: 404, headers: TEXT_HEADERS });
  }

  // 订阅里的站点接口地址存的是占位符，按影视仓实际请求的域名/IP 动态替换
  const body = item.json.split(ORIGIN_TOKEN).join(requestOrigin(request));

  return new Response(body, {
    status: 200,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    },
  });
}

type RenameBody = { name?: unknown };

/**
 * 修改订阅名称：只改定义与 payload 里的 name，
 * 短 id、订阅链接和站点内容保持不变。鉴权沿用订阅管理接口（由 proxy 统一校验会话）。
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-z0-9]{4,32}$/.test(id)) {
    return Response.json({ error: "订阅 id 无效" }, { status: 400 });
  }

  let body: RenameBody;
  try {
    body = (await request.json()) as RenameBody;
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return Response.json({ error: "缺少订阅名称" }, { status: 400 });
  if (name.length > 100) {
    return Response.json({ error: "订阅名称不能超过 100 个字符" }, { status: 400 });
  }

  try {
    const item = await renameSubscription(id, name);
    if (!item) return Response.json({ error: "订阅不存在" }, { status: 404 });
    return Response.json({ item });
  } catch (error) {
    return Response.json(
      { error: `保存失败：${error instanceof Error ? error.message : String(error)}` },
      { status: 500 },
    );
  }
}

export async function DELETE(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (/^[a-z0-9]{4,32}$/.test(id)) {
    try {
      await deleteSubscription(id);
    } catch {
      // 删除失败不影响前端移除记录
    }
  }
  return Response.json({ ok: true });
}
