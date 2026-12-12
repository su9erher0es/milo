# 觅络 Milo

采集资源站（苹果CMS）接口 → 自定义分类菜单 → 生成影视仓 / TVBox 订阅的本地 Web 应用。

- 站点与分类配置保存在浏览器 localStorage，订阅定义保存在服务端数据目录的 `subscriptions.json`
- 纯本地运行，不依赖任何云端服务；订阅链接由本机生成，盒子按访问地址自动替换域名 / IP
- 支持 JSON / XML 两种采集接口、分类改名 / 排序 / 隐藏 / 合并、分类体检、jar 自定义、配置备份与恢复

## 环境要求

- Node.js >= 22.5（推荐 22 LTS 或 24）
- npm（随 Node 一起安装）

## 本地开发

```bash
npm install
npm run dev          # 默认 http://0.0.0.0:3000
```

Windows 也可以直接双击 `dev.cmd`。

## 生产模式（本机 / Ubuntu）

```bash
npm ci
npm run build
npm start            # 或 ./start.sh
```

Windows 可以直接双击 `start.cmd`（没有构建产物时会自动先构建）。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 监听地址；改成 `127.0.0.1` 则只允许本机访问 |
| `PORT` | `3000` | 监听端口 |
| `MILO_DATA_DIR` | 项目内 `data/` | 订阅定义等数据的存放目录，启动时自动创建 |
| `MILO_ACCESS_PASSWORD` | 空 | 访问口令；留空不鉴权，配置后页面需登录、管理接口需会话 |
| `MILO_TRUSTED_PROXY_CIDRS` | 空 | 可信反代网段（逗号分隔 CIDR）。留空时不采信 `X-Forwarded-For`，登录限流按单一桶聚合，防止伪造该头绕过 |
| `MILO_BLOCK_PRIVATE_TARGETS` | 空（关闭） | 设为 `1`/`true` 时，`/api/proxy` 拦截内网/回环/链路本地目标（含解析到这些网段的域名，以及重定向跳转到的目标），公网部署用于防 SSRF；内网/NAS 采集场景保持关闭 |
| `MILO_DEV_ORIGINS` | 空 | 仅开发模式：额外允许的访问来源（逗号分隔），一般不需要 |

优先级：系统环境变量 > `.env.local` > `.env`。可复制 `.env.example` 为 `.env` 后修改：

```bash
cp .env.example .env
```

## Docker 部署（Ubuntu）

仓库自带 `Dockerfile`、`.dockerignore`、`docker-compose.yml`。镜像里已包含生产构建产物与依赖，服务器上不需要安装 Node.js。容器内固定监听 3000、数据目录为 `/data`。

### 1. 安装 Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"    # 重新登录后生效
docker version
```

如果 `docker build` 拉取基础镜像很慢或超时（国内网络常见），先给 Docker 配置镜像加速，再重启服务：

```bash
sudo tee /etc/docker/daemon.json >/dev/null <<'EOF'
{ "registry-mirrors": ["https://<你的加速器地址>"] }
EOF
sudo systemctl restart docker
```

### 2. 准备代码与配置

```bash
sudo mkdir -p /opt/milo
sudo chown "$USER":"$USER" /opt/milo
# 把项目复制到 /opt/milo（git clone 或 rsync 均可）
cd /opt/milo
cp .env.example .env
nano .env      # 至少设置 MILO_ACCESS_PASSWORD
```

说明：

- 宿主机端口取 `.env` 里的 `PORT`（默认 3000，映射到容器内 3000）。
- `.env` 里的 `MILO_DATA_DIR` 在容器里不生效，容器内固定 `/data`，由卷挂载提供。
- `HOST` 同样固定为 `0.0.0.0`（容器内必须如此，对外暴露与否由端口映射与防火墙决定）。

### 3. 构建并启动

```bash
docker compose up -d --build
docker compose ps          # STATUS 出现 (healthy) 表示自检通过
docker compose logs -f
```

浏览器打开 `http://<服务器IP>:3000`，能加载工作台即部署成功。镜像自带 `HEALTHCHECK`，会定时请求公开接口 `/api/auth/status`。

### 4. 数据与备份

默认用命名卷 `milo_milo-data` 保存 `subscriptions.json` 与 `auth-sessions.json`：

```bash
docker volume inspect milo_milo-data --format '{{ .Mountpoint }}'

# 备份
docker run --rm -v milo_milo-data:/data -v "$PWD":/backup alpine \
  tar -czf /backup/milo-data-$(date +%F).tar.gz -C /data .
```

想直接在宿主机目录里看到这些文件，把 `docker-compose.yml` 的卷改成绑定挂载（容器以 uid 1000 的 `node` 用户运行，目录属主必须匹配）：

```yaml
    volumes:
      - ./data:/data
```

```bash
mkdir -p ./data && sudo chown 1000:1000 ./data
```

### 5. 反向代理

