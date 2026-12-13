"use client";

import { useEffect, useState } from "react";

type AuthStatus = { enabled?: boolean; authed?: boolean };

/** 仅当「已启用访问口令且当前已登录」时显示「退出」入口；登录页不引用本组件 */
export default function AuthControls() {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/status")
      .then((response) => response.json() as Promise<AuthStatus>)
      .then((data) => {
        if (alive) setStatus(data);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (status?.enabled !== true || status.authed !== true) return null;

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
    <button className="btn" type="button" disabled={busy} title="退出登录，清除本机会话" onClick={logout}>
      {busy ? "退出中…" : "退出"}
    </button>
  );
}
