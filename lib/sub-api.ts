export async function saveStoredSubscription(input: {
  id?: string;
  name: string;
  json: string;
}): Promise<{ id: string }> {
  const response = await fetch("/api/sub", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(input),
  });

  let data: { id?: string; error?: string } = {};
  try {
    data = (await response.json()) as { id?: string; error?: string };
  } catch {
    // 响应不是 JSON 时按状态码报错
  }

  if (!response.ok || !data.id) {
    throw new Error(data.error || `保存订阅失败（HTTP ${response.status}）`);
  }
  return { id: data.id };
}

export type StoredSubscriptionSummary = {
  id: string;
  name: string;
  updatedAt: number;
  /** 订阅 payload 里的站点数量 */
  siteCount: number;
};

/** 读取服务端数据目录里的全部订阅，不依赖浏览器 localStorage */
export async function listStoredSubscriptions(): Promise<StoredSubscriptionSummary[]> {
  const response = await fetch("/api/sub");

  let data: { items?: unknown; error?: string } = {};
  try {
    data = (await response.json()) as { items?: unknown; error?: string };
  } catch {
    // 响应不是 JSON 时按状态码报错
  }

  if (!response.ok) {
    throw new Error(data.error || `读取订阅失败（HTTP ${response.status}）`);
  }

  const items = Array.isArray(data.items) ? (data.items as Partial<StoredSubscriptionSummary>[]) : [];
  return items
    .filter((item): item is Partial<StoredSubscriptionSummary> & { id: string } =>
      typeof item?.id === "string" && item.id !== "",
    )
    .map((item) => ({
      id: item.id,
      name: typeof item.name === "string" && item.name ? item.name : item.id,
      updatedAt: typeof item.updatedAt === "number" ? item.updatedAt : 0,
      siteCount: typeof item.siteCount === "number" ? item.siteCount : 0,
    }));
}

/** 修改服务端订阅名称：服务端会同步改写定义与 payload，链接与站点不变 */
export async function renameStoredSubscription(
  id: string,
  name: string,
): Promise<{ name: string; updatedAt: number }> {
  const response = await fetch(`/api/sub/${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name }),
  });

  let data: { item?: { name?: string; updatedAt?: number }; error?: string } = {};
  try {
    data = (await response.json()) as { item?: { name?: string; updatedAt?: number }; error?: string };
  } catch {
    // 响应不是 JSON 时按状态码报错
  }

  if (!response.ok || !data.item) {
    throw new Error(data.error || `改名失败（HTTP ${response.status}）`);
  }

  return {
    name: typeof data.item.name === "string" && data.item.name ? data.item.name : name,
    updatedAt: typeof data.item.updatedAt === "number" ? data.item.updatedAt : Date.now(),
  };
}

export async function removeStoredSubscription(id: string): Promise<void> {
  try {
    await fetch(`/api/sub/${id}`, { method: "DELETE" });
  } catch {
    // 本机文件清理失败不影响界面操作
  }
}
