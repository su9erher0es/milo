# 觅络 Milo

采集资源站（苹果CMS）接口 → 自定义分类菜单 → 生成影视仓 / TVBox 订阅的本地 Web 应用。

- 站点与分类配置保存在浏览器 localStorage，订阅定义保存在服务端数据目录的 `subscriptions.json`
- 纯本地运行，不依赖任何云端服务；订阅链接由本机生成，盒子按访问地址自动替换域名 / IP
- 支持 JSON / XML 两种采集接口，分类改名 / 排序 / 隐藏、分类体检、隐藏空分类、jar 自定义、配置备份与恢复
- 支持访问口令（环境变量或首页开关）、登录会话与退出，适合放到局域网或公网服务器

本 README 是项目唯一的文档来源：站内 `/help` 页面会在运行期直接读取并渲染本文件，更新说明也写在这里，不再另外维护帮助文档或 CHANGELOG。修改本文件后刷新 `/help` 即可看到最新内容。

## 目录

1. [项目简介](#项目简介)
2. [快速开始](#快速开始)
3. [使用说明](#使用说明)
4. [配置项](#配置项)
5. [部署](#部署)
6. [苹果CMS 兼容性](#苹果cms-兼容性)
7. [常见问题](#常见问题)
8. [数据与备份](#数据与备份)
9. [更新说明](#更新说明)
10. [目录结构](#目录结构)

## 项目简介

Milo 解决的是「资源站分类太乱，播放器里不好用」的问题：

1. 添加一个或多个苹果CMS 资源站；
2. 抓取站点的分类列表；
3. 按自己的习惯改名、排序、隐藏；
4. 生成一条订阅链接，填进影视仓 / TVBox。

播放器请求订阅链接时，Milo 会按当前请求的域名 / IP 生成站点地址，并把分类规则应用到资源站的返回结果上；列表、详情、搜索等请求由 Milo 转发并改写。

所有配置只保存在你自己运行的环境里：

- 浏览器端：站点、分类、订阅列表（含短 id 映射）、界面设置（含自定义 jar 地址）
- 服务端：订阅定义与内容、登录会话、界面设置的访问口令哈希

## 快速开始

### 环境要求

- Node.js >= 22.5（推荐 22 LTS 或 24）
- npm（随 Node 一起安装）
- 能访问目标资源站的网络

### 安装与开发

```bash
npm install
npm run dev          # 默认 http://0.0.0.0:3000
```

Windows 也可以直接双击 `dev.cmd`。

### 生产模式

```bash
npm ci
npm run build
npm start            # 或 ./start.sh
```

Windows 可以直接双击 `start.cmd`（没有构建产物时会自动先构建）。

默认监听 `0.0.0.0:3000`，同局域网的电视盒子也能访问。只想本机使用时把 `HOST` 改成 `127.0.0.1`。端口、数据目录与访问口令都可以用环境变量调整，见[配置项](#配置项)。

### Docker 快速启动

```bash
docker build -t milo .
docker run -d --name milo --restart unless-stopped \
  -p 3000:3000 \
  -e MILO_ACCESS_PASSWORD=你的口令 \
  -v milo-data:/data \
  milo
```

更完整的 Docker / Ubuntu 部署步骤见[部署](#部署)。

## 使用说明

### 添加站点

在左侧「站点」区域点「添加」，填写：

- **API 地址**（必填）：资源站的采集接口，例如 `https://example.com/api.php/provide/vod/`
- **站点名称**：填入 API 后会自动识别域名，也可以手动修改
- **官网地址**（可选）：接口抓不到分类时，Milo 会尝试解析官网首页菜单

保存后站点出现在左侧列表。列表顺序就是订阅里的站点顺序，可以用 ↑ / ↓ 调整，也可以按住行尾的 ⠿ 拖动排序。

删除站点：选中站点后，在中间面板点「删除站点」并确认。删除会同时把它从所有订阅的站点列表中移除，但已生成的订阅文件不会自动重写，需要到对应订阅卡片点「更新」。

### 抓取分类与父子分类标识

选中站点后点「抓取分类」（已有分类时按钮显示「重新抓取分类」）。

抓取顺序：

1. 优先请求采集接口的分类列表（`ac=list&pg=1`，失败再试 `ac=list`）；
2. 接口没有返回可用分类时，退回解析官网首页菜单；
3. 个别站点由内置适配器提供专用地址与解析规则（说明见 `lib/adapters/<站点>/README.md`）。

分类列表上方会显示抓取来源（接口 / 首页菜单解析）与抓取时间；失败时会显示中文原因，例如域名解析失败、连接超时、接口没有返回分类。

分类行名称旁的小徽章表示层级，依据接口返回的 `type_pid`：

- **父分类**：`type_pid = 0`，表示顶级分类
- **子 · 父分类名**：`type_pid` 指向本次列表里的某个分类
- **无法识别**：站点没有提供 `type_pid`，或指向的分类不在本次列表里

Milo 不猜测层级关系，也不会为了「让父分类有数据」而合并子分类的数据。父分类本身没有直属视频时，播放器里显示为空是正常现象，建议直接使用子分类，或隐藏父分类。

> XML 站点的官方 `<ty>` 只有 `id`，通常无法表达 `type_pid`，因此 XML 站点的分类多显示为「无法识别」。

修改 API 地址后点「保存修改」，Milo 会按新地址重新抓取分类。站点名称、官网地址的修改也会一起保存。

### 改名、排序与隐藏

分类列表每一行包含：显示开关、分类名与层级徽章、改名输入框、检测按钮、上移 / 下移、拖动手柄。

- **改名**：在「改名（留空用原名）」输入框填写新名字；留空表示使用接口原名
- **隐藏**：关闭该行的「显示」开关，分类不会出现在订阅里
- **排序**：用 ↑ / ↓ 逐行移动，或按住行尾的 ⠿ 拖动；也可以直接抓住分类行拖动
- **分类全选 / 取消分类全选**：一次打开或关闭所有分类的显示
- **还原排序**：只按接口原始顺序重排，保留改名与隐藏状态
- **还原全部**：把改名、隐藏与排序全部还原成接口原始分类，操作前会二次确认

顶部统计会显示分类总数与当前显示数量。隐藏的分类在订阅里不会出现，但配置仍保留，随时可以重新打开。

### 一键检测与隐藏空分类

单个检测：每一行的检测按钮会请求该分类第一页列表，显示「正常 N 条 · Xms」「无数据 · Xms」或失败原因。检测结果只用于排查，不会写入站点配置。

一键检测：工具栏的「一键检测」会并发 3 个请求逐个检测全部分类，避免把站点打挂。检测过程中顶部显示进度，可以点「停止检测」中途停止；切换站点会中止后续检测，结果不会写到新站点上。

隐藏空分类：点「隐藏空分类」会先跑一遍全量检测，只隐藏「检测成功且第一页没有数据」的分类：

- 已经手动隐藏的分类保持原状
- 检测失败（网络错误、接口异常）的分类不会被隐藏
- 中途停止、切换站点或重新抓取分类时不会写入配置
- 隐藏后按钮变成「显示空分类」，只恢复这一次自动隐藏的分类，手动隐藏的分类不受影响

### 生成与更新订阅

在右侧「新建订阅」区域：

1. 填写订阅名称（默认按当前时间生成，可改）
2. 勾选要包含的站点（可多选；选中站点会自动加入勾选）
3. 点「生成订阅」

生成成功后，订阅卡片会显示一条链接，形如：

```text
http://192.168.1.10:3000/api/sub/ab12cd34.json
```

点「复制」把链接粘贴到播放器。

修改站点或分类后，订阅文件不会自动变化。到对应订阅卡片点「更新」，Milo 会把最新配置写入同一条链接，链接地址保持不变。

- 卡片出现「站点已变更」：站点的配置修改时间晚于订阅最后同步时间
- 卡片出现「需更新（格式升级）」：订阅 JSON 格式版本较旧
- 出现这两种提示时，点「更新」即可

卡片上的其他操作：「保存」保存订阅名称；「编辑站点」增减站点；「导出」下载当前订阅 JSON；「预览 JSON」展开查看订阅内容；「删除」删除订阅并让链接立即失效。

订阅链接使用本机生成的服务端短 id，形如 `/api/sub/<8位ID>.json`。旧版长链接已下线，卡片显示「旧链接失效」时，点「生成链接」即可。订阅链接本身就是凭证：拿到链接即可读取订阅，请像口令一样保密。

自定义 jar：订阅默认使用本机 `public/spider.jar`，即 `http://<当前地址>/spider.jar`。展开「高级：自定义 jar 地址」可以填写绝对地址；留空使用本机 `/spider.jar`，填写后改用该地址，修改后需要对已生成的订阅点一次「更新」。

### 服务端订阅列表与订阅改名

页面加载时会读取服务端数据目录里的订阅列表，并与浏览器本地记录按短 id 合并，清空浏览器缓存后订阅列表仍然完整。

订阅卡片顶部的名称输入框可以直接编辑：点「保存」或按回车提交；已生成链接的订阅会同时更新服务端定义与订阅内容里的 `name`，链接与站点保持不变。如果本地已改名但同步服务端失败，界面会提示，点「更新」可再写入一次；空白名称不会覆盖已保存的名字。

只在服务端存在、浏览器里没有站点映射的订阅（例如清空浏览器缓存后），会以只读卡片显示在列表末尾，标记「站点映射缺失」：

- 可以改名、复制链接、删除
- 无法更新内容或编辑站点
- 导入包含该订阅的备份后才能恢复完整编辑能力

### 编辑订阅站点

在订阅卡片点「编辑站点」：

- 勾选 / 取消勾选站点，「全选」「清空」可批量操作
- 点「保存站点」写入

保存后会沿用原订阅链接，地址不变，只更新订阅内容。至少需要保留一个站点；已被删除的站点不会出现在勾选列表里。

### 影视仓端填写

1. 用局域网 IP 打开 Milo（不要用 `localhost` / `127.0.0.1`），这样复制到的链接盒子才能访问
2. 在订阅卡片点「复制」
3. 打开影视仓 / TVBox，进入「配置地址 / 订阅」相关设置，粘贴链接
4. 保存并切换配置，等待播放器拉取订阅

注意事项：

- 链接里的地址以页面上实际复制到的为准
- 订阅里的站点顺序与左侧站点列表一致；分类顺序、改名与隐藏状态与分类列表一致
- 播放器需要能访问 Milo 的地址与端口，且能访问资源站
- 如果 Milo 用 HTTPS 反向代理，证书需要被盒子信任
- 修改配置后记得在订阅卡片点「更新」

### 访问口令与退出

访问保护有两种开启方式，优先级从高到低：

1. **环境变量 `MILO_ACCESS_PASSWORD`**：适合已有部署。配置后首页「访问口令」卡片会显示「由环境变量控制」，开关与输入框为只读，界面设置不会覆盖它。
2. **首页「访问口令」卡片**：打开开关并设置新口令，保存后立即启用；关闭开关会清除已存口令，恢复为全站无需登录。

留空且未在界面启用时保持无鉴权行为。

登录与退出：

- 未登录访问工作台或帮助页会跳到 `/login`
- 输入口令后写入 7 天有效的 HttpOnly 会话 Cookie（`SameSite=Lax`，HTTPS 下带 `Secure`）
- 已启用口令且当前已登录时，工作台和帮助页右上角会显示「退出」按钮
- 未启用口令时不显示「退出」；登录页本身也不会显示
- 点「退出」会注销服务端会话并清除 Cookie，回到登录页

安全细节：

- 界面设置的口令只保存到数据目录的 `auth.json`，内容为 scrypt 带盐哈希与随机会话密钥，不含明文
- 它不写入 localStorage，也不进备份文件
- 修改或关闭口令会让所有旧会话立即失效（签名密钥轮换，同时清空服务端会话登记表）
- 同一来源 10 分钟内连续失败 5 次会锁定 1 分钟，失败响应逐次延迟
- 错误提示统一为「口令不正确」，不透露口令是否配置
- 建议使用高强度随机口令；用环境变量时把 `.env` 权限设为 `chmod 600`

启用口令后播放器怎么读分类：

- 订阅 JSON（`/api/sub/<id>.json`）、`/spider.jar` 与订阅里的采集转发（`/api/maccms?d=...`）保持公开，影视仓 / 盒子不需要也无法登录
- 采集转发只放行「已保存订阅里出现过的 `d` 参数」，其他 `d` 一律要登录：这样播放器能拿到分类，`/api/maccms` 也不会变成可转发任意地址的公开代理
- 播放器里填的是订阅链接，站点接口地址由订阅 JSON 下发，一般不需要手动改；如果用的是自己另存的旧 JSON，重新在页面「更新」订阅即可拿到当前配置

### 备份与恢复

右侧「备份与恢复」支持三种方式：

- **导出配置**：下载一份 JSON，包含站点、分类设置、订阅定义与 jar 设置
- **本地导入**：选择本地备份文件
- **链接导入**：填写备份 JSON 的链接，由本机转发下载

导入流程：

1. 校验文件格式与版本
2. 显示摘要（导出时间、站点数、分类数、订阅数、jar 设置）
3. 二次确认后，先自动下载一份当前配置作为「回滚备份」
4. 整体覆盖当前配置，并把订阅写回服务端

说明：导入是整体覆盖而不是合并；订阅链接在恢复后保持不变；恢复失败时可以点「退回导入前配置」；备份不包含访问口令（`auth.json`），换机器后需要重新设置或通过环境变量配置。

### 清除本地缓存

右侧「本地缓存」卡片的「清除本地缓存」只影响当前浏览器：

会被清除：

- 站点
- 分类
- 界面设置（如自定义 jar 地址）
- localStorage、sessionStorage、Cache Storage、Service Worker、IndexedDB 中属于 Milo 的数据

不会被清除：

- 服务端数据目录里的订阅定义与访问口令
- 已导出的备份文件
- 登录会话 Cookie

清除后页面会自动刷新。因为浏览器里已没有站点映射，服务端已有的订阅会以「站点映射缺失」的只读卡片显示；导入备份即可恢复编辑能力。

## 配置项

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 监听地址；改成 `127.0.0.1` 则只允许本机访问 |
| `PORT` | `3000` | 监听端口 |
| `MILO_DATA_DIR` | 项目内 `data/` | 订阅定义等数据的存放目录，启动时自动创建 |
| `MILO_ACCESS_PASSWORD` | 空 | 访问口令；留空不鉴权。配置后页面与 /api/proxy、订阅管理、网络信息、口令设置需要登录；订阅 JSON、`/spider.jar` 和订阅里已发布的 `/api/maccms` 采集转发保持公开，播放器才能读到分类。优先级高于界面设置 |
| `MILO_TRUSTED_PROXY_CIDRS` | 空 | 可信反代网段（逗号分隔 CIDR）。留空时不采信 `X-Forwarded-For`，登录限流按单一桶聚合，防止伪造该头绕过 |
| `MILO_BLOCK_PRIVATE_TARGETS` | 空（关闭） | 设为 `1`/`true` 时，`/api/proxy` 拦截内网/回环/链路本地目标（含解析到这些网段的域名，以及重定向跳转到的目标），公网部署用于防 SSRF；内网 / NAS 采集场景保持关闭 |
| `MILO_DEV_ORIGINS` | 空 | 仅开发模式：额外允许的访问来源（逗号分隔），一般不需要 |

优先级：系统环境变量 > `.env.local` > `.env`。可复制 `.env.example` 为 `.env` 后修改：

```bash
cp .env.example .env
```

## 部署

### Docker 部署（推荐）

仓库自带 `Dockerfile`、`docker-entrypoint.sh`、`.dockerignore`、`docker-compose.yml`。镜像里已包含生产构建产物与依赖，服务器上不需要安装 Node.js。容器内固定监听 3000、数据目录为 `/data`。容器以 root 启动，入口脚本修正 `/data` 属主后降权到 `node` 运行。

#### 1. 安装 Docker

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

#### 2. 准备代码与配置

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

#### 3. 构建并启动

```bash
docker compose up -d --build
docker compose ps          # STATUS 出现 (healthy) 表示自检通过
docker compose logs -f
```

浏览器打开 `http://<服务器IP>:3000`，能加载工作台即部署成功。镜像自带 `HEALTHCHECK`，会定时请求公开接口 `/api/auth/status`。

#### 4. 数据与备份

容器以 root 启动，入口脚本 `docker-entrypoint.sh` 会先 `mkdir -p /data`、把 `/data` 属主改成 `node:node`，再用 `setpriv` 降权到 node 执行 `server.js`。所以绑定挂载宿主机目录时**不再需要**手动 `sudo mkdir` 或 `sudo chown`。

两种存放方式任选其一。

**A. 命名卷（默认，开箱即用）**：数据在 Docker 管理的卷 `milo_milo-data` 里，路径由 `docker volume inspect` 查。

```bash
docker volume inspect milo_milo-data --format '{{ .Mountpoint }}'

# 备份
docker run --rm -v milo_milo-data:/data -v "$PWD":/backup alpine \
  tar -czf /backup/milo-data-$(date +%F).tar.gz -C /data .
```

**B. 绑定挂载（想直接在宿主机目录里看到 `subscriptions.json` 等文件）**：把 `docker-compose.yml` 改成：

```yaml
services:
  milo:
    build: .
    image: milo:latest
    container_name: milo
    restart: unless-stopped
    # 入口脚本要以 root 启动才能修正 /data 属主，之后自动降权到 node 运行
    user: "0:0"
    ports:
      - "${PORT:-3000}:3000"
    environment:
      MILO_ACCESS_PASSWORD: ${MILO_ACCESS_PASSWORD:-}
    volumes:
      - ./data:/data
```

```bash
docker compose up -d --build   # ./data 不存在会自动创建，属主由容器启动时修正
```

注意：

- 不要改成 `user: "1000:1000"`：容器以非 root 启动时入口脚本拿不到改属主的权限，会直接执行 `server.js`，那时宿主机目录仍须自己 `sudo mkdir -p ./data && sudo chown 1000:1000 ./data`。
- 容器内进程最终仍以 uid 1000（`node`）运行，宿主机目录里生成的文件属主也是 1000。
- 每次启动都会 `chown -R` 一次 `/data`，目录里只有几个 JSON 文件，开销可以忽略。

怎么选：想直接在宿主机看到数据文件（用 `rsync` / `tar` 备份，或接入已有的备份体系）→ 绑定挂载；不想关心宿主机路径与属主、单机部署图省事 → 命名卷（默认）。

#### 5. 反向代理

通过端口映射访问时，容器内看到的客户端地址是 Docker 网关（默认 `172.17.0.1`），不是 `127.0.0.1`。

- 直接用 `http://<服务器IP>:3000` 访问：无需额外配置，`MILO_TRUSTED_PROXY_CIDRS` 留空即可。
- 用 Nginx / Caddy 做 HTTPS 反代：把 `ports` 改成 `"127.0.0.1:3000:3000"` 只监听本机，并按需把 Docker 桥接网段填进 `MILO_TRUSTED_PROXY_CIDRS`（例如 `172.16.0.0/12`），否则登录限流会把所有来源聚合成同一个桶（功能正常，只是限流粒度变粗）。

#### 6. 更新与停止

```bash
cd /opt/milo
git pull                     # 或重新同步代码
docker compose up -d --build # 重新构建并平滑替换容器

docker compose stop          # 停止（保留容器与数据卷）
docker compose down          # 删除容器（命名卷不会被删除）
```

#### 7. 用已发布的镜像部署（服务器上不需要源码）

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

容器只跑 Next 的 standalone 产物（入口脚本降权后执行 `node server.js`），只带追踪到的最小依赖，不会执行 `next dev` 或构建；本机 `npm start`（`scripts/serve.mjs` + `next start`）不受影响。README 会随 `/help` 的追踪规则一起进入 standalone，容器内帮助页也能正常显示。

### 用 Docker Hub 镜像快速部署

镜像已发布到 Docker Hub：[su9erher0es/milo](https://hub.docker.com/r/su9erher0es/milo)。主标签是 `su9erher0es/milo:latest`，同时提供日期标签（如 `su9erher0es/milo:2026.12.13`），需要固定版本时可以改用日期标签。

直接运行容器，并把宿主机目录挂载到容器的 `/data`：

```bash
docker run -d --name milo \
  -p 3000:3000 \
  -v /你的数据目录:/data \
  su9erher0es/milo:latest
```

宿主机目录不存在也可以直接挂载：容器启动时入口脚本会创建 `/data` 并把属主改成 `node:node`，再降权运行，不需要 `sudo mkdir` 或 `sudo chown`。前提是容器以 root 启动（默认即如此），不要加 `--user`。

`/data` 是容器内的数据目录，存 `subscriptions.json`（订阅定义与内容）、`auth.json`（界面设置的访问口令哈希与会话签名密钥）、`auth-sessions.json`（登录会话登记）。这些数据都在 `/data` 下，必须挂载宿主机目录，否则重建容器后订阅与口令会丢失。

可选环境变量用 `-e` 传入：

| 变量 | 说明 |
| --- | --- |
| `MILO_ACCESS_PASSWORD` | 访问口令，优先级高于界面设置；配置后页面需要登录 |
| `MILO_DATA_DIR` | 数据目录，容器内默认 `/data`，一般不需要修改 |
| `HOST` | 监听地址，容器内默认 `0.0.0.0` |
| `PORT` | 监听端口，默认 `3000` |
| `MILO_DEV_ORIGINS` | 仅开发模式使用的额外允许来源，一般不需要 |

例如同时设置访问口令：

```bash
docker run -d --name milo \
  -p 3000:3000 \
  -e MILO_ACCESS_PASSWORD=你的口令 \
  -v /你的数据目录:/data \
  su9erher0es/milo:latest
```

更新镜像后重建容器即可，数据目录保持不变：

```bash
docker pull su9erher0es/milo:latest
docker rm -f milo
docker run -d --name milo \
  -p 3000:3000 \
  -v /你的数据目录:/data \
  su9erher0es/milo:latest
```

网络注意：默认 bridge 模式下，`/api/network` 返回的是容器内网地址（如 `172.17.0.2`）。如果从宿主机用 `localhost` / `127.0.0.1` 打开页面，生成的订阅链接会带容器内网地址，电视盒子访问不到。应改用宿主机的局域网 IP 打开页面（例如 `http://192.168.1.10:3000`），或改用 `--network host` 启动容器：

```bash
docker run -d --name milo --network host \
  -v /你的数据目录:/data \
  su9erher0es/milo:latest
```

部署后可以简单验证：

- 打开 `http://<地址>:3000/`，能加载工作台
- 打开 `http://<地址>:3000/help`，能显示本 README
- 打开 `http://<地址>:3000/spider.jar`，能下载 jar
- 查看宿主机的数据目录，使用后应生成 `subscriptions.json` 等文件；启用界面口令后还会出现 `auth.json`

### Ubuntu 部署（直接跑 Node）

以下步骤以 Ubuntu 22.04 / 24.04 为例，假设部署到 `/opt/milo`。**已用 Docker 部署可跳过本节。**

#### 1. 安装 Node.js

```bash
sudo apt update
sudo apt install -y curl ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v        # 需要 >= v22.5
npm -v
```

#### 2. 部署代码并构建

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

#### 3. 启动

```bash
chmod +x start.sh
./start.sh
```

默认监听 `0.0.0.0:3000`。`start.sh` 会读取 `.env`，自动创建数据目录，缺少构建产物时先执行构建。

#### 4. 用 systemd 常驻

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

#### 5. 防火墙放行 3000

```bash
sudo ufw allow 3000/tcp
sudo ufw status
```

用云服务器时，还需要在云厂商控制台的安全组里放行 TCP 3000。

如果前面有 HTTPS 反向代理，只需放行 80 / 443，并把 `HOST` 改成 `127.0.0.1`，不要直接暴露 3000。

验证：浏览器打开 `http://<服务器IP>:3000`，能加载工作台即部署成功；电视盒子与服务器需网络互通。配置了口令时，会先看到登录页。

### 公网部署与反向代理

公网访问务必用 Nginx / Caddy 等做 HTTPS 反向代理，并转发 `X-Forwarded-Proto`，否则会话 Cookie 不会带 `Secure`：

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
- 受保护路径（未登录时页面 307 跳登录，接口返回 401）：

| 路径 | 说明 |
| --- | --- |
| `/`、`/help` | 工作台与帮助页 |
| `/api/proxy` | 抓取转发通道 |
| `/api/maccms`（`d` 不在任何已保存订阅里时） | 订阅转发与分类规则改写；播放器用的 `d` 来自订阅，见下方「保持公开」 |
| `/api/network` | 局域网 IP 检测 |
| `GET /api/sub`、`POST /api/sub` | 订阅列表、创建 / 更新 |
| `PATCH /api/sub/<id>`、`DELETE /api/sub/<id>` | 订阅改名、删除订阅 |
| `GET /api/auth/settings`、`POST /api/auth/settings` | 界面的访问口令状态与保存 |
| 备份导入 | 页面内「本地导入 / 链接导入」会调用上述受保护接口 |

- 保持公开（影视仓 / 盒子无法登录）：

| 路径 | 说明 |
| --- | --- |
| `GET /api/sub/<id>.json` | 订阅读取，播放器直接拉取 |
| `GET /api/maccms?d=<订阅里的站点参数>` | 采集转发与分类规则改写；只放行已保存订阅里出现过的 `d`，任意 URL 仍然需要登录 |
| `/spider.jar` | 播放器 jar |
| `/login`、`/api/auth/login`、`/api/auth/logout`、`/api/auth/status` | 登录、退出与状态 |
| `/favicon.ico`、`/icon*.png`、`/icon.svg`、`/apple-touch-icon.png` | 页面图标 |

- 订阅链接本身就是凭证：拿到链接即可读取订阅，请像口令一样保密，不要发到公开群组；泄露后删除该订阅并重新生成。
- 采集转发按「`d` 参数是否来自已保存的订阅」放行：播放器不需要登录也能拿到分类，而未命中白名单的 `d` 仍然需要会话，`/api/maccms` 不会变成可转发任意地址的公开代理。

### 部署注意事项

- 不要把本项目部署到 Vercel、Netlify 等 Serverless 平台：订阅写文件、服务端转发抓取都依赖常驻进程与可写磁盘，Serverless 的文件系统临时且只读，功能会失效。
- 局域网 IP 自动识别会跳过虚拟网卡（Docker / 网桥 / VPN 等）。如果服务器有多张网卡或识别不到，请直接用正确的局域网 IP 打开 Milo，再复制订阅链接；页面会给出提示。
- 项目内 `public/spider.jar` 会随服务一起提供，订阅默认指向 `http://<地址>:3000/spider.jar`；替换该文件后需在订阅卡片点「更新」。
- 帮助页在运行期读取根目录 `README.md`。部署时请确保该文件随项目一起上传；Docker 构建会按 Next 的文件追踪规则把它带进 standalone 产物。

## 苹果CMS 兼容性

Milo 的转发层（`/api/maccms`）按苹果CMS v10 官方采集接口 `api.php/provide/vod/` 的行为工作：

| 请求 | 官方语义 | Milo 的处理 |
| --- | --- | --- |
| `ac=list` / 不带 `ac` | 精简字段 + `class` 分类列表 | 原样转发；上游缺 `class` 时用本地分类补一份 |
| `ac=videolist` / `ac=detail` | 完整字段，不返回 `class` | 原样转发；上游多给的 `class` / `classes` 原样透传，Milo 不删也不补 |
| `t` | 按 `type_id` 精确匹配 | 原样透传，不合并父分类的子分类数据 |
| `pg` / `pagesize` | 页码与每页条数（`pagesize` 上限 100） | 原样透传 |
| `wd` / `h` / `year` | 搜索、最近 N 小时、年份筛选 | 原样透传 |
| `ids` | `ac=detail&ids=1,2` 批量详情 | 原样透传，保持批量语义 |
| `at=xml` | XML 输出 | 按订阅声明的 JSON / XML 统一输出 |

`class` 字段以官方为准：`type_id`、`type_pid`、`type_name`。`type_status` 不在官方 `provide/vod` 响应里；上游给了就透传，Milo 不会凭空补。分类层级（`type_pid`）会随站点配置保存，并在上游响应缺少 `class` 时用于本地补齐。

### 上游不遵循规范时的降级策略

- **`class` 缺少 `type_pid`**（例如部分站点只给 `type_id` / `type_name`）：缺失项按 `0`（顶级）输出，菜单可能变平，但分类 id 与 `t` 过滤仍然准确；Milo 不猜测父级关系。
- **父分类没有直属数据**：官方 `t` 只匹配 `type_id`，父分类本身通常没有视频，返回空是正常行为。Milo 不把子分类数据合并进父分类；需要数据时请使用子分类，或在分类设置里隐藏父分类。
- **`t` 传多个 id（逗号分隔）**：官方不支持，Milo 原样透传，上游通常返回空；需要多分类请分别配置。
- **上游完全不给 `class`**：只在 `code=1` 的 list 响应里用本地分类补齐；`detail` / `videolist` 保持官方语义，不补 `class`（上游自己给了就原样保留），也不会把错误响应当成正常分类。
- **上游返回 HTML / 非标准内容**：声明为 JSON / XML 的订阅会得到结构化错误（`code=0`），避免播放器解析 HTML 失败；非标准 XML 仍原样透传，方便排查。
- **XML 站点没有 `type_pid`**：官方 XML 的 `<ty>` 只有 `id`，无法表达层级；Milo 在 JSON 侧保留层级，XML 输出按官方结构只写 `<ty id="...">名称</ty>`。

### 站点适配器

大多数苹果CMS 资源站用通用规则即可。个别站点需要特殊参数或线路处理，Milo 用 `lib/adapters/` 下的适配器解决：抓分类时优先使用适配器给出的地址，失败再退回通用写法。

目前内置适配器：

| 适配器 | 匹配域名 | 处理要点 |
| --- | --- | --- |
| 西瓜资源 `xgzy` | `xgzy.tv`、`xgzyapi.com` | 取分类首选 `/from/xiguam3u8/` 路由，失败退回不带 `from` 的地址并带 `pg=1`；上游缺 `class` 时用本地菜单补；列表 / 详情过滤 HTML 播放页线路；XML 接口自动识别并以 `type=0` 输出 |

适配器细节与实测记录见 `lib/adapters/<id>/README.md`。

## 常见问题

### JAR 加载失败

先用手机或电脑浏览器打开 `http://<Milo地址>:3000/spider.jar`：

- 能下载：地址没问题，检查播放器填写是否正确
- 打不开：检查端口、防火墙，以及盒子与 Milo 是否在同一网络

影视仓 3.x 即使只用苹果CMS 直连也会尝试加载 jar，jar 为空或不可达就会报错。也可以替换 `public/spider.jar`，或填写自定义 jar 地址后更新订阅。

### 订阅加载失败 / 一直转圈

多为盒子访问不到 Milo：

- 确认盒子与服务器在同一局域网
- 确认订阅链接里用的是局域网 IP，而不是 `localhost` / `127.0.0.1`
- 检查服务器防火墙 / 云安全组是否放行端口
- 用 HTTPS 反代时，证书必须被盒子信任

### 分类为空

先看抓取失败的提示：

- API 地址是否写错
- 路径是否是 `api.php/provide/vod/`
- 站点是否需要 `/at/xml/` 或专用参数
- 是否被目标站点限制访问

如果接口正常但播放列表为空，可以逐行点「检测」看第一页是否有数据；父分类没有直属数据时显示为空是正常现象。

### 启用访问口令后，播放器里没有分类

表现为浏览器里一切正常，但影视仓 / TVBox 加载订阅后站点分类是空的。原因是播放器请求采集接口（`/api/maccms?d=...`）时不会带登录 Cookie，被访问口令拦成了 401。

当前版本已处理：订阅 JSON、`/spider.jar` 和订阅里的采集转发保持公开，管理面（页面、订阅管理、代理、网络信息、口令设置）仍然需要登录。排查时可以这样确认：

1. 复制订阅链接，在浏览器里打开，确认 `sites[].api` 形如 `https://<地址>/api/maccms?d=...`
2. 把 `&ac=list` 拼到该地址后面直接访问：应返回 `{"code":1,...}` 并带 `class` 数组，而不是 `{"error":"未登录或会话已过期"}` 或登录页 HTML
3. 如果第 2 步返回 401，说明镜像还是旧版本：重新构建 / 拉取新镜像后重启容器；返回 404 或 410 则订阅已失效，在页面「更新」或「生成链接」

### 抓取超时

常见原因是域名解析失败、站点被网络屏蔽或响应太慢。Milo 的单次上游请求超时为 12 秒并会重试一次。提示里会区分「连接超时」「域名解析失败」「连接被拒绝」等原因。

### 订阅链接太长 / 旧链接失效

旧版长链接已经下线，现在订阅链接形如 `http://<地址>:3000/api/sub/<8位ID>.json`。如果卡片显示「旧链接失效」，点「生成链接」即可；之后修改配置只需点「更新」，链接保持不变。

### 盒子访问不了 Milo

- 确认订阅链接是局域网 IP
- 确认手机 / 电脑用同一个地址能打开工作台
- 检查路由器是否开启了访客网络隔离或 AP 隔离
- Windows 需要放行防火墙的 3000 端口；云服务器需要安全组放行

### 忘记访问口令 / 想关闭口令

- 用环境变量配置的：修改 `.env` 里的 `MILO_ACCESS_PASSWORD` 后重启服务；清空该变量则恢复为无需登录
- 用界面设置的：能登录时在「访问口令」卡片关闭开关；无法登录时，可以停服务后删除数据目录里的 `auth.json`，再启动即恢复为未启用

改口令会让所有旧会话立即失效，需要重新登录。

### 页头没有「退出」按钮

「退出」只在「已启用访问口令且当前已登录」时显示：

- 未启用口令：不显示（本来就不需要登录）
- 登录页：不显示
- 刚打开页面时会先读取一次登录状态，稍等片刻再出现

### 更换域名 / IP 后订阅还能用吗

可以。订阅链接里的地址由播放器请求时的域名 / IP 决定，短 id 不变；只需把新地址拼成同样的链接，或在页面重新复制一次。

### 为什么修改分类后播放器还是旧内容

订阅是快照：修改站点或分类后，需要到对应订阅卡片点「更新」，播放器再重新拉取订阅才会生效。

### 可以部署到 Vercel / Netlify 吗

不可以。订阅写文件、服务端转发抓取都依赖常驻进程与可写磁盘，Serverless 平台的文件系统临时且只读，相关功能会失效。

## 数据与备份

### 数据存放位置

浏览器端：

- localStorage 键：`milo.store.v1`
- 内容：站点、分类、订阅列表（含短 id 映射）、界面设置
- 换浏览器、换电脑、清除浏览器数据后都看不到原来的配置

服务端数据目录（默认项目内 `data/`，可用 `MILO_DATA_DIR` 覆盖）：

| 文件 | 内容 |
| --- | --- |
| `subscriptions.json` | 订阅定义与订阅 JSON 内容 |
| `auth-sessions.json` | 已登录会话登记（退出或改口令后失效） |
| `auth.json` | 界面设置的访问口令哈希与会话签名密钥（仅在界面启用口令后存在） |

订阅链接里的域名 / IP 不落盘：生成时写入占位符，播放器请求时按实际地址替换。因此迁移后链接只需把域名 / IP 换成新地址，短 id 不变。

### 备份与迁移

- 页面「导出配置」适合迁移站点与分类，包含站点、分类设置、订阅定义与 jar 设置
- 直接备份服务器时，停服务后打包整个数据目录即可
- 恢复数据目录后重启 Milo；订阅链接保持不变
- 删除服务端 `subscriptions.json` 或删除订阅，都会让已分发的订阅链接失效，需要重新生成
- 备份不包含访问口令（`auth.json`），换机器后需要重新设置或通过环境变量配置

### Docker 数据卷备份

```bash
docker run --rm -v milo_milo-data:/data -v "$PWD":/backup alpine \
  tar -czf /backup/milo-data-$(date +%F).tar.gz -C /data .
```

### 直接部署时的数据目录备份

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

## 更新说明

后续变更记录统一写在本节，不再另建 CHANGELOG。

### 2026-12-13

- 文档合并：README 成为唯一文档来源，站内 `/help` 直接渲染本文件，删除重复的站内帮助文档
- 帮助页支持标题、列表、表格、代码块、引用与标题锚点；表格可横向滚动，窄屏不撑破布局
- README 补充当前能力说明：退出按钮、访问口令开关、隐藏空分类、父子分类标识、清除本地缓存、服务端订阅列表与订阅改名
- 帮助页读取 README 的规则加入 Next 文件追踪，Docker standalone 部署下同样可用
- 修复：启用访问口令后，播放器请求 `/api/maccms` 被拦成 401、订阅加载后没有分类。现在按「`d` 参数是否来自已保存订阅」放行采集转发，管理面继续要求登录；已有订阅无需改动
- 新增容器入口脚本 `docker-entrypoint.sh`：以 root 启动时自动修正 `/data` 属主再降权到 `node` 运行，`./data:/data` 绑定挂载不再需要手动 `sudo mkdir` / `sudo chown`

### 更早版本

- 访问口令支持环境变量与界面开关两种方式，新增登录页、退出按钮与登录限流
- 新增「本地缓存」卡片，可清除浏览器端配置而不影响服务端订阅
- 订阅列表读取服务端数据并按短 id 合并，支持订阅改名、编辑站点与「站点映射缺失」只读卡片
- 分类支持父子标识、单个 / 一键检测、停止检测与隐藏空分类 / 显示空分类
- 新增苹果CMS XML 接口识别与 XML 订阅输出
- 新增 Docker 部署、standalone 镜像与已验证的发布镜像部署方式

## 目录结构

```text
app/                 Next.js App Router 页面与 API
  api/maccms/        苹果CMS 转发与分类规则改写
  api/proxy/         抓取转发通道（中文错误、超时重试）
  api/sub/[id]/      订阅 JSON 输出（按请求地址替换占位符）
  api/network/       本机局域网 IP 检测
  api/auth/          登录、退出、会话状态与访问口令设置
  login/             访问口令登录页
  help/              帮助页（运行期读取根目录 README.md）
components/          工作台界面组件
lib/                 数据模型、存储、订阅生成、备份、适配器、鉴权、Markdown 渲染
  adapters/          站点适配器与各自说明
data/                默认数据目录（订阅定义，已被 .gitignore 忽略）
public/              图标与 spider.jar
proxy.ts             全局请求代理：按访问口令（环境变量或 data/auth.json）做访问控制
scripts/serve.mjs    跨平台启动器（读取 .env、决定 HOST / PORT / 数据目录）
start.sh             生产模式启动脚本（Linux / macOS）
start.cmd dev.cmd    Windows 启动脚本
Dockerfile           生产镜像（多阶段构建）
docker-entrypoint.sh 容器入口：修正 /data 属主后降权到 node 运行
docker-compose.yml   容器编排（端口 / 口令 / 数据卷）
docker-compose.prod.yml  用 Docker Hub 发布镜像部署（服务器无源码）
.dockerignore        构建上下文忽略项
README.md            唯一文档来源，同时用于站内 /help
```
