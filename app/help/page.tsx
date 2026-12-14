import fs from "node:fs";
import path from "node:path";
import Link from "next/link";
import AuthControls from "@/components/AuthControls";
import { renderMarkdown } from "@/lib/markdown";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "使用手册 · 觅络 Milo",
  description: "觅络 Milo 的完整使用说明：添加站点、分类整理、生成订阅、影视仓填写、配置项、部署与常见问题。",
};

/** 帮助页直接渲染项目根目录的 README.md，保证站内文档与仓库文档只有一份内容 */
function readReadme(): string {
  try {
    return fs.readFileSync(path.join(process.cwd(), "README.md"), "utf8");
  } catch {
    return "";
  }
}

export default function HelpPage() {
  const markdown = readReadme();

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <img className="brand-mark" src="/icon.svg" alt="觅络 Milo" width={36} height={36} />
          <div className="brand-text">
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
          {markdown ? (
            <div className="doc help-doc">{renderMarkdown(markdown)}</div>
          ) : (
            <p className="error">未能读取项目根目录的 README.md，请确认该文件存在后刷新页面。</p>
          )}
        </section>
      </main>
    </div>
  );
}
