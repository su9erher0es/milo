"use client";

import { useEffect, useState } from "react";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [next, setNext] = useState("/");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // 只接受站内路径，避免登录后被带到外部地址
  useEffect(() => {
    const target = new URLSearchParams(window.location.search).get("next") ?? "";
    if (target.startsWith("/") && !target.startsWith("//")) setNext(target);
    fetch("/api/auth/status")
      .then((response) => response.json() as Promise<{ enabled?: boolean }>)
      .then((data) => {
        if (data.enabled === false) window.location.replace("/");
      })
      .catch(() => {});
  }, []);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setError(data.error || "登录失败，请稍后再试");
        return;
      }
      window.location.replace(next);
    } catch {
      setError("登录失败：本机服务没有响应");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-page">
      <section className="panel login-card">
        <div className="login-head">
          <img className="brand-mark" src="/icon.svg" alt="觅络 Milo" width={36} height={36} />
          <div>
            <div className="brand-name">觅络 Milo</div>
            <div className="brand-sub">访问口令</div>
          </div>
        </div>

        <h2>需要访问口令</h2>
        <p className="muted small">这个 Milo 已开启访问保护，输入口令后才能进入工作台。</p>

        <form onSubmit={submit}>
          <label className="field">
            <span>访问口令</span>
            <input
              className="input"
              type="password"
              autoFocus
              autoComplete="current-password"
              value={password}
              disabled={busy}
              placeholder="请输入访问口令"
              onChange={(event) => {
                setPassword(event.target.value);
                setError("");
              }}
            />
          </label>
          {error ? <p className="error">{error}</p> : null}
          <button className="btn primary" type="submit" disabled={busy || !password}>
            {busy ? "验证中…" : "进入工作台"}
          </button>
        </form>
      </section>
    </div>
  );
}
