"use client";

import { useEffect, useRef, useState } from "react";
import { clearClientCache } from "@/lib/client-cache";

/** 本地缓存卡：清理浏览器端的站点、分类与界面设置，服务端订阅与口令保持不动 */
export default function LocalCacheCard() {
  const [open, setOpen] = useState(false);
  const [clearing, setClearing] = useState(false);
  const cancelRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  const confirm = async () => {
    if (clearing) return;
    setClearing(true);
    await clearClientCache();
    window.location.reload();
  };

  return (
    <section className="card">
      <div className="section-head">
        <h3>本地缓存</h3>
      </div>
      <p className="muted small">
        清除浏览器里保存的站点、分类和界面设置；服务端数据目录（<code>data/subscriptions.json</code>）里的订阅定义与访问口令不受影响
      </p>
      <div className="actions">
        <button
          className="btn danger sm"
          type="button"
          disabled={clearing}
          onClick={() => setOpen(true)}
        >
          清除本地缓存
        </button>
      </div>

      {open ? (
        <div
          className="modal-mask"
          onClick={(event) => {
            if (event.target === event.currentTarget) setOpen(false);
          }}
        >
          <div
            className="modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="local-cache-title"
          >
            <h3 id="local-cache-title">确认清除本地缓存？</h3>
            <p className="muted small">只影响当前浏览器，清除后页面会自动刷新。</p>

            <div className="modal-group">
              <p className="modal-label">将被清除</p>
              <ul>
                <li>站点</li>
                <li>分类</li>
                <li>界面设置（如自定义 jar 地址）</li>
                <li>浏览器缓存存储（localStorage、sessionStorage、Cache Storage、Service Worker、IndexedDB）</li>
              </ul>
            </div>

            <div className="modal-group">
              <p className="modal-label">不会被清除</p>
              <ul>
                <li>
                  服务端数据目录（<code>data/subscriptions.json</code>）里的订阅定义与访问口令
                </li>
                <li>已导出的备份文件</li>
              </ul>
            </div>

            <div className="modal-actions">
              <button
                ref={cancelRef}
                className="btn"
                type="button"
                disabled={clearing}
                onClick={() => setOpen(false)}
              >
                取消
              </button>
              <button className="btn danger" type="button" disabled={clearing} onClick={() => void confirm()}>
                {clearing ? "清除中…" : "确认清除"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
