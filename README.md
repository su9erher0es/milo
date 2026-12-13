# 觅络 Milo

Milo 是一个在本地或自己的服务器上运行的 Web 应用：**添加苹果CMS资源站 → 整理分类 → 生成影视仓 / TVBox 订阅**。

它本身不提供影视资源。你需要先准备一个可以正常访问的资源站采集接口，Milo 才能读取其中的分类和视频信息。

- 站点、分类和界面设置保存在浏览器中；订阅内容保存在运行 Milo 的设备上
- 不依赖云端服务，订阅地址会根据当前访问的域名 / IP 自动生成
- 支持 JSON / XML 接口，以及分类改名、排序、隐藏、检测空分类
- 支持自定义 jar、配置备份与恢复、访问口令和登录退出

本 README 是项目唯一的文档来源。站内 `/help` 页面会直接显示本文件；修改后刷新 `/help` 即可看到最新内容，不再另外维护帮助文档或 CHANGELOG。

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

资源站的分类名称和顺序不一定符合你的使用习惯。Milo 可以把多个资源站整理成一条订阅，再交给影视仓 / TVBox 使用。

基本流程如下：

1. 添加一个或多个苹果CMS资源站。
2. 抓取资源站的分类。
3. 按自己的习惯给分类改名、排序或隐藏。
4. 生成订阅链接，并填入影视仓 / TVBox。

播放器读取订阅后，列表、详情和搜索等请求会经过 Milo 转发。Milo 会应用你设置的分类规则，但不会把子分类的视频合并到父分类中。

### 先了解四个名词

| 名词 | 可以怎样理解 |
| --- | --- |
| 采集接口 / API 地址 | 资源站提供给程序读取数据的地址，常见路径是 `api.php/provide/vod/` |
| 分类 | 资源站里的“电影”“电视剧”“动漫”等栏目，可以包含父分类和子分类 |
| 订阅链接 | 交给播放器读取的配置地址，里面包含站点、分类和 jar 等信息 |
| jar | 影视仓 / TVBox 需要加载的组件文件；Milo 默认通过 `/spider.jar` 提供 |

### 配置保存在哪里

| 位置 | 保存的内容 |
| --- | --- |
| 当前浏览器 | 站点、分类、订阅卡片与短 ID 的对应关系、界面设置、自定义 jar 地址 |
| Milo 服务端数据目录 | 实际订阅内容与定义、登录会话、通过界面设置的访问口令哈希 |