通过端口映射访问时，容器内看到的客户端地址是 Docker 网关（默认 `172.17.0.1`），不是 `127.0.0.1`。

- 直接用 `http://<服务器IP>:3000` 访问：无需额外配置，`MILO_TRUSTED_PROXY_CIDRS` 留空即可。
- 用 Nginx / Caddy 做 HTTPS 反代：把 `ports` 改成 `"127.0.0.1:3000:3000"` 只监听本机，并按需把 Docker 桥接网段填进 `MILO_TRUSTED_PROXY_CIDRS`（例如 `172.16.0.0/12`），否则登录限流会把所有来源聚合成同一个桶（功能正常，只是限流粒度变粗）。

### 6. 更新与停止

```bash
cd /opt/milo
git pull                     # 或重新同步代码
docker compose up -d --build # 重新构建并平滑替换容器

docker compose stop          # 停止（保留容器与数据卷）
docker compose down          # 删除容器（命名卷不会被删除）
```

### 7. 用已发布的镜像部署（服务器上不需要源码）

镜像已发布到 Docker Hub：`su9erher0es/milo:latest`（linux/amd64，约 390MB）。

```bash
docker pull su9erher0es/milo:latest

docker run -d --name milo --restart unless-stopped \
  -p 3000:3000 \
  -e MILO_ACCESS_PASSWORD=你的口令 \
  -v milo-data:/data \
  su9erher0es/milo:latest
```

或者只把 `docker-compose.prod.yml` 和 `.env` 拷到服务器：

```bash
docker compose -f docker-compose.prod.yml up -d
```

更新镜像：

```bash
docker pull su9erher0es/milo:latest
docker compose -f docker-compose.prod.yml up -d
```

容器只跑 Next 的 standalone 产物（`node server.js`），只带追踪到的最小依赖，不会执行 `next dev` 或构建；本机 `npm start`（`scripts/serve.mjs` + `next start`）不受影响。

## Ubuntu 部署（直接跑 Node）

以下步骤以 Ubuntu 22.04 / 24.04 为例，假设部署到 `/opt/milo`。**已用 Docker 部署可跳过本节。**

### 1. 安装 Node.js

```bash
sudo apt update
sudo apt install -y curl ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v        # 需要 >= v22.5
npm -v
```

### 2. 部署代码并构建

```bash
sudo mkdir -p /opt/milo
sudo chown "$USER":"$USER" /opt/milo
# 把项目文件复制到 /opt/milo（git clone 或 rsync 均可）
cd /opt/milo

npm ci
cp .env.example .env
# 需要改端口 / 数据目录时编辑 .env
npm run build
```

### 3. 启动

```bash
chmod +x start.sh
./start.sh
```

默认监听 `0.0.0.0:3000`。`start.sh` 会读取 `.env`，自动创建数据目录，缺少构建产物时先执行构建。

### 4. 用 systemd 常驻

创建 `/etc/systemd/system/milo.service`：

```ini
[Unit]
Description=Milo (觅络) subscription service
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=milo
WorkingDirectory=/opt/milo
Environment=NODE_ENV=production
# 端口 / 数据目录 / 访问口令都写在 .env 里（可选，文件不存在时用默认值）
EnvironmentFile=-/opt/milo/.env
ExecStart=/usr/bin/node /opt/milo/scripts/serve.mjs start
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

```bash
sudo useradd -r -s /usr/sbin/nologin milo || true
sudo chown -R milo:milo /opt/milo
sudo systemctl daemon-reload
sudo systemctl enable --now milo
sudo systemctl status milo
journalctl -u milo -f      # 查看日志
```

改了 `.env` 或代码后：

```bash
cd /opt/milo
npm ci && npm run build
sudo systemctl restart milo
```

### 5. 防火墙放行 3000

```bash
sudo ufw allow 3000/tcp
sudo ufw status
```

用云服务器时，还需要在云厂商控制台的安全组里放行 TCP 3000。

如果前面有 HTTPS 反向代理，只需放行 80 / 443，并把 `HOST` 改成 `127.0.0.1`，不要直接暴露 3000。

验证：浏览器打开 `http://<服务器IP>:3000`，能加载工作台即部署成功；电视盒子与服务器需网络互通。配置了口令时，会先看到登录页。

### 6. 数据目录备份与迁移

需要备份的内容只有数据目录（默认 `/opt/milo/data`）：

```bash
# 备份
sudo systemctl stop milo
tar -czf milo-data-$(date +%F).tar.gz -C /opt/milo data
sudo systemctl start milo

# 迁移到新机器：把压缩包拷过去后
sudo mkdir -p /opt/milo
tar -xzf milo-data-YYYY-MM-DD.tar.gz -C /opt/milo
sudo chown -R milo:milo /opt/milo/data
```

说明：

