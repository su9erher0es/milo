import path from "node:path";

/**
 * 服务端数据目录：默认项目内 data/，可用 MILO_DATA_DIR 覆盖。
 * 相对路径按启动时的工作目录解析，方便容器 / systemd 里挂载外部磁盘。
 */
export function dataDir(): string {
  const configured = (process.env.MILO_DATA_DIR ?? "").trim();
  return configured ? path.resolve(configured) : path.join(process.cwd(), "data");
}

/** 订阅定义文件路径（data/subscriptions.json） */
export function subscriptionsFile(): string {
  return path.join(dataDir(), "subscriptions.json");
}
