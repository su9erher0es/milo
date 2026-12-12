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
  // 开发服务器默认只允许 localhost 来源，用局域网 IP 打开时会被拦截成白屏。
  // 这里在启动时读取本机网卡地址，Windows / Linux 都适用，无需硬编码 IP。
  allowedDevOrigins: [...new Set(["localhost", "127.0.0.1", "0.0.0.0", "*.local", ...lanAddresses(), ...extraOrigins])],
};

export default nextConfig;
