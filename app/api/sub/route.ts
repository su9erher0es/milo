import { listSubscriptions, putSubscription } from "@/lib/sub-store";

type Body = {
  id?: unknown;
  name?: unknown;
  json?: unknown;
};

/** 列出服务端数据目录里已保存的订阅定义，用于备份恢复后清理多余记录、界面展示服务端订阅 */
export async function GET() {
  try {
    return Response.json({ items: await listSubscriptions() });
  } catch (error) {
    return Response.json(
      { error: `读取失败：${error instanceof Error ? error.message : String(error)}` },
      { status: 500 },
    );
  }
}

/** 保存一份订阅定义到服务端数据目录的 data/subscriptions.json，返回订阅链接末段 */
export async function POST(request: Request) {
  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return Response.json({ error: "请求格式错误" }, { status: 400 });
  }

  const name = typeof body.name === "string" ? body.name.trim().slice(0, 100) : "";
  const json = typeof body.json === "string" ? body.json : "";
  const id = typeof body.id === "string" ? body.id : undefined;

  if (!name || !json) return Response.json({ error: "缺少订阅名称或内容" }, { status: 400 });
  if (json.length > 1024 * 1024) return Response.json({ error: "订阅内容过大" }, { status: 413 });

  try {
    JSON.parse(json);
  } catch {
    return Response.json({ error: "订阅内容不是合法 JSON" }, { status: 400 });
  }

  try {
    const savedId = await putSubscription({ id, name, json });
    return Response.json({ id: savedId });
  } catch (error) {
    return Response.json(
      { error: `保存失败：${error instanceof Error ? error.message : String(error)}` },
      { status: 500 },
    );
  }
}
