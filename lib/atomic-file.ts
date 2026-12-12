import { promises as fs } from "node:fs";
import { randomBytes } from "node:crypto";

/**
 * 原子写文件：先写入带唯一后缀的临时文件，再 rename 替换目标。
 * 临时名包含 pid 与随机串，避免多个并发写（或多进程）争抢同一个 .tmp；
 * rename 在同卷下是原子操作，读方要么看到旧文件、要么看到完整新文件，不会读到截断内容。
 */
export async function atomicWriteFile(target: string, content: string): Promise<void> {
  const tmp = `${target}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  await fs.writeFile(tmp, content, "utf8");
  try {
    await fs.rename(tmp, target);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

/**
 * 进程内互斥队列：把同一资源的「读-改-写」串行化为临界区，
 * 解决单实例下多个请求并发更新同一 JSON 文件时的丢失更新问题。
 */
export function createMutex(): <T>(fn: () => Promise<T>) => Promise<T> {
  let tail: Promise<unknown> = Promise.resolve();
  return <T>(fn: () => Promise<T>): Promise<T> => {
    // tail 由 Promise.resolve() 或 run.catch() 产生，永远不会 reject，
    // 因此不需要失败回调；用箭头函数包一层避免把上一个任务的返回值透传给 fn
    const run = tail.then(() => fn());
    // 队列自身不能被单次失败打断
    tail = run.catch(() => undefined);
    return run;
  };
}
