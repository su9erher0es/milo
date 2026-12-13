import os from "node:os";
import type { NextConfig } from "next";

/** 本机当前局域网 IPv4：开发时用 IP 打开页面不会被 Next 的来源检查拦成白屏 */
function lanAddresses(): string[] {
  const result: string[] = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const item of list ?? []) {
      if (String(item.family) !== "IPv4" || item.internal) continue;
      if (item.address.startsWith("169.254.")) continue;
      result.push(item.address);
    }
  }
  return result;
}

/** 额外允许的开发来源，可用逗号分隔的 MILO_DEV_ORIGINS 覆盖 */
const extraOrigins = (process.env.MILO_DEV_ORIGINS ?? "")
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 关闭开发模式左下角的 Next.js 悬浮标（Next 16 的写法：devIndicators: false）
  devIndicators: false,
  // Docker 构建时由 Dockerfile 设置 MILO_STANDALONE=1，额外产出 .next/standalone
  // （自带 server.js 与追踪到的最小依赖），运行阶段不必塞完整 node_modules。
  // 本机 npm run build / npm start 保持普通输出，避免 next start 因 standalone 配置告警。
  output: process.env.MILO_STANDALONE === "1" ? "standalone" : undefined,
  // 帮助页在运行期用 fs 读取项目根目录的 README.md（文档唯一来源），
  // 这类非 import 的文件不会被自动追踪，需要显式声明才会进 standalone。
  outputFileTracingIncludes: {
    "/help": ["./README.md"],
  },
  // 开发服务器默认只允许 localhost 来源，用局域网 IP 打开时会被拦截成白屏。
  // 这里在启动时读取本机网卡地址，Windows / Linux 都适用，无需硬编码 IP。
  allowedDevOrigins: [...new Set(["localhost", "127.0.0.1", "0.0.0.0", "*.local", ...lanAddresses(), ...extraOrigins])],
};

export default nextConfig;
