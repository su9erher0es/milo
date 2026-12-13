#!/bin/sh
# 觅络 Milo 容器入口
#
# 以 root 启动时（docker run / docker compose 的默认用户）：
#   1. 确保数据目录存在；
#   2. 把数据目录属主改成 node:node，绑定挂载的宿主机目录因此不需要手动
#      sudo mkdir / sudo chown；
#   3. 用 setpriv 降权到 node 再 exec 真正的命令（默认 node server.js）。
# 非 root 启动（例如显式 --user 1000:1000）时不做修正，直接 exec。
#
# 两条路径都以 exec 结束：server.js 直接成为容器内 PID 1，docker stop 的
# SIGTERM 原样送达进程，不依赖超时强杀。

set -eu

if [ "$(id -u)" -ne 0 ]; then
  exec "$@"
fi

DATA_DIR="${MILO_DATA_DIR:-/data}"
mkdir -p "$DATA_DIR"
# -R 用于顺带修正上一次以 root 运行时留下的文件
chown -R node:node "$DATA_DIR"

# Debian bookworm 自带 util-linux，setpriv 在 /usr/bin/setpriv；
# 万一被精简掉，退回同包的 runuser（以 root 运行时 /usr/sbin 在 PATH 内）。
if command -v setpriv >/dev/null 2>&1; then
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi

exec runuser -u node -- "$@"
