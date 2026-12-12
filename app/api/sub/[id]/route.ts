import { ORIGIN_TOKEN } from "@/lib/sub";
import { deleteSubscription, getSubscription, type StoredSubscription } from "@/lib/sub-store";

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
