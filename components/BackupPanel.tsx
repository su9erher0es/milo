"use client";

import { useRef, useState } from "react";
import {
  backupFileName,
  buildBackup,
  parseBackup,
  restoreSubscriptions,
  type BackupSummary,
} from "@/lib/backup";
import { proxyFetch } from "@/lib/proxy";
import type { Store } from "@/lib/types";

type Props = {
  store: Store;
  onRestore: (store: Store) => void;
};

type Notice = { tone: "ok" | "error"; text: string } | null;

function download(fileName: string, payload: unknown) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function describe(summary: BackupSummary): string {
  const exported = summary.exportedAt
    ? new Date(summary.exportedAt).toLocaleString()
    : "未知时间";
  return [
    `导出时间：${exported}`,
    `站点：${summary.sites} 个（分类 ${summary.categories} 个，其中合并项 ${summary.merged} 个）`,
    `订阅：${summary.guides} 条（订阅链接保持不变）`,
    `jar：${summary.jarUrl.trim() || "使用本机 /spider.jar"}`,
  ].join("\n");
}

export default function BackupPanel({ store, onRestore }: Props) {
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");
  const [linkOpen, setLinkOpen] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [rollback, setRollback] = useState<Store | null>(null);
  const input = useRef<HTMLInputElement | null>(null);

  const exportNow = (prefix: string) => {
    download(backupFileName(prefix), buildBackup(store));
  };

  const applyStore = async (target: Store, succeedText: string): Promise<boolean> => {
    setBusy(true);
    try {
      const { guides, failed } = await restoreSubscriptions(target);
      if (failed.length > 0) {
        setNotice({ tone: "error", text: `恢复失败：${failed.join("；")}。可点「退回导入前配置」` });
        return false;
      }
      onRestore({ ...target, guides });
      setNotice({ tone: "ok", text: succeedText });
      return true;
    } finally {
      setBusy(false);
    }
  };

  /** 文件与链接导入共用：校验 → 摘要确认 → 自动回滚备份 → 覆盖；返回是否真的写入 */
  const importText = async (text: string): Promise<boolean> => {
    const parsed = parseBackup(text);
    if (!parsed.ok) {
      setNotice({ tone: "error", text: `导入失败：${parsed.error}` });
      return false;
    }
    const confirmed = window.confirm(
      `将用这份配置整体覆盖当前数据：\n\n${describe(parsed.summary)}\n\n覆盖前会先下载一份当前配置作回滚备份。继续？`,
    );
    if (!confirmed) return false;

    // 先导出当前配置做回滚文件，再覆盖
    setRollback(store);
    exportNow("milo-回滚备份");

    return applyStore(
      parsed.store,
      `已恢复 ${parsed.summary.sites} 个站点、${parsed.summary.guides} 条订阅，订阅链接保持不变`,
    );
  };

  const importFile = async (file: File) => {
    await importText(await file.text());
  };

  const importLink = async () => {
    const target = link.trim();
    if (!/^https?:\/\/\S+$/i.test(target)) {
      setNotice({ tone: "error", text: "链接需以 http:// 或 https:// 开头" });
      return;
    }
    setNotice(null);
    setDownloading(true);
    try {
      const result = await proxyFetch(target);
      if (!result.ok) {
        setNotice({
          tone: "error",
          text: `下载备份失败：${result.error || `目标返回 HTTP ${result.status}`}`,
        });
        return;
      }
      if (!result.text.trim()) {
        setNotice({ tone: "error", text: "下载备份失败：返回内容为空" });
        return;
      }
      if (await importText(result.text)) {
        setLinkOpen(false);
        setLink("");
      }
    } catch (error) {
      setNotice({
        tone: "error",
        text: `下载备份失败：${error instanceof Error ? error.message : String(error)}`,
      });
    } finally {
      setDownloading(false);
    }
  };

  const onPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setNotice(null);
    try {
      await importFile(file);
    } catch (error) {
      setNotice({ tone: "error", text: `导入失败：${error instanceof Error ? error.message : String(error)}` });
    }
  };

  return (
    <section className="card">
      <div className="section-head">
        <h3>备份与恢复</h3>
        <div className="actions">
          <button className="btn sm" type="button" disabled={busy || downloading} onClick={() => exportNow("milo-配置备份")}>
            导出配置
          </button>
          <button
            className="btn sm"
            type="button"
            disabled={busy || downloading}
            onClick={() => input.current?.click()}
          >
            本地导入
          </button>
          <button
            className={linkOpen ? "btn sm is-dirty" : "btn sm"}
            type="button"
            aria-expanded={linkOpen}
            disabled={busy || downloading}
            onClick={() => {
              setLinkOpen((open) => !open);
              setNotice(null);
            }}
          >
            链接导入
          </button>
        </div>
      </div>

      <p className="muted small">
        导出包含站点、分类、订阅与 jar 设置；导入会整体覆盖当前配置，订阅链接保持不变。
      </p>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        onChange={onPick}
      />

      {linkOpen ? (
        <div className="link-row">
          <input
            className="input mono"
            value={link}
            autoFocus
            placeholder="粘贴备份 JSON 的链接，例如 https://example.com/milo-配置备份.json"
            disabled={downloading || busy}
            onChange={(event) => {
              setLink(event.target.value);
              setNotice(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void importLink();
              }
            }}
          />
          <button
            className="btn accent sm"
            type="button"
            disabled={downloading || busy || !link.trim()}
            onClick={() => void importLink()}
          >
            {downloading ? "下载中…" : "确认导入"}
          </button>
        </div>
      ) : null}

      {notice ? <p className={notice.tone === "ok" ? "notice ok" : "error"}>{notice.text}</p> : null}

      {rollback ? (
        <button
          className="btn sm"
          type="button"
          disabled={busy}
          onClick={() => applyStore(rollback, "已退回导入前的配置")}
          title="重新导入刚才自动下载的回滚备份内容"
        >
          退回导入前配置
        </button>
      ) : null}
    </section>
  );
}
