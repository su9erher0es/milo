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

export async function removeStoredSubscription(id: string): Promise<void> {
  try {
    await fetch(`/api/sub/${id}`, { method: "DELETE" });
  } catch {
    // 本机文件清理失败不影响界面操作
  }
}
