# xgzy.tv 适配器

## 匹配方式

`hosts: ["xgzy.tv", "xgzyapi.com"]`，命中这两个域名及其子域名，匹配逻辑在 `lib/adapters/index.ts` 的 `findAdapter`。
`caiji.xgzyapi.com` 归在这里，因为它和 `xgzy.tv` 是同一套资源站的采集接口（`/api.php/provide/vod/`）。

## 现象

- 影视仓里该站没有分类菜单，或分类菜单为空。
- 直接请求 `?ac=list` 拿不到 `class` 字段，只有带 `pg=1` 时分类才完整（43 个）。
- 详情里部分线路点击后无法播放。

## 原因

- 站点模板对 `ac=list` 与 `pg` 的组合有特殊判断：早期实测不带 `pg` 时 `class` 为空，现在仍稳定返回 43 项，因此继续带 `pg=1` 以防模板变化。
- 播放线路里混有网页解析线路 `xigua`（`svip.xgplay20.com/play/...`，HTML 播放页）和直链线路 `xiguam3u8`，影视仓只能播后者。

## 已处理

1. 分类抓取首选 `/from/xiguam3u8/?ac=list&pg=1`（理由见下一节），失败再退回不带 `from` 的地址并带 `pg=1`。
2. class 兜底：影视仓请求 `?ac=list` 且上游响应无 `class` 时，用 Milo 本地分类（含隐藏 / 排序 / 改名）补一份，保证盒子端有分区菜单。
3. 列表与详情条目过滤 HTML 播放页线路，只保留 m3u8 / mp4 等直链；若条目没有任何直链则原样保留。

## `/from/<flag>/` 线路过滤路由

### 原理

苹果CMS 的采集接口支持把线路标记写进路径：`/api.php/provide/vod/from/<flag>/`。`<flag>` 就是播放线路的 `from` 标记（该站为 `xiguam3u8`、`xigua`）。服务端按 `flag` 过滤后再输出，因此：

- 带 `from/xiguam3u8/`：每条记录的 `vod_play_from` 只有 `xiguam3u8`，`vod_play_url` 里全是 m3u8 直链。
- 不带 `from`：返回该资源的所有线路，`vod_play_from` 形如 `xigua,xiguam3u8`，混有 HTML 播放页线路。

### 实测对比（本机实测）

| 地址 | 耗时 | 字节 | class | list | 样本 `vod_play_from` |
| --- | --- | --- | --- | --- | --- |
| `?ac=list&pg=1` | 413ms | 6660 | 43 | 20 | `xigua,xiguam3u8` |
| `/from/xiguam3u8/?ac=list&pg=1` | 231ms | 6540 | 43 | 20 | `xiguam3u8` |
| `/from/xiguam3u8/?ac=list` | 229ms | 6538 | 43 | 20 | `xiguam3u8` |
| `/from/xiguam3u8/?ac=detail&pg=1` | 412ms | 124065 | 0 | 20 | `xiguam3u8`（地址均为 `svip.xgplay*.com/.../index.m3u8`） |

连续各请求 5 次：两者都是 5/5 成功，耗时 227–250ms，没有稳定性差异；返回结构完全一致（`code/page/pagecount/total/list/class`），区别只在播放线路是否被服务端过滤。

### 结论与用法

- 结构与速度没有差别，`/from/xiguam3u8/` 的唯一收益是**服务端就剔除 HTML 播放线路**，减少本地过滤和播放器误选线路，因此作为适配器的首选取分类地址。
- 播放器请求详情仍走站点原始地址（Milo 的 `/api/maccms` 转发），所以详情侧继续由 `stripHtmlPlayGroups` 兜底过滤。
- 站点 API 地址里已经带 `/from/<flag>/` 时不会再重复拼接。

## XML 采集接口（caiji.xgzyapi.com）

### 现象

添加 `https://caiji.xgzyapi.com/api.php/provide/vod/at/xml/` 后，抓分类报「请求超时：目标站点在规定时间内没有响应」，分类为空。

### 原因

1. 该地址是苹果CMS 的 XML 输出路由（路径里的 `/at/xml`），返回的是 `<rss><list><video>` 而不是 JSON；早期 Milo 只按 JSON 解析，所以就算连通也拿不到分类。
2. 本机网络实际不可达：`caiji.xgzyapi.com` 的 DNS 返回 `2a03:2880:f117:83:face:b00c:0:25de`、`199.59.149.238`（Facebook / bitly 段，疑似 DNS 污染），TCP 443/80 均 12 秒超时。这是本机网络环境问题，不是站点限制，也不是解析格式问题。

### 已处理

1. 采集通道按响应内容自动识别 JSON / XML：`lib/maccms-xml.ts` 的 `looksLikeXml` / `parseMaccmsXml` 把 XML 转成与 JSON 接口一致的字段，隐藏、排序、改名与线路过滤对 XML 站点同样生效。
2. 代理转发 `/api/maccms` 支持 XML 出参：站点在订阅里输出 `type: 0`（XML 源），播放器请求时用 `buildMaccmsXml` 回写 XML；JSON 站点仍是 `type: 1`。
3. 抓分类的超时从 8 秒放宽到 12 秒，并在连接超时/无响应时自动重试一次。
4. 由 API 地址推断格式（`/at/xml` → XML），抓取成功后以实际响应内容为准修正，写入站点的 `apiFormat`。

### 验证方式

- 任意可达的苹果CMS XML 接口加到 Milo：能抓到分类，`apiFormat = xml`，订阅里该站点 `type: 0`。
- 请求 `/api/maccms?...&ac=list` 应返回 `content-type: text/xml`，`<class>` 项数 = 分类总数减去隐藏项，改名同步反映在 `<ty>` 文本里。
- 本机网络对 `caiji.xgzyapi.com` 仍会报连接超时（DNS 污染），换网络环境或改用同站的 JSON 接口 `https://xgzy.tv/api.php/provide/vod/` 即可。

## 验证方式

- 抓分类应得到 43 项；代理 `ac=list` 应带 `class`，项数 = 43 减去隐藏项（当前为 42）。
- `ac=detail&ids=<id>` 返回的 `vod_play_from` 只应包含 `xiguam3u8` 之类直链，不应出现单独的 `xigua`。
- 隐藏或改名某个分类后重新请求 `ac=list`，`type_name` 与项数应同步变化。

## 未覆盖

首页菜单兜底沿用通用解析（`categoriesFromHomepage`）；该站栏目链接格式与通用规则一致，未单独实现。播放与封面依赖其第三方域名（`xgplay20.com`、`xiguazypic.com`），域名变动需重新适配。