- 服务端数据只有 `subscriptions.json`（订阅定义）与 `auth-sessions.json`（登录会话登记），站点与分类配置在浏览器 localStorage；换浏览器 / 换电脑请在页面里「导出配置」，再在新机器「本地导入」。
- 页面里也提供「导出配置 / 本地导入 / 链接导入」，适合整体迁移或回滚。
- 订阅链接形如 `http://<地址>:3000/api/sub/<shortId>.json`，迁移后 shortId 不变，链接只需把域名 / IP 换成新地址。

### 注意事项

- 不要把本项目部署到 Vercel、Netlify 等 Serverless 平台：订阅写文件、服务端转发抓取都依赖常驻进程与可写磁盘，Serverless 的文件系统临时且只读，功能会失效。
- 局域网 IP 自动识别会跳过虚拟网卡（docker / 网桥 / VPN 等）。如果服务器有多张网卡或识别不到，请直接用正确的局域网 IP 打开 Milo，再复制订阅链接；页面会给出提示。
- 项目内 `public/spider.jar` 会随服务一起提供，订阅默认指向 `http://<地址>:3000/spider.jar`；替换该文件后需在订阅卡片点「更新」。

## 访问口令与公网部署

配置 `MILO_ACCESS_PASSWORD`（写进 `.env` 或系统环境变量）后启用访问保护；留空时保持原来的无鉴权行为。改口令会让所有旧会话立即失效（会话签名由口令派生）。

- 登录：未登录访问页面会跳到 `/login`，输入口令后写入 7 天有效的 HttpOnly 会话 Cookie（`SameSite=Lax`，HTTPS 下带 `Secure`）；工作台和帮助页右上角都有「退出」。
- 防暴力：同一来源 10 分钟内连续失败 5 次会锁定 1 分钟，失败响应逐次延迟；错误提示统一为「口令不正确」，不透露口令是否配置。
- 建议在 `.env` 中使用高强度随机口令，并把 `.env` 权限设为 `chmod 600`。

受保护的路径（未登录时页面 307 跳登录，接口返回 401）：

| 路径 | 说明 |
| --- | --- |
| `/`、`/help` | 工作台与帮助页 |
| `/api/proxy` | 抓取转发通道 |
| `/api/maccms` | 订阅转发与分类规则改写 |
| `/api/network` | 局域网 IP 检测 |
| `GET /api/sub`、`POST /api/sub` | 订阅列表、创建 / 更新 |
| `DELETE /api/sub/<id>` | 删除订阅 |
| 备份导入 | 页面内「本地导入 / 链接导入」会调用上述受保护接口 |

保持公开（影视仓 / 盒子无法登录）：

| 路径 | 说明 |
| --- | --- |
| `GET /api/sub/<id>.json` | 订阅读取，播放器直接拉取 |
| `/spider.jar` | 播放器 jar |
| `/login`、`/api/auth/login`、`/api/auth/logout`、`/api/auth/status` | 登录、退出与状态 |
| `/favicon.ico`、`/icon*.png`、`/icon.svg`、`/apple-touch-icon.png` | 页面图标 |

公网部署注意：

- 务必用 Nginx / Caddy 等做 HTTPS 反向代理，并转发 `X-Forwarded-Proto`，否则会话 Cookie 不会带 `Secure`：

```nginx
server {
  listen 443 ssl;
  server_name milo.example.com;

  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
  }
}
```

- 不要把 3000 直接暴露到公网：反向代理场景下只放行 80 / 443，并设置 `HOST=127.0.0.1`。
- 订阅链接本身就是凭证：拿到链接即可读取订阅，请像口令一样保密，不要发到公开群组；泄露后删除该订阅并重新生成。

## 目录结构

```text
app/                 Next.js App Router 页面与 API
  api/maccms/        苹果CMS 转发与分类规则改写（含合并分类并行取数）
  api/proxy/         抓取转发通道（中文错误、超时重试）
  api/sub/[id]/      订阅 JSON 输出（按请求地址替换占位符）
  api/network/       本机局域网 IP 检测
  api/auth/          登录、退出与会话状态
  login/             访问口令登录页
  help/              帮助页（读取 lib/adapters 下的 README）
components/          工作台界面组件
lib/                 数据模型、存储、订阅生成、备份、适配器、鉴权
data/                默认数据目录（订阅定义，已被 .gitignore 忽略）
public/              图标与 spider.jar
proxy.ts             全局请求代理：按 MILO_ACCESS_PASSWORD 做访问控制
scripts/serve.mjs    跨平台启动器（读取 .env、决定 HOST / PORT / 数据目录）
start.sh             生产模式启动脚本（Linux / macOS）
start.cmd dev.cmd    Windows 启动脚本
Dockerfile           生产镜像（多阶段构建）
docker-compose.yml   容器编排（端口 / 口令 / 数据卷）
docker-compose.prod.yml  用 Docker Hub 发布镜像部署（服务器无源码）
.dockerignore        构建上下文忽略项
```
