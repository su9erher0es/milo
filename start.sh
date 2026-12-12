#!/usr/bin/env bash
# 觅络 Milo 生产模式启动脚本（Linux / macOS）
# 用法：./start.sh   环境变量：HOST / PORT / MILO_DATA_DIR，可写进 .env
set -euo pipefail

cd "$(dirname "$0")"

# 默认值与 Windows 的 start.cmd、npm scripts 保持一致
export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-3000}"
export MILO_DATA_DIR="${MILO_DATA_DIR:-$PWD/data}"

if [ ! -d node_modules/next ]; then
  echo "[milo] 未安装依赖，先执行 npm ci ..."
  npm ci
fi

if [ ! -f .next/BUILD_ID ]; then
  echo "[milo] 未检测到构建产物，先执行 npm run build ..."
  npm run build
fi

mkdir -p "$MILO_DATA_DIR"
echo "[milo] 生产模式启动：http://${HOST}:${PORT}  数据目录：${MILO_DATA_DIR}"
exec node scripts/serve.mjs start