因此，清除浏览器数据不会删除服务端订阅，但可能让订阅暂时无法编辑；删除服务端订阅则会让对应链接失效。详见[数据与备份](#数据与备份)。

## 快速开始

如果只是第一次体验，建议先在自己的电脑上运行；如果要长期提供给电视盒子使用，可以选择 [Docker 部署](#部署)。

### 方式一：在本机运行

环境要求：

- Node.js 22.5 或更高版本，推荐 22 LTS 或 24
- npm（安装 Node.js 时通常会一起安装）
- 电脑能够访问目标资源站

在项目根目录打开终端，执行：

```bash
npm install
npm run dev
```

看到服务启动后：

- 只在当前电脑使用：打开 `http://localhost:3000`
- 需要让同一局域网的电视盒子使用：打开 `http://<电脑局域网IP>:3000`，例如 `http://192.168.1.10:3000`

Windows 也可以直接双击 `dev.cmd`。

如果要以生产模式长期运行，使用：

```bash
npm ci
npm run build
npm start
```

Linux / macOS 也可以执行 `./start.sh`；Windows 可以双击 `start.cmd`，缺少构建产物时会先自动构建。

### 方式二：使用 Docker

已经安装 Docker 时，可以直接使用发布镜像，无需安装 Node.js：

```bash
docker run -d --name milo --restart unless-stopped \
  -p 3000:3000 \
  -e MILO_ACCESS_PASSWORD=请改成你的访问口令 \
  -v milo-data:/data \
  su9erher0es/milo:latest
```

然后打开 `http://<运行Docker的设备IP>:3000`。其中 `milo-data` 是保存订阅和口令信息的数据卷，请不要在重建容器时删除它。

这只是最简启动方式。数据存放、更新、反向代理等完整说明见[部署](#部署)。

### 启动后做什么

进入页面后，按下面的顺序操作即可：

1. 在左侧添加资源站。
2. 选中站点并抓取分类。
3. 按需改名、排序或隐藏分类。
4. 在右侧生成订阅。
5. 复制订阅链接，填入影视仓 / TVBox。

详细操作见下一节。

## 使用说明

### 1. 添加资源站

在左侧「站点」区域点「添加」，填写：

- **API 地址（必填）**：资源站的采集接口，例如 `https://example.com/api.php/provide/vod/`
- **站点名称**：填写 API 地址后会自动识别域名，也可以手动修改
- **官网地址（可选）**：接口抓不到分类时，Milo 会尝试解析官网首页菜单

保存后，站点会出现在左侧列表。列表顺序就是订阅里的站点顺序，可以点 ↑ / ↓，也可以按住行尾的 ⠿ 拖动调整。

要删除站点，选中后在中间面板点「删除站点」。删除会同时把它从所有订阅的站点列表中移除，但**已经生成的订阅不会自动重写**；还需要到对应订阅卡片点「更新」。

### 2. 抓取分类并理解层级

选中站点后点「抓取分类」；已有分类时，按钮会显示「重新抓取分类」。

Milo 会按以下顺序尝试：

1. 请求采集接口的分类列表，先尝试 `ac=list&pg=1`，失败后尝试 `ac=list`。
2. 接口没有返回可用分类时，尝试解析官网首页菜单。
3. 个别站点使用内置适配器提供的专用地址和解析规则，详见 `lib/adapters/<站点>/README.md`。

分类列表上方会显示抓取来源和时间。失败时会显示中文原因，例如域名解析失败、连接超时或接口没有返回分类。

分类名称旁的徽章表示父子层级，依据是接口返回的 `type_pid`：

| 徽章 | 含义 |
| --- | --- |
| 父分类 | `type_pid = 0`，表示顶级分类 |
| 子 · 父分类名 | `type_pid` 指向本次列表中的另一个分类 |
| 无法识别 | 接口没有提供 `type_pid`，或它指向的分类不在本次列表中 |

Milo 不会猜测父子关系，也不会把子分类的视频合并到父分类。**父分类没有直属视频时，点进去显示为空是正常现象**，可以直接使用子分类或隐藏父分类。

XML 接口的官方 `<ty>` 通常只有 `id`，无法表达 `type_pid`，所以 XML 站点的分类经常显示为「无法识别」。

修改 API 地址后点「保存修改」，Milo 会保存站点名称、官网地址等修改，并按新地址重新抓取分类。

### 3. 改名、排序与隐藏

分类列表每一行都有显示开关、名称、层级徽章、改名输入框、检测按钮和排序控件。

| 操作 | 效果 |
| --- | --- |
| 改名 | 在「改名（留空用原名）」中填写新名称；留空则使用接口原名 |
| 隐藏 | 关闭该行的「显示」开关；分类仍保留在配置中，但不会出现在订阅里 |
| 排序 | 点 ↑ / ↓，或拖动分类行 / 行尾的 ⠿ |
| 分类全选 / 取消分类全选 | 一次打开或关闭所有分类的显示开关 |
| 还原排序 | 只恢复接口原始顺序，保留改名和隐藏状态 |
| 还原全部 | 恢复原始名称、显示状态和顺序，操作前需要二次确认 |

顶部统计会显示分类总数和当前显示数量。

### 4. 检测分类与隐藏空分类

「检测」用于判断分类第一页是否有数据，「隐藏空分类」才会修改分类的显示状态。

- **单个检测**：点某一行的「检测」，会显示「正常 N 条 · Xms」「无数据 · Xms」或失败原因。
- **一键检测**：检测当前站点的全部分类，最多同时发送 3 个请求。检测中会显示进度，也可以点「停止检测」。
- **隐藏空分类**：先检测全部分类，再隐藏「请求成功且第一页没有数据」的分类。

自动隐藏遵循以下规则：

- 已经手动隐藏的分类保持原状。
- 网络错误、接口异常等检测失败的分类不会被隐藏。
- 中途停止、切换站点或重新抓取分类时，不写入本轮结果。
- 隐藏后按钮会变成「显示空分类」，只恢复本次自动隐藏的分类，不影响手动隐藏的分类。

普通检测结果只用于排查，不会修改站点配置。切换站点会中止后续检测，避免把结果写到错误的站点上。

### 5. 生成订阅并填入播放器

1. 如果订阅要给电视盒子使用，请先用 `http://<局域网IP>:3000` 打开 Milo，不要使用 `localhost` 或 `127.0.0.1`。
2. 在右侧「新建订阅」区域填写名称，并勾选需要的站点。选中站点时，它也会自动加入勾选。
3. 点「生成订阅」，再点订阅卡片上的「复制」。
4. 打开影视仓 / TVBox 的「配置地址 / 订阅」设置，粘贴链接并保存。
5. 切换配置或重新拉取订阅，等待播放器加载。

订阅链接类似：

```text
http://192.168.1.10:3000/api/sub/ab12cd34.json
```

播放器必须能够访问 Milo 和资源站。如果 Milo 使用 HTTPS 反向代理，证书还需要被播放器或盒子信任。

**修改站点或分类后，需要两步才能看到新内容：先点订阅卡片上的「更新」，再让播放器重新拉取订阅。** 更新不会更改订阅链接。

### 6. 管理已有订阅

订阅卡片提供以下操作：

| 按钮 | 作用 |
| --- | --- |
| 更新 | 把当前站点和分类配置写入原链接 |
| 保存 | 保存订阅名称，也可以输入名称后按回车 |
| 编辑站点 | 增加或移除订阅中的站点，至少保留一个 |
| 导出 | 下载当前订阅 JSON |
| 预览 JSON | 查看当前订阅内容 |
| 删除 | 删除订阅，并让链接立即失效 |
| 生成链接 | 为显示「旧链接失效」的订阅生成新的短链接 |

卡片出现「站点已变更」或「需更新（格式升级）」时，点「更新」即可。

页面会读取服务端订阅列表，再按短 ID 与浏览器记录合并，所以清空浏览器缓存后仍能看到服务端订阅。不过，缺少浏览器中的站点映射时，卡片会显示「站点映射缺失」并进入只读状态：

- 仍可改名、复制链接和删除。
- 暂时不能更新内容或编辑站点。
- 导入包含该订阅的备份后，可以恢复完整编辑能力。

如果本地改名成功但同步服务端失败，界面会提示，可点「更新」重试；空白名称不会覆盖已保存的名字。

订阅使用 `/api/sub/<8位ID>.json` 形式的短链接。**订阅链接本身就是读取凭证**，拿到链接即可读取内容，请不要公开发送；泄露后可删除并重新生成。

### 7. 自定义 jar

订阅默认使用本机的 `public/spider.jar`，地址为 `http://<当前地址>/spider.jar`。

需要使用其他 jar 时，展开「高级：自定义 jar 地址」并填写完整的绝对地址；留空则恢复为本机 `/spider.jar`。修改后，已生成的订阅也要点一次「更新」。

### 8. 访问口令与退出

访问保护有两种设置方式：

| 方式 | 适用场景与行为 |
| --- | --- |
| 环境变量 `MILO_ACCESS_PASSWORD` | 适合部署时统一配置，优先级最高；首页的口令开关和输入框会变成只读 |
| 首页「访问口令」卡片 | 打开开关、输入新口令并保存即可启用；关闭开关会清除口令，恢复无需登录 |

环境变量留空且界面开关未打开时，不需要登录。

启用口令后：

- 工作台、帮助页和管理接口需要登录，未登录访问页面会跳到 `/login`。
- 登录状态有效期为 7 天；已登录时，工作台和帮助页右上角会显示「退出」。
- 点「退出」会注销服务端会话并清除 Cookie，然后返回登录页。
- 播放器无法登录，因此订阅 JSON、`/spider.jar` 和已发布订阅使用的采集转发地址保持公开。
- 采集转发只放行已保存订阅中出现过的 `d` 参数，其他地址仍需登录，不会变成可访问任意地址的公开代理。

安全说明：

- 界面设置的口令只以 scrypt 带盐哈希形式保存在数据目录的 `auth.json` 中，不保存明文，也不进入浏览器 localStorage 或配置备份。
- 修改或关闭口令会让所有旧会话立即失效。
- 同一来源在 10 分钟内连续失败 5 次会锁定 1 分钟，失败响应会逐次延迟。
- 登录 Cookie 使用 `HttpOnly` 和 `SameSite=Lax`，HTTPS 下还会带 `Secure`。
- 建议使用高强度随机口令；通过 `.env` 配置时，可执行 `chmod 600 .env` 限制文件权限。

### 9. 备份与恢复

右侧「备份与恢复」支持：

- **导出配置**：下载 JSON，包含站点、分类设置、订阅定义和 jar 设置。
- **本地导入**：选择电脑上的备份文件。
- **链接导入**：填写备份 JSON 的链接，由 Milo 下载。

导入时会先校验格式并显示摘要。二次确认后，Milo 会自动下载一份当前配置作为「回滚备份」，再整体覆盖配置并写回服务端订阅。

注意：

- 导入是**整体覆盖**，不是合并。
- 恢复后订阅链接保持不变。
- 恢复失败时可以点「退回导入前配置」。
- 备份不包含访问口令 `auth.json`，换机器后需要重新设置口令。

### 10. 清除本地缓存

「本地缓存」卡片中的「清除本地缓存」只影响当前浏览器。

| 会被清除 | 不会被清除 |
| --- | --- |
| 站点、分类和界面设置 | 服务端订阅定义和访问口令 |
| localStorage、sessionStorage 中属于 Milo 的数据 | 已导出的备份文件 |
| Cache Storage、Service Worker、IndexedDB 中属于 Milo 的数据 | 登录会话 Cookie |

清除后页面会自动刷新。由于浏览器中的站点映射已被删除，服务端订阅可能显示为「站点映射缺失」；导入备份即可恢复编辑能力。

## 配置项

环境变量用于调整监听地址、端口、数据目录和访问保护。一般使用默认值即可，需要修改时再配置。

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `HOST` | `0.0.0.0` | 监听地址；`0.0.0.0` 允许局域网设备访问，改成 `127.0.0.1` 则只允许本机访问 |
| `PORT` | `3000` | 监听端口 |
| `MILO_DATA_DIR` | 项目内 `data/` | 服务端数据目录，启动时自动创建；Docker 容器内固定为 `/data` |
| `MILO_ACCESS_PASSWORD` | 空 | 访问口令；留空且未在界面启用时不鉴权，优先级高于界面设置 |
| `MILO_TRUSTED_PROXY_CIDRS` | 空 | 可信反向代理网段，多个 IPv4 CIDR（如 `127.0.0.1/32`）用逗号分隔；留空时不信任 `X-Forwarded-For`，避免伪造该请求头绕过登录限流 |
| `MILO_BLOCK_PRIVATE_TARGETS` | 空（关闭） | 设为 `1` / `true` 后，`/api/proxy` 会拦截内网、回环和链路本地目标，防止他人借用 Milo 访问你的内网（SSRF）；需要采集内网站点时保持关闭 |
| `MILO_DEV_ORIGINS` | 空 | 仅开发模式使用的额外允许来源，多个来源用逗号分隔，一般不需要 |

优先级为：**系统环境变量 > `.env.local` > `.env`**。

可以复制示例文件后再修改：

```bash
cp .env.example .env
```

公网部署建议同时设置高强度访问口令、HTTPS 反向代理和 `MILO_BLOCK_PRIVATE_TARGETS=1`。

## 部署

部署方式可以按需求选择：

| 需求 | 推荐方式 |
| --- | --- |
| 想自己构建镜像、修改源码 | Docker Compose 从源码构建 |
| 想直接在服务器运行，不准备源码 | Docker Hub 发布镜像 |
| 不想使用 Docker | Ubuntu 直接运行 Node.js |

### 方案一：Docker Compose 从源码构建（推荐）

仓库已包含 `Dockerfile`、`docker-entrypoint.sh`、`.dockerignore` 和 `docker-compose.yml`。镜像中包含生产构建产物和依赖，服务器不需要另外安装 Node.js。

#### 1. 安装 Docker

```bash
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker "$USER"    # 重新登录后生效
docker version
```

如果拉取基础镜像很慢或超时，可以配置镜像加速器：

```bash
sudo tee /etc/docker/daemon.json >/dev/null <<'EOF'
{ "registry-mirrors": ["https://<你的加速器地址>"] }
EOF
sudo systemctl restart docker
```

#### 2. 准备代码和配置

```bash
sudo mkdir -p /opt/milo
sudo chown "$USER":"$USER" /opt/milo
# 用 git clone 或 rsync 等方式把项目放到 /opt/milo
cd /opt/milo
cp .env.example .env
nano .env
```

公网部署时，请在 `.env` 中设置高强度的 `MILO_ACCESS_PASSWORD`。

Compose 部署有三个固定规则：

- 宿主机端口使用 `.env` 中的 `PORT`，默认把宿主机 3000 映射到容器 3000。
- 容器内数据目录固定为 `/data`，`.env` 中的 `MILO_DATA_DIR` 不会覆盖它。
- 容器内 `HOST` 固定为 `0.0.0.0`，是否允许外部访问由端口映射和防火墙决定。

#### 3. 构建并启动

```bash
docker compose up -d --build
docker compose ps
docker compose logs -f
```

`docker compose ps` 的 STATUS 出现 `(healthy)` 表示健康检查通过。查看日志时按 Ctrl+C 只会退出日志界面，不会停止容器。

浏览器打开 `http://<服务器IP>:3000`，能看到工作台即启动成功。健康检查会定时请求 `/api/auth/status`。

#### 4. 更新、停止或删除容器

```bash
cd /opt/milo
git pull                     # 也可以重新同步代码
docker compose up -d --build # 重新构建并替换容器

docker compose stop          # 停止，保留容器和数据卷
docker compose down          # 删除容器，默认不删除命名卷
```

### 方案二：使用 Docker Hub 发布镜像

发布镜像为 `su9erher0es/milo:latest`，支持 linux/amd64，约 390MB。需要固定版本时，可以使用日期标签，例如 `su9erher0es/milo:2026.12.13`。

服务器不需要源码，也不需要构建：

```bash
docker pull su9erher0es/milo:latest

docker run -d --name milo --restart unless-stopped \
  -p 3000:3000 \
  -e MILO_ACCESS_PASSWORD=请改成你的访问口令 \
  -v milo-data:/data \
  su9erher0es/milo:latest
```

更新时，拉取新镜像、删除旧容器，再重新执行上面的 `docker run` 命令：

```bash
docker pull su9erher0es/milo:latest
docker rm -f milo
# 再执行上面的 docker run 命令；继续挂载原数据卷，配置就会保留
```

如果服务器上已有 `docker-compose.prod.yml` 和 `.env`，也可以使用 Compose：

```bash
docker compose -f docker-compose.prod.yml up -d

# 更新
docker pull su9erher0es/milo:latest
docker compose -f docker-compose.prod.yml up -d
```

### Docker 数据目录与网络说明

无论使用哪种 Docker 方式，都应把容器内 `/data` 挂载到持久化位置，否则重建容器后可能丢失订阅和口令信息。

数据目录主要包含：

| 文件 | 内容 |
| --- | --- |
| `subscriptions.json` | 订阅定义和实际订阅 JSON |
| `auth.json` | 界面设置的口令哈希与会话签名密钥，仅在界面启用口令后出现 |
| `auth-sessions.json` | 登录会话登记 |

有两种挂载方式：

- **命名卷**：例如 `-v milo-data:/data`，由 Docker 管理，最省事，适合大多数新手。
- **绑定挂载**：例如 `-v /opt/milo-data:/data`，可以直接在宿主机目录中看到文件，方便使用已有备份工具。

绑定挂载的目录不存在时，入口脚本会自动创建并修正属主，再降权到 `node` 用户运行，因此不需要手动执行 `sudo mkdir` 或 `sudo chown`。前提是保持默认的 root 启动方式，不要添加 `--user` 或 `user: "1000:1000"`。容器内实际运行业务的用户仍是 uid 1000 的 `node`。

如果使用 Compose 并想绑定到项目的 `./data`，把 `docker-compose.yml` 中 `milo.volumes` 下的：

```yaml
- milo-data:/data
```

改为：

```yaml
- ./data:/data
```

然后重新执行 `docker compose up -d` 即可。

网络方面，建议始终用宿主机的局域网 IP 打开 Milo 再复制订阅，例如 `http://192.168.1.10:3000`。默认 bridge 网络下，Milo 自动识别的可能是容器内网地址；直接从 `localhost` 打开页面后复制链接，电视盒子通常无法访问。Linux 也可以使用 `--network host`，此时不需要再配置 `-p` 端口映射。

部署后可以检查：

- `http://<地址>:3000/`：能打开工作台。
- `http://<地址>:3000/help`：能显示本 README。
- `http://<地址>:3000/spider.jar`：能下载 jar。
- 数据目录：使用后应出现 `subscriptions.json`；通过界面启用口令后还会出现 `auth.json`。

### 方案三：Ubuntu 直接运行 Node.js

以下步骤以 Ubuntu 22.04 / 24.04、部署目录 `/opt/milo` 为例。已经使用 Docker 时可以跳过本节。

#### 1. 安装 Node.js

```bash
sudo apt update
sudo apt install -y curl ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v        # 需要 >= v22.5
npm -v
```

#### 2. 准备代码并构建

```bash
sudo mkdir -p /opt/milo
sudo chown "$USER":"$USER" /opt/milo
# 用 git clone 或 rsync 等方式把项目放到 /opt/milo
cd /opt/milo

npm ci
cp .env.example .env
# 按需修改 .env 中的端口、数据目录和访问口令
npm run build
```

#### 3. 启动

```bash
chmod +x start.sh
./start.sh
```

`start.sh` 会读取 `.env`、创建数据目录，并在缺少构建产物时先构建。默认监听 `0.0.0.0:3000`。

#### 4. 使用 systemd 保持后台运行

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
EnvironmentFile=-/opt/milo/.env
ExecStart=/usr/bin/node /opt/milo/scripts/serve.mjs start
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
```

然后创建运行用户并启动服务：

```bash
sudo useradd -r -s /usr/sbin/nologin milo || true
sudo chown -R milo:milo /opt/milo
sudo systemctl daemon-reload
sudo systemctl enable --now milo
sudo systemctl status milo
journalctl -u milo -f
```

修改 `.env` 或代码后，重新构建并重启：

```bash
cd /opt/milo
npm ci && npm run build
sudo systemctl restart milo
```

#### 5. 放行端口

```bash
sudo ufw allow 3000/tcp
sudo ufw status
```

云服务器还需要在云厂商控制台的安全组中放行 TCP 3000。如果前面使用 HTTPS 反向代理，通常只需对外开放 80 / 443，不要直接暴露 3000。

### 公网部署与反向代理

公网环境建议使用 Nginx / Caddy 提供 HTTPS。反向代理的作用是接收外部请求，再转交给本机的 Milo。代理时需要转发 `X-Forwarded-Proto`，否则登录 Cookie 无法正确带上 `Secure` 属性。

Nginx 示例：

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

同时注意：

- 直接运行 Node.js 时，设置 `HOST=127.0.0.1`，只让本机反向代理访问 3000。
- Docker 部署时，可把端口映射改为 `127.0.0.1:3000:3000`。
- 按需将反向代理所在网段写入 `MILO_TRUSTED_PROXY_CIDRS`，例如 `172.16.0.0/12`；不配置不影响主要功能，但登录限流可能把多个来源视为同一个来源。
- 只对外开放 80 / 443，并设置高强度访问口令。

启用口令后的访问规则如下：

| 访问内容 | 是否需要登录 |
| --- | --- |
| `/`、`/help`、订阅管理、口令设置、网络信息和 `/api/proxy` | 需要 |
| 未出现在任何已保存订阅中的 `/api/maccms?d=...` | 需要 |
| `GET /api/sub/<id>.json` | 不需要，播放器直接读取 |
| 已保存订阅中出现的 `/api/maccms?d=...` | 不需要，保证播放器可以读取分类 |
| `/spider.jar` | 不需要 |
| `/login`、登录 / 退出 / 状态接口和页面图标 | 不需要 |

订阅链接本身就是凭证，请像口令一样保管；泄露后删除并重新生成。帮助页运行时需要读取根目录 `README.md`，直接部署时请一并上传；Docker 构建会把它带入 standalone 产物。

## 苹果CMS 兼容性

一般使用无需阅读本节；需要排查接口行为或开发适配器时再参考。

Milo 的转发层 `/api/maccms` 按苹果CMS v10 官方采集接口 `api.php/provide/vod/` 的行为工作：

| 请求 | 官方含义 | Milo 的处理 |
| --- | --- | --- |
| `ac=list` / 不带 `ac` | 精简字段，并返回 `class` 分类列表 | 原样转发；上游缺少 `class` 时用本地分类补齐 |
| `ac=videolist` / `ac=detail` | 完整字段，不返回 `class` | 原样转发；上游如果返回 `class` / `classes` 则保留，不主动删除或补充 |
| `t` | 按 `type_id` 精确匹配 | 原样传递，不合并父分类与子分类的数据 |
| `pg` / `pagesize` | 页码和每页条数，`pagesize` 上限 100 | 原样传递 |
| `wd` / `h` / `year` | 搜索、最近 N 小时、年份筛选 | 原样传递 |
| `ids` | `ac=detail&ids=1,2` 批量获取详情 | 原样传递，保持批量语义 |
| `at=xml` | XML 输出 | 按订阅声明的 JSON / XML 格式统一输出 |

`class` 使用官方字段 `type_id`、`type_pid`、`type_name`。`type_status` 不属于官方 `provide/vod` 响应；上游提供时会透传，Milo 不会自行补造。分类层级会随站点配置保存，用于上游 list 响应缺少 `class` 时本地补齐。

### 上游不完全遵循规范时

- **`class` 缺少 `type_pid`**：缺失项按 `0`（顶级分类）输出。菜单可能变成平铺结构，但分类 ID 和 `t` 过滤仍然准确，Milo 不猜测父级关系。
- **父分类没有直属视频**：官方 `t` 只匹配 `type_id`，所以父分类为空是正常现象。请直接使用子分类，或隐藏父分类。
- **`t` 传入多个逗号分隔的 ID**：官方不支持，Milo 会原样传递，上游通常返回空；需要多个分类时请分别配置。
- **上游完全不给 `class`**：只在 `code=1` 的 list 响应中用本地分类补齐；`detail` / `videolist` 不补 `class`，也不会把错误响应当成正常分类。
- **上游返回 HTML 或其他非标准内容**：JSON / XML 订阅会得到结构化错误（`code=0`），避免播放器直接解析 HTML；非标准 XML 仍原样透传，便于排查。
- **XML 没有 `type_pid`**：JSON 侧保留已知层级；XML 输出按官方结构只写 `<ty id="...">名称</ty>`。

### 站点适配器

大多数资源站可以使用通用规则。个别站点需要特殊参数或线路处理时，Milo 会使用 `lib/adapters/` 下的适配器：先尝试适配器地址，失败后退回通用写法。

目前内置：

| 适配器 | 匹配域名 | 处理要点 |
| --- | --- | --- |
| 西瓜资源 `xgzy` | `xgzy.tv`、`xgzyapi.com` | 分类首选 `/from/xiguam3u8/`，失败后退回不带 `from` 的地址并带 `pg=1`；缺少 `class` 时用本地菜单补齐；过滤 HTML 播放页线路；自动识别 XML 接口并以 `type=0` 输出 |

适配器细节和实测记录见 `lib/adapters/<id>/README.md`。

## 常见问题

排查时建议一次只改一项，并先分清是「打不开订阅」「jar 加载失败」「抓不到分类」，还是「分类存在但没有视频」。

### 订阅加载失败、一直转圈，或盒子访问不了 Milo

先在与盒子相同网络的手机或电脑上，打开复制到的订阅链接：

- **浏览器也打不开**：通常是地址、端口或网络问题。
  - 确认链接使用服务器 / 电脑的局域网 IP，不是 `localhost` 或 `127.0.0.1`。后两个地址代表设备自己，盒子会因此访问到它自己。
  - 局域网部署时，确认盒子能访问运行 Milo 的设备，并检查路由器是否开启访客网络隔离或 AP 隔离。
  - 检查 Windows / 服务器防火墙；云服务器还要检查安全组是否放行端口。
- **浏览器能打开，但播放器失败**：检查播放器是否支持该订阅格式；使用 HTTPS 时，确认盒子信任证书；如果提示与 jar 有关，继续看下一项。

### JAR 加载失败

先用手机或电脑浏览器打开：

```text
http://<Milo地址>:3000/spider.jar
```

- 能下载：jar 地址正常，检查播放器实际使用的地址和订阅是否已更新。
- 打不开：检查 Milo 是否运行、端口是否放行，以及盒子与 Milo 的网络是否互通。

影视仓 3.x 即使只使用苹果CMS直连，也可能尝试加载 jar；jar 为空或无法访问时会报错。可以替换 `public/spider.jar`，或填写自定义 jar 地址，然后点订阅卡片上的「更新」。

### 抓取不到分类，或分类列表为空

按页面显示的错误逐项检查：

1. API 地址是否填写完整，路径是否包含 `api.php/provide/vod/`。
2. 该站点是否需要 `/at/xml/` 或专用参数。
3. 资源站是否限制当前网络访问。
4. 接口抓不到时，是否填写了可访问的官网地址，以便尝试解析首页菜单。

提示连接超时、域名解析失败或连接被拒绝时，通常是网络或资源站本身的问题，不是分类设置导致的。

### 分类抓取成功，但点进去没有视频

先点该分类所在行的「检测」，查看第一页是否返回数据：

- 显示「无数据」：资源站该分类的第一页确实没有内容。
- 只有父分类为空、子分类正常：这是常见现象。父分类不一定有直属视频，Milo 不会自动合并子分类数据，请使用子分类或隐藏父分类。
- 检测失败：根据显示的网络或接口错误继续排查。

### 启用访问口令后，播放器里没有分类

当前版本已允许播放器免登录读取订阅 JSON、jar 和已发布订阅的采集地址。如果浏览器正常而播放器分类为空，通常需要检查版本或订阅状态：

1. 在浏览器打开订阅链接，确认 `sites[].api` 类似 `https://<地址>/api/maccms?d=...`。
2. 在该地址后追加 `&ac=list` 再访问。正常应返回 `{"code":1,...}` 并包含 `class` 数组，而不是「未登录或会话已过期」或登录页 HTML。
3. 如果返回 401（表示未登录），可能仍在使用旧版本，请重新构建或拉取新镜像并重启。
4. 如果返回 404 或 410，说明订阅链接已失效，请在页面点「更新」或「生成链接」。

管理页面和管理接口仍然需要登录，不会因为播放器可以读取订阅而失去保护。

### 抓取超时

常见原因是域名无法解析、资源站屏蔽当前网络或响应太慢。Milo 的单次上游请求超时为 12 秒，并会重试一次。请根据页面提示区分「连接超时」「域名解析失败」「连接被拒绝」等情况，再检查资源站和网络。

### 修改分类后，播放器为什么还是旧内容

订阅是生成时保存的一份快照，不会随分类设置自动变化。请按顺序操作：

1. 到对应订阅卡片点「更新」。
2. 回到播放器，重新拉取或切换一次订阅。

订阅链接不会因为更新而改变。

### 卡片提示「旧链接失效」

旧版长链接已经下线，现在使用 `/api/sub/<8位ID>.json` 短链接。点「生成链接」即可；以后修改配置只需点「更新」，链接保持不变。

### 忘记访问口令，或想关闭口令

- **通过环境变量设置**：修改 `.env` 中的 `MILO_ACCESS_PASSWORD` 后重启；清空该变量可恢复无需登录。
- **通过界面设置且仍能登录**：在「访问口令」卡片关闭开关。
- **通过界面设置且无法登录**：停止服务，删除数据目录中的 `auth.json`，再启动服务。

修改或关闭口令后，所有旧登录会话都会失效，需要重新登录。

### 页头为什么没有「退出」按钮

只有「已启用访问口令」并且「当前已登录」时才显示退出按钮：

- 未启用口令时不需要登录，因此不显示。
- 登录页本身不显示。
- 刚打开页面时需要读取登录状态，按钮可能稍后出现。

### 更换域名或 IP 后，订阅还能用吗

订阅的短 ID 和服务端内容仍然保留，但旧链接里的旧域名 / IP 不会自动变成新地址。

请用新域名 / IP 打开 Milo，重新复制订阅链接并填入播放器；也可以手动替换原链接中的域名 / IP，保留后面的 `/api/sub/<id>.json` 不变。

### 清空浏览器缓存后，为什么订阅不能编辑

服务端订阅还在，但浏览器中「订阅与站点」的对应关系被清除了，所以卡片会显示「站点映射缺失」并进入只读状态。导入之前导出的配置备份即可恢复完整编辑能力。

如果只清除了缓存而没有备份，仍可以复制链接、改名或删除订阅，但不能更新内容或编辑站点。

### 可以部署到 Vercel / Netlify 吗

不建议，也无法完整使用。Milo 需要常驻进程和可写磁盘来保存订阅、转发资源站请求；Serverless 平台的文件系统通常是临时的，相关功能会失效。请使用 Docker、VPS、NAS 或普通 Node.js 环境。

## 数据与备份

### 数据存放位置

浏览器端使用 localStorage 键 `milo.store.v1`，保存：

- 站点和分类设置
- 订阅卡片与短 ID 的对应关系
- 界面设置和自定义 jar 地址

换浏览器、换电脑或清除浏览器数据后，都看不到原来的浏览器端配置。

服务端数据目录默认为项目内 `data/`，可用 `MILO_DATA_DIR` 修改；Docker 容器内固定为 `/data`。

| 文件 | 内容 |
| --- | --- |
| `subscriptions.json` | 订阅定义和订阅 JSON 内容 |
| `auth-sessions.json` | 已登录会话登记，退出或改口令后失效 |
| `auth.json` | 界面设置的访问口令哈希与会话签名密钥，仅在界面启用口令后存在 |

订阅链接中的域名 / IP 不会写入订阅文件。文件中使用占位符，播放器请求时再按实际地址替换，所以迁移后短 ID 不变，只需更新链接中的访问地址。

### 备份与迁移

- 只想迁移站点、分类和订阅：使用页面「导出配置」，再在新环境导入。
- 想完整备份服务端状态：停止服务后打包整个数据目录，恢复后再启动 Milo。
- 页面导出的备份不包含访问口令；完整数据目录备份则可能包含 `auth.json`，请妥善保管。
- 删除服务端 `subscriptions.json` 或删除订阅，会使已经分发的链接失效，需要重新生成。

### Docker 数据卷备份

Compose 默认数据卷通常叫 `milo_milo-data`，可在项目目录执行：

```bash
docker run --rm -v milo_milo-data:/data -v "$PWD":/backup alpine \
  tar -czf /backup/milo-data-$(date +%F).tar.gz -C /data .
```

如果启动命令使用的是 `-v milo-data:/data`，把命令中的 `milo_milo-data` 改成 `milo-data`。也可以用 `docker volume ls` 查看实际卷名，或用 `docker volume inspect <卷名>` 查看挂载位置。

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

### 2026-12-14

- 优化 README 结构与表述：合并重复的 Docker、口令和备份说明，补充名词解释与操作顺序，并按故障现象重整常见问题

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
- 订阅列表读取服务端数据并按短 ID 合并，支持订阅改名、编辑站点与「站点映射缺失」只读卡片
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
proxy.ts             全局请求代理：按访问口令做访问控制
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
