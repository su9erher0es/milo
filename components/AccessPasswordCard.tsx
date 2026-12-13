"use client";

import { useEffect, useState } from "react";

type Source = "env" | "settings" | "none";
type Status = { enabled: boolean; source: Source };
type Notice = { tone: "ok" | "error"; text: string } | null;

const STATUS_TEXT: Record<Source, string> = {
  none: "未启用",
  settings: "已启用",
  env: "由环境变量控制",
};

const STATUS_BADGE: Record<Source, string> = {
  none: "badge",
  settings: "badge ok",
  env: "badge warn",
};

/** 访问口令设置卡：开关控制是否启用，口令只保存到服务端数据目录的哈希 */
export default function AccessPasswordCard() {
  const [status, setStatus] = useState<Status | null>(null);
  const [on, setOn] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/settings")
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json() as Promise<Status>;
      })
      .then((data) => {
        if (!alive) return;
        setStatus({ enabled: data.enabled === true, source: data.source ?? "none" });
        setOn(data.enabled === true);
      })
      .catch(() => {
        if (alive) setNotice({ tone: "error", text: "读取口令状态失败，请刷新页面重试" });
      });
    return () => {
      alive = false;
    };
  }, []);

  const locked = status?.source === "env";
  /** 开关与已保存状态不一致：保存前站点的实际保护状态没有变化 */
  const pending = status !== null && on !== status.enabled;
  const canSave =
    status !== null && !locked && !busy && (on ? password.length > 0 : status.enabled);

  const save = async () => {
    if (!canSave) return;
    setNotice(null);

    if (!on) {
      if (!window.confirm("关闭后任何人都能直接打开管理界面，已存口令会被清除。继续？")) return;
    } else {
      if (password.length < 4) {
        setNotice({ tone: "error", text: "新口令至少 4 个字符" });
        return;
      }
      if (password !== confirm) {
        setNotice({ tone: "error", text: "两次输入的口令不一致" });
        return;
      }
      if (!window.confirm("保存后已登录的会话（包括当前页面）会立即失效，需要用新口令重新登录。继续？")) {
        return;
      }
    }

    setBusy(true);
    try {
      const response = await fetch("/api/auth/settings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(on ? { enabled: true, password } : { enabled: false }),
      });
      const data = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setNotice({ tone: "error", text: data.error || "保存失败，请稍后再试" });
        return;
      }
      // 会话已作废：启用时首页会被带到登录页，关闭时首页恢复公开
      window.location.replace("/");
    } catch {
      setNotice({ tone: "error", text: "保存失败：本机服务没有响应" });
    } finally {
      setBusy(false);
    }
  };

  const disabledInput = locked || !on || busy || status === null;

  return (
    <section className="card">
      <div className="section-head">
        <div>
          <h3>访问口令</h3>
          <p className="section-sub">
            {status ? (
              <span className={STATUS_BADGE[status.source]}>
                {STATUS_TEXT[status.source]}
                {pending ? "（待保存）" : ""}
              </span>
            ) : (
              "读取中…"
            )}
          </p>
        </div>
        <label className="switch" title={locked ? "由环境变量 MILO_ACCESS_PASSWORD 控制，界面不可修改" : undefined}>
          <input
            type="checkbox"
            checked={on}
            disabled={locked || busy || status === null}
            onChange={(event) => {
              setOn(event.target.checked);
              setNotice(null);
            }}
          />
          <span className="switch-track" aria-hidden="true" />
          <span className="switch-text">{on ? "已开启" : "已关闭"}</span>
        </label>
      </div>

      <p className="muted small">
        开启后工作台与订阅管理接口需要口令才能进入；订阅 JSON 与 <code>/spider.jar</code> 仍然公开，播放器可免登录拉取。
      </p>

      {locked ? (
        <div className="banner warn">
          当前由环境变量 <code>MILO_ACCESS_PASSWORD</code> 控制，开关与输入框已锁定。请修改环境变量后重启 Milo，界面设置不会覆盖它。
        </div>
      ) : null}

      <label className="field">
        <span>新口令</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={password}
          disabled={disabledInput}
          placeholder={status?.enabled ? "留空表示不修改" : "至少 4 个字符"}
          onChange={(event) => {
            setPassword(event.target.value);
            setNotice(null);
          }}
        />
      </label>

      <label className="field">
        <span>确认口令</span>
        <input
          className="input"
          type="password"
          autoComplete="new-password"
          value={confirm}
          disabled={disabledInput}
          placeholder="再输入一次"
          onChange={(event) => {
            setConfirm(event.target.value);
            setNotice(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void save();
            }
          }}
        />
      </label>

      {status?.enabled && on ? (
        <p className="field-hint">留空表示保持当前口令；填写后立即替换，旧会话全部失效。</p>
      ) : null}

      {notice ? <p className={notice.tone === "ok" ? "notice ok" : "error"}>{notice.text}</p> : null}

      <div className="actions">
        <button
          className={canSave ? "btn primary sm" : "btn sm"}
          type="button"
          disabled={!canSave}
          onClick={() => void save()}
        >
          {busy ? "保存中…" : "保存"}
        </button>
      </div>
    </section>
  );
}
