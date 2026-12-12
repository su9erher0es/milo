#!/usr/bin/env node
/**
 * 觅络 Milo 跨平台启动器（无第三方依赖）。
 *
 * 职责：
 *  1. 读取 .env / .env.local（系统环境变量优先，不会被文件覆盖）；
 *  2. 决定 HOST / PORT / MILO_DATA_DIR，并确保数据目录存在；
 *  3. 用当前 node 直接调用 Next CLI 入口，规避 Windows 下 .cmd / PowerShell 执行策略问题；
 *  4. 透传 stdio、信号与退出码。
 *
 * 用法：node scripts/serve.mjs dev | node scripts/serve.mjs start
 */
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mode = process.argv[2] === "start" ? "start" : "dev";
const extraArgs = process.argv.slice(3);

/** 解析单行 KEY=VALUE，去掉行内注释、首尾空白与成对引号 */
function parseEnvLine(line) {
  let text = line.trim();
  if (!text || text.startsWith("#")) return null;
  // 兼容 .env 里偶尔出现的 export KEY=VALUE
  if (text.startsWith("export ")) text = text.slice(7).trim();
  const eq = text.indexOf("=");
  if (eq === -1) return null;
  const key = text.slice(0, eq).trim();
  if (!key) return null;
  let value = text.slice(eq + 1).trim();
  // 去掉成对的单/双引号（双引号内支持简单转义）
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  if (value.startsWith('"')) value = value.replace(/\\n/g, "\n").replace(/\\"/g, '"');
  return [key, value];
}

/** 依次加载 .env、.env.local；已存在的 process.env 优先 */
function loadEnvFiles() {
  for (const name of [".env", ".env.local"]) {
    const file = path.join(projectRoot, name);
    if (!existsSync(file)) continue;
    let lines;
    try {
      lines = readFileSync(file, "utf8").split(/\r?\n/);
    } catch {
      continue;
    }
    for (const line of lines) {
      const parsed = parseEnvLine(line);
      if (!parsed) continue;
      const [key, value] = parsed;
      if (process.env[key] === undefined) process.env[key] = value;
    }
  }
}

loadEnvFiles();

const HOST = (process.env.HOST || "0.0.0.0").trim() || "0.0.0.0";
const PORT = String(process.env.PORT || "3000").trim() || "3000";
const dataDir = path.resolve(projectRoot, (process.env.MILO_DATA_DIR || "./data").trim() || "./data");
process.env.MILO_DATA_DIR = dataDir;
mkdirSync(dataDir, { recursive: true });

const nextBin = path.join(projectRoot, "node_modules", "next", "dist", "bin", "next");
if (!existsSync(nextBin)) {
  console.error("[milo] 未找到 Next CLI（node_modules/next）。请先在项目根目录执行 npm install / npm ci。");
  process.exit(1);
}

if (mode === "start" && !existsSync(path.join(projectRoot, ".next", "BUILD_ID"))) {
  console.error("[milo] 生产模式缺少构建产物 .next/BUILD_ID，请先执行 npm run build。");
  process.exit(1);
}

console.log(
  `[milo] ${mode === "dev" ? "开发" : "生产"}模式启动：http://${HOST}:${PORT}  数据目录：${dataDir}`,
);

const child = spawn(process.execPath, [nextBin, mode, "-H", HOST, "-p", PORT, ...extraArgs], {
  cwd: projectRoot,
  env: process.env,
  stdio: "inherit",
});

const forward = (signal) => {
  if (!child.killed) child.kill(signal);
};
process.on("SIGINT", () => forward("SIGINT"));
process.on("SIGTERM", () => forward("SIGTERM"));

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
child.on("error", (err) => {
  console.error("[milo] 启动 Next 失败：", err);
  process.exit(1);
});
