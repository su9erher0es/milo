import fs from "node:fs";
import path from "node:path";
import type { ReactNode } from "react";
import Link from "next/link";
import AuthControls from "@/components/AuthControls";
import { SITE_ADAPTERS } from "@/lib/adapters";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "使用手册 · 觅络 Milo",
  description: "觅络 Milo 的完整使用说明：添加站点、分类整理、生成订阅、影视仓填写、配置项、Ubuntu 部署与常见问题。",
};

/** 读取适配器自带的 README，保证帮助页与适配器说明只有一份内容 */
function readAdapterReadme(id: string) {
  try {
    return fs.readFileSync(path.join(process.cwd(), "lib", "adapters", id, "README.md"), "utf8");
  } catch {
    return "";
  }
}

/** 把行内反引号渲染成代码样式 */
function inline(text: string) {
  return text
    .split(/(`[^`]+`)/)
    .filter(Boolean)
    .map((part, index) =>
      part.startsWith("`") && part.endsWith("`") ? (
        <code key={index}>{part.slice(1, -1)}</code>
      ) : (
        <span key={index}>{part}</span>
      ),
    );
}

/** 极简 Markdown 渲染：标题、无序/有序列表、段落 */
function renderDoc(markdown: string) {
  const nodes: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, index) => <li key={index}>{inline(item)}</li>);
    nodes.push(list.ordered ? <ol key={`list-${nodes.length}`}>{items}</ol> : <ul key={`list-${nodes.length}`}>{items}</ul>);
    list = null;
  };

  markdown.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (!line) {
      flushList();
      return;
    }
    if (line.startsWith("## ")) {
      flushList();
      nodes.push(<h4 key={`h-${index}`}>{line.slice(3)}</h4>);
      return;
    }
    if (line.startsWith("# ")) {
      flushList();
      nodes.push(<h3 key={`h-${index}`}>{line.slice(2)}</h3>);
      return;
    }
    const bullet = line.match(/^[-*]\s+(.*)$/);
    if (bullet) {
      if (list && list.ordered) flushList();
      if (!list) list = { ordered: false, items: [] };
      list.items.push(bullet[1]);
      return;
    }
    const ordered = line.match(/^\d+\.\s+(.*)$/);
    if (ordered) {
      if (list && !list.ordered) flushList();
      if (!list) list = { ordered: true, items: [] };
      list.items.push(ordered[1]);
      return;
    }
    flushList();
    nodes.push(<p key={`p-${index}`}>{inline(line)}</p>);
  });

  flushList();
  return nodes;
}

const TOC = [
  { id: "about", label: "项目是什么" },
  { id: "start", label: "快速开始" },
  { id: "usage", label: "使用流程" },
  { id: "player", label: "影视仓端怎么填" },
  { id: "config", label: "配置项" },
  { id: "deploy", label: "部署到 Ubuntu" },
  { id: "adapters", label: "站点适配说明" },
  { id: "faq", label: "常见问题" },
  { id: "data", label: "数据与备份" },
];

export default function HelpPage() {
  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <img className="brand-mark" src="/icon.svg" alt="觅络 Milo" width={36} height={36} />
          <div>
            <div className="brand-name">觅络 Milo</div>
            <div className="brand-sub">使用手册 · 从添加站点到电视盒子播放</div>
          </div>
        </div>
        <div className="header-right">
          <AuthControls />
          <Link className="btn" href="/">
            返回工作台
          </Link>
        </div>
      </header>

      <main className="help">
        <section className="panel help-card">
          <h2>觅络 Milo 使用手册</h2>
          <p className="help-lede">
            把苹果CMS 资源站整理成自己喜欢的分类菜单，生成一条订阅链接给影视仓 / TVBox 使用。
            所有配置都在本机，不需要注册账号，也不依赖任何云端服务。
          </p>
          <nav className="help-toc" aria-label="目录">
            {TOC.map((item) => (
              <a key={item.id} href={`#${item.id}`}>
                {item.label}
              </a>
            ))}
          </nav>
        </section>

        <section className="panel help-card" id="about">
          <h2>项目是什么</h2>
          <p>
            觅络 Milo 是一个本地运行的 Web 应用：它读取资源站的采集接口，把分类整理成你要的顺序、名字和显示状态，
            再由本机生成一条订阅链接。播放器请求这条链接时，Milo 会把分类规则应用到资源站的返回结果上，
            并顺便转发列表与详情请求。
          </p>
          <ul>
            <li>支持苹果CMS 的 JSON 与 XML 采集接口，常见站点可直接添加。</li>
            <li>分类可以改名、排序、隐藏，也可以把多个分类合并成一个菜单项。</li>
            <li>每个分类都能单独检测第一页是否有数据，方便排查空分类。</li>
            <li>订阅链接由本机生成，盒子访问时按实际地址自动替换域名 / IP。</li>
            <li>站点和分类保存在浏览器本地，订阅定义保存在服务端数据目录，不上传任何服务器。</li>
          </ul>
        </section>

        <section className="panel help-card" id="start">
          <h2>快速开始</h2>
          <h3>1. 准备运行环境</h3>
          <p>
            需要 Node.js 22.5 或更高版本（推荐 22 LTS / 24）。在项目目录执行 <code>npm install</code> 安装依赖。
          </p>
          <h3>2. 启动</h3>
          <ul>
            <li>
              开发模式：执行 <code>npm run dev</code>，浏览器打开 <code>http://localhost:3000</code>。
            </li>
            <li>
              生产模式：先 <code>npm run build</code>，再 <code>npm start</code>；Linux 也可以直接执行 <code>./start.sh</code>。
            </li>
            <li>
              Windows 可以直接双击 <code>dev.cmd</code> 或 <code>start.cmd</code>，后者缺少构建产物时会自动先构建。
            </li>
          </ul>
          <h3>3. 打开页面</h3>
          <p>
            默认监听 <code>0.0.0.0:3000</code>，同局域网的电视盒子也能访问。若只需要本机使用，可把监听地址改成
            <code>127.0.0.1</code>。端口、数据目录和访问口令都可以用环境变量调整，见「配置项」。
          </p>
        </section>

        <section className="panel help-card" id="usage">
          <h2>使用流程</h2>

          <h3>添加站点</h3>
          <p>
            在左侧「站点」点「添加」，填入资源站的采集接口地址，例如 <code>https://example.com/api.php/provide/vod/</code>。
            站点名称会自动识别，也可以手动修改；官网地址可选。保存后站点会出现在左侧列表，可以上下移或拖动排序，
            这个顺序就是订阅里的站点顺序。
          </p>

          <h3>抓取分类</h3>
          <p>
            选中站点后点「抓取分类」（已有分类时是「重新抓取分类」）。Milo 会优先读取接口分类，
            接口拿不到时再尝试解析官网首页菜单；抓取来源与时间会显示在分类列表上方。
            抓取失败会给出中文原因，例如域名解析失败、连接超时、接口没有返回分类等。
          </p>

          <h3>改名、排序与隐藏</h3>
          <ul>
            <li>改名：在分类行的「改名」输入框填写新名字，留空则使用接口原名。</li>
            <li>排序：用每行的 ↑ / ↓，或按住行尾的 ⠿ 拖动；「还原排序」只恢复接口原始顺序，不动改名、隐藏和合并。</li>
            <li>隐藏：关掉该行的「显示」开关，分类不会出现在订阅里；顶部统计会显示当前显示数量。</li>
            <li>批量开关：工具栏的「分类全选 / 取消分类全选」一次打开或关闭所有分类的显示。</li>
          </ul>

          <h3>合并分类</h3>
          <p>
            勾选至少两个分类后点「合并选中」，输入合并后的名称即可。合并项会出现在分类列表里，
            点「展开」可以看到成员，成员仍保留各自的改名与显示状态；需要拆开时点「解除合并」恢复原分类。
            合并项在订阅里表现为一个分类，播放器取列表时 Milo 会并行请求各成员分类并混排结果。
          </p>

          <h3>健康检测</h3>
          <p>
            每行的「检测」按钮会请求该分类第一页，显示「正常 N 条」或「无数据」，失败时给出原因。
            工具栏的「一键检测」会并发 3 个逐个检测全部分类，可以随时停止；检测结果只用于排查，不会写入配置。
          </p>

          <h3>生成与更新订阅</h3>
          <ul>
            <li>在右侧「新建订阅」填名称、勾选要包含的站点，点「生成订阅」得到一条链接，点「复制」粘贴到播放器。</li>
            <li>之后修改站点或分类，要在对应订阅卡片点「更新」，新内容才会写入同一条链接，链接地址保持不变。</li>
            <li>订阅卡片里可以「编辑站点」增减站点、「导出」下载 JSON、「预览 JSON」检查内容。</li>
            <li>订阅卡片出现「站点已变更」或「需更新（格式升级）」时，点「更新」即可同步。</li>
          </ul>

          <h3>备份与恢复</h3>
          <p>
            右侧「备份与恢复」支持导出配置、本地导入和链接导入。导出文件包含站点、分类设置、订阅定义和 jar 设置；
            导入会整体覆盖当前配置，并先自动下载一份当前配置作为回滚备份。订阅链接在恢复后保持不变。
          </p>
        </section>

        <section className="panel help-card" id="player">
          <h2>影视仓端怎么填</h2>
          <ul>
            <li>
              把订阅卡片上复制的链接填入影视仓 / TVBox 的配置地址，形如
              <code>http://192.168.1.10:3000/api/sub/ab12cd34.json</code>。这是示例，以页面上实际复制到的为准。
            </li>
            <li>
              盒子必须能用局域网地址访问到 Milo。请用局域网 IP 打开 Milo 再复制链接，不要用
              <code>localhost</code> 或 <code>127.0.0.1</code>。
            </li>
            <li>
              jar 默认使用本机 <code>/spider.jar</code>，订阅里的 spider 会指向
              <code>http://&lt;当前地址&gt;/spider.jar</code>；如需更换，在「高级：自定义 jar 地址」填写绝对地址，
              或直接替换项目里的 <code>public/spider.jar</code>，再点「更新」。
            </li>
            <li>订阅里的站点顺序与左侧站点列表一致；分类顺序、改名和隐藏状态与分类列表一致。</li>
            <li>改完配置后记得在订阅卡片点「更新」，否则播放器拿到的还是旧内容。</li>
          </ul>
        </section>

        <section className="panel help-card" id="config">
          <h2>配置项</h2>
          <p>
            可以用环境变量或项目根目录的 <code>.env</code> / <code>.env.local</code> 调整，优先级是：
            系统环境变量 &gt; <code>.env.local</code> &gt; <code>.env</code>。可复制 <code>.env.example</code> 为
            <code>.env</code> 后修改。
          </p>
          <ul>
            <li>
              <code>HOST</code>：监听地址，默认 <code>0.0.0.0</code>；改成 <code>127.0.0.1</code> 表示只允许本机访问。
            </li>
            <li>
              <code>PORT</code>：监听端口，默认 <code>3000</code>。
            </li>
            <li>
              <code>MILO_DATA_DIR</code>：数据目录，默认项目内 <code>data/</code>，启动时自动创建；
              里面保存订阅定义和登录会话。
            </li>
            <li>
              <code>MILO_ACCESS_PASSWORD</code>：访问口令，留空表示不鉴权；配置后页面需要登录，
              管理类接口需要会话，订阅 JSON 与 <code>/spider.jar</code> 仍然公开。
            </li>
            <li>
              <code>MILO_DEV_ORIGINS</code>：仅开发模式使用，额外允许的访问来源（逗号分隔），一般不需要。
            </li>
          </ul>
          <p className="muted small">
            访问口令建议使用高强度随机字符串，并把 <code>.env</code> 权限设为 <code>chmod 600</code>；
            修改口令后所有已登录会话立即失效。
          </p>
        </section>

        <section className="panel help-card" id="deploy">
          <h2>部署到 Ubuntu</h2>
          <p>以 Ubuntu 22.04 / 24.04、部署到 <code>/opt/milo</code> 为例，其他 Linux 发行版同理。</p>

          <h3>1. 安装 Node.js</h3>
          <p>
            用 NodeSource 安装 Node 22：添加 NodeSource 源后执行 <code>sudo apt install -y nodejs</code>，
            确认 <code>node -v</code> 不低于 v22.5。
          </p>

          <h3>2. 安装依赖并构建</h3>
          <ul>
            <li>把项目文件放到 <code>/opt/milo</code>，进入目录执行 <code>npm ci</code>。</li>
            <li>
              复制 <code>.env.example</code> 为 <code>.env</code>，按需修改端口、数据目录与访问口令。
            </li>
            <li>执行 <code>npm run build</code> 生成生产构建。</li>
          </ul>

          <h3>3. 启动</h3>
          <p>
            执行 <code>chmod +x start.sh</code> 后运行 <code>./start.sh</code>。脚本会读取 <code>.env</code>、
            自动创建数据目录，缺少构建产物时先构建，然后以生产模式启动。
          </p>

          <h3>4. 用 systemd 常驻</h3>
          <p>
            新建 <code>/etc/systemd/system/milo.service</code>，关键配置是：运行用户、工作目录
            <code>/opt/milo</code>、环境文件 <code>/opt/milo/.env</code>、启动命令
            <code>/usr/bin/node /opt/milo/scripts/serve.mjs start</code>，并设置 <code>Restart=on-failure</code>。
          </p>
          <ul>
            <li>先执行 <code>sudo useradd -r -s /usr/sbin/nologin milo</code> 创建服务用户，并把项目目录交给它。</li>
            <li>
              然后执行 <code>sudo systemctl daemon-reload</code>、<code>sudo systemctl enable --now milo</code> 启动，
              用 <code>sudo systemctl status milo</code> 或 <code>journalctl -u milo -f</code> 查看状态与日志。
            </li>
            <li>更新代码后执行 <code>npm ci &amp;&amp; npm run build</code>，再 <code>sudo systemctl restart milo</code>。</li>
          </ul>

          <h3>5. HTTPS 反向代理与防火墙</h3>
          <p>
            公网访问务必用 Nginx / Caddy 等做 HTTPS 反向代理，转发到 <code>127.0.0.1:3000</code>，并设置
            <code>Host</code>、<code>X-Forwarded-For</code>、<code>X-Forwarded-Proto</code> 三个请求头；
            这样登录 Cookie 才会带 <code>Secure</code>。反代场景下把 <code>HOST</code> 改成
            <code>127.0.0.1</code>，防火墙只放行 80 / 443，不要直接暴露 3000。
          </p>
          <p>
            直接对外提供 3000 时，用 <code>sudo ufw allow 3000/tcp</code> 放行；云服务器还要在控制台安全组放行对应端口。
          </p>
          <p className="muted small">
            不要把本项目部署到 Vercel、Netlify 等 Serverless 平台：订阅写文件、服务端转发抓取都依赖常驻进程与可写磁盘。
          </p>
        </section>

        <section className="panel help-card" id="adapters">
          <h2>站点适配说明</h2>
          <p>
            大多数苹果CMS 资源站用通用规则即可。个别站点需要特殊参数或线路处理，Milo 用适配器解决：
            抓分类时优先使用适配器给出的地址，失败再退回通用写法。下面是已登记站点的说明。
          </p>

          {SITE_ADAPTERS.map((adapter) => {
            const readme = readAdapterReadme(adapter.id);
            return (
              <div className="help-adapter" key={adapter.id}>
                <div className="help-head">
                  <h3>{adapter.name}</h3>
                  <span className="badge">{adapter.hosts.join(" / ")}</span>
                </div>
                <p className="help-lede">{adapter.notes}</p>
                {readme ? (
                  <div className="doc">{renderDoc(readme)}</div>
                ) : (
                  <p className="muted">该适配器暂未提供 README 说明。</p>
                )}
              </div>
            );
          })}
        </section>

        <section className="panel help-card" id="faq">
          <h2>常见问题</h2>

          <h3>JAR 加载失败</h3>
          <p>
            先用手机或电脑浏览器打开 <code>http://&lt;Milo地址&gt;:3000/spider.jar</code>，能下载说明地址没问题；
            打不开就检查端口、防火墙和盒子是否在同一网络。影视仓 3.x 即使只用苹果CMS 直连也会尝试加载 jar，
            jar 为空或不可达就会报错。也可以替换 <code>public/spider.jar</code>，或填写自定义 jar 地址后更新订阅。
          </p>

          <h3>订阅加载失败 / 一直转圈</h3>
          <p>
            多为盒子访问不到 Milo：确认盒子与服务器在同一局域网，订阅链接里用的是局域网 IP 而不是
            <code>localhost</code>，并检查服务器防火墙 / 云安全组是否放行端口。用 HTTPS 反代时，
            证书必须被盒子信任，否则也可能加载失败。
          </p>

          <h3>分类为空</h3>
          <p>
            先看抓取失败的提示：接口地址写错、路径不是 <code>api.php/provide/vod/</code>、需要 <code>/at/xml/</code>
            或站点专属参数，都会导致解析不到分类。西瓜资源等站点请参考上方「站点适配说明」；
            如果接口正常但播放列表为空，可以逐行点「检测」看第一页是否有数据。
          </p>

          <h3>抓取超时</h3>
          <p>
            常见原因是域名解析失败、站点被网络屏蔽或响应太慢。Milo 的单次上游请求超时为 12 秒并会重试一次；
            可以换网络环境重试，或改用同一站点可访问的接口域名。提示里会区分「连接超时」「域名解析失败」
            「连接被拒绝」等原因。
          </p>

          <h3>订阅链接太长 / 旧链接失效</h3>
          <p>
            旧版长链接已经下线，现在订阅链接形如 <code>http://&lt;地址&gt;:3000/api/sub/&lt;8位ID&gt;.json</code>。
            如果卡片显示「旧链接失效」，点「生成链接」即可；之后修改配置只需点「更新」，链接保持不变。
          </p>

          <h3>盒子访问不了 Milo</h3>
          <ul>
            <li>确认订阅链接是局域网 IP，而不是 <code>127.0.0.1</code> / <code>localhost</code>。</li>
            <li>确认手机 / 电脑用同一个地址能打开工作台，再试盒子。</li>
            <li>检查路由器是否开启了访客网络隔离或 AP 隔离，隔离状态下盒子访问不到内网设备。</li>
            <li>Windows 需要放行防火墙的 3000 端口；云服务器需要安全组放行。</li>
          </ul>

          <h3>忘记访问口令 / 想关闭口令</h3>
          <p>
            修改 <code>.env</code> 里的 <code>MILO_ACCESS_PASSWORD</code> 后重启服务即可：改口令会让旧会话立即失效；
            清空该变量则恢复为无需登录。
          </p>
        </section>

        <section className="panel help-card" id="data">
          <h2>数据与备份</h2>
          <h3>数据放在哪</h3>
          <ul>
            <li>
              站点、分类、订阅列表等界面配置保存在浏览器 localStorage（键名 <code>milo.store.v1</code>），
              换浏览器或换电脑看不到原来的配置。
            </li>
            <li>
              服务端数据在数据目录（默认项目内 <code>data/</code>）：<code>subscriptions.json</code> 保存订阅定义，
              <code>auth-sessions.json</code> 保存登录会话。
            </li>
            <li>
              订阅链接里的域名 / IP 不落盘，播放器请求时按实际地址替换，所以迁移后链接只需换地址。
            </li>
          </ul>

          <h3>备份与迁移</h3>
          <ul>
            <li>页面「导出配置」会下载一份 JSON，包含站点、分类、订阅与 jar 设置；「本地导入 / 链接导入」可恢复。</li>
            <li>直接备份服务器时，停服务后打包整个数据目录即可；迁移到新机器后把数据目录放回原位置并重启。</li>
            <li>恢复后订阅链接保持不变；删除 <code>subscriptions.json</code> 会让已分发的订阅链接失效，需要重新生成。</li>
          </ul>
        </section>

        <p className="muted help-foot">
          页面内容与项目根目录的 README 保持一致；适配器说明来自 <code>lib/adapters/&lt;站点&gt;/README.md</code>，
          新增适配器并注册后，本页会自动多出一节。
        </p>
      </main>
    </div>
  );
}
