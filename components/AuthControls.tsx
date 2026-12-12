"use client";

import { useEffect, useState } from "react";

/** 仅当配置了访问口令时显示「退出」入口 */
export default function AuthControls() {
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/status")
      .then((response) => response.json() as Promise<{ enabled?: boolean }>)
      .then((data) => {
        if (alive) setEnabled(data.enabled === true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!enabled) return null;

  const logout = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      window.location.replace("/login");
    }
  };

  return (
    <button className="btn sm" type="button" disabled={busy} title="退出登录，清除本机会话" onClick={logout}>
      {busy ? "退出中…" : "退出"}
    </button>
  );
}
