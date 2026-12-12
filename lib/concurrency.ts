/**
 * 带并发上限的 map：最多同时运行 limit 个任务，其余排队，
 * 保持返回结果与输入顺序一致。纯函数实现，服务端与浏览器均可使用，不依赖第三方库。
 *
 * 用于虚拟分类等扇出场景，避免一次性对目标站点发起大量并发请求，
 * 触发对端限流或耗尽本机连接资源。
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const concurrency = Math.max(1, Math.min(limit, items.length || 1));
  const results = new Array<R>(items.length);
  let cursor = 0;

  const run = async () => {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => run()));
  return results;
}
