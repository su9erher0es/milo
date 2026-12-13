# 觅络 Milo 生产镜像
# 构建：docker build -t milo .
# 运行：docker run -d -p 3000:3000 -e MILO_ACCESS_PASSWORD=xxx -v milo-data:/data milo
#
# 运行阶段采用 Next.js 的输出文件追踪（next.config.ts 里 output: "standalone"）：
# 只带 server.js 与追踪到的最小依赖，不安装完整 node_modules，镜像因此小很多。
# 本机的 npm start（scripts/serve.mjs + next start）不受影响。
#
# 容器以 root 启动，由 docker-entrypoint.sh 修正 /data 属主后降权到 node 运行，
# 因此绑定挂载宿主机目录时不需要预先 sudo mkdir / sudo chown。

# ---- 1. 安装全部依赖（构建期需要 typescript / tailwind）----
FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# ---- 2. 构建 ----
FROM node:22-bookworm-slim AS builder
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 \
    MILO_STANDALONE=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

# ---- 3. 运行 ----
FROM node:22-bookworm-slim AS runner
WORKDIR /app
# 容器内固定 3000 与 /data，宿主机端口 / 数据目录由 docker run / compose 映射
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    MILO_DATA_DIR=/data \
    HOME=/home/node

# standalone 自带 server.js 与最小 node_modules；
# static 与 public 需要手动放到约定位置，server.js 才会提供静态资源
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public

# 数据目录（订阅定义 / 登录会话），命名卷首次创建时会继承这里的属主。
# 绑定挂载时宿主机目录可能属于 root，实际属主由入口脚本在启动时修正。
RUN mkdir -p /data && chown node:node /data

# 入口脚本：以 root 修正 /data 属主，再降权到 node 执行 CMD。
# 不设 USER node，否则脚本拿不到改属主的权限；实际运行身份仍是 node。
# HOME 已在上面固定为 /home/node：setpriv 只改 uid，不会像 runuser 那样重设 HOME。
COPY --chown=root:root docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# 顺带去掉 CRLF：仓库没有 .gitattributes，Windows 上克隆后 autocrlf 可能把脚本换成 CRLF，
# 带 CR 的 shebang 会让容器直接报 "not found"
RUN chmod 0755 /usr/local/bin/docker-entrypoint.sh \
    && sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh

EXPOSE 3000
VOLUME ["/data"]

# /api/auth/status 是公开接口，容器内自检不依赖口令
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/auth/status').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["node", "server.js"]
