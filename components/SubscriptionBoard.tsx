"use client";

import { useEffect, useState } from "react";
import { newId } from "@/lib/id";
import {
  ORIGIN_TOKEN,
  SUBSCRIPTION_VERSION,
  buildSubscription,
  defaultSubscriptionName,
  guideSites,
  subscriptionJson,
  subscriptionLink,
} from "@/lib/sub";
import { removeStoredSubscription, saveStoredSubscription } from "@/lib/sub-api";
import type { Guide, Site } from "@/lib/types";

type Props = {
  sites: Site[];
  guides: Guide[];
  currentSiteId: string;
  origin: string;
  jarUrl: string;
  onChangeJarUrl: (value: string) => void;
  onAddGuide: (guide: Guide) => void;
  onUpdateGuide: (guide: Guide) => void;
  onRemoveGuide: (id: string) => void;
};

export default function SubscriptionBoard({
  sites,
  guides,
  currentSiteId,
  origin,
  jarUrl,
  onChangeJarUrl,
  onAddGuide,
  onUpdateGuide,
  onRemoveGuide,
}: Props) {
  const [newName, setNewName] = useState("");
  const [newSiteIds, setNewSiteIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState("");
  const [draftSiteIds, setDraftSiteIds] = useState<string[]>([]);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState("");
  const [publishOrigin, setPublishOrigin] = useState("");
  /** 回环地址打开且识别不到局域网 IP：链接只能退回当前地址，界面给出提示 */
  const [ipFallback, setIpFallback] = useState(false);

  // 用 localhost 打开页面时，电视盒子访问不到；自动换成局域网地址生成链接
  useEffect(() => {
    if (!origin) return;
    if (!/^(localhost|127\.0\.0\.1|\[::1\])$/i.test(window.location.hostname)) {
      setPublishOrigin(origin);
      setIpFallback(false);
      return;
    }
    let alive = true;
    fetch("/api/network")
      .then((response) => response.json() as Promise<{ addresses?: string[] }>)
      .then((data) => {
        if (!alive) return;
        const ip = data.addresses?.[0];
        if (!ip) {
          setPublishOrigin(origin);
          setIpFallback(true);
          return;
        }
        const port = window.location.port ? `:${window.location.port}` : "";
        setPublishOrigin(`http://${ip}${port}`);
        setIpFallback(false);
      })
      .catch(() => {
        if (!alive) return;
        setPublishOrigin(origin);
        setIpFallback(true);
      });
    return () => {
      alive = false;
    };
  }, [origin]);

  // 订阅名默认按当前时间生成，用户不用手填
  useEffect(() => {
    setNewName(defaultSubscriptionName());
  }, []);

  // 选中站点时自动加入“新建订阅”的勾选，选中即可直接生成
  useEffect(() => {
    if (!currentSiteId) return;
    setNewSiteIds((current) => (current.includes(currentSiteId) ? current : [...current, currentSiteId]));
  }, [currentSiteId]);

  const toggle = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  const draftJson = (name: string, siteIds: string[]): string =>
    subscriptionJson(
      { id: "draft", name, siteIds, shortId: "", createdAt: 0, syncedAt: 0, jsonVersion: SUBSCRIPTION_VERSION },
      sites,
      ORIGIN_TOKEN,
      jarUrl,
    );

  const create = async (name: string, siteIds: string[]): Promise<boolean> => {
    const trimmed = name.trim() || defaultSubscriptionName();
    if (siteIds.length === 0) {
      setError("至少勾选一个站点");
      return false;
    }
    try {
      const saved = await saveStoredSubscription({ name: trimmed, json: draftJson(trimmed, siteIds) });
      onAddGuide({
        id: newId(),
        name: trimmed,
        siteIds,
        shortId: saved.id,
        createdAt: Date.now(),
        syncedAt: Date.now(),
        jsonVersion: SUBSCRIPTION_VERSION,
      });
      setError("");
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    }
  };

  const createNew = async () => {
    if (await create(newName, newSiteIds)) setNewName(defaultSubscriptionName());
  };

  const startEdit = (guide: Guide) => {
    if (editingId === guide.id) {
      setEditingId("");
      return;
    }
    setEditingId(guide.id);
    // 只勾选仍然存在的站点，避免保存时带上已删除的 id
    setDraftSiteIds(guide.siteIds.filter((id) => sites.some((site) => site.id === id)));
    setError("");
  };

  /** 草稿站点与已保存站点是否不同 */
  const sitesChanged = (guide: Guide): boolean => {
    const sorted = (ids: string[]) => [...ids].sort().join(",");
    return sorted(guide.siteIds) !== sorted(draftSiteIds);
  };

  /** 保存某条订阅的站点增减：沿用原链接，只替换内容 */
  const saveSites = async (guide: Guide) => {
    if (draftSiteIds.length === 0) {
      setError("至少保留一个站点");
      return;
    }
    const next: Guide = { ...guide, siteIds: draftSiteIds };
    if (!guide.shortId) {
      // 旧数据还没有生成链接：先记住站点，再点「生成链接」
      onUpdateGuide(next);
      setEditingId("");
      setError("");
      return;
    }
    setBusyId(guide.id);
    try {
      const saved = await saveStoredSubscription({
        id: guide.shortId,
        name: guide.name,
        json: draftJson(guide.name, draftSiteIds),
      });
      onUpdateGuide({ ...next, shortId: saved.id, syncedAt: Date.now(), jsonVersion: SUBSCRIPTION_VERSION });
      setEditingId("");
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId("");
    }
  };

  const sync = async (guide: Guide) => {
    setBusyId(guide.id);
    try {
      const saved = await saveStoredSubscription({
        id: guide.shortId || undefined,
        name: guide.name,
        json: draftJson(guide.name, guide.siteIds),
      });
      onUpdateGuide({ ...guide, shortId: saved.id, syncedAt: Date.now(), jsonVersion: SUBSCRIPTION_VERSION });
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId("");
    }
  };

  const remove = async (guide: Guide) => {
    if (!window.confirm(`删除订阅「${guide.name}」？`)) return;
    onRemoveGuide(guide.id);
    if (guide.shortId) await removeStoredSubscription(guide.shortId);
  };

  const copy = async (guide: Guide) => {
    if (!guide.shortId || !publishOrigin) return;
    const link = subscriptionLink(publishOrigin, guide.shortId);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(guide.id);
      window.setTimeout(() => setCopiedId((current) => (current === guide.id ? "" : current)), 1500);
    } catch {
      window.prompt("自动复制失败，请手动复制链接：", link);
    }
  };

  const download = (guide: Guide) => {
    if (!publishOrigin) return;
    const blob = new Blob([JSON.stringify(buildSubscription(guide, sites, publishOrigin, jarUrl), null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${guide.name.replace(/[\\/:*?"<>|]/g, "_") || "milo"}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const hasLegacy = guides.some((guide) => !guide.shortId);

  return (
    <div className="stack">
      <div className="hint">
        订阅默认使用本机 <code>/spider.jar</code>，展开下面的「高级」可改成自定义 jar 地址。
      </div>

      <details className="advanced">
        <summary>高级：自定义 jar 地址</summary>
        <input
          className="input mono"
          value={jarUrl}
          onChange={(event) => onChangeJarUrl(event.target.value)}
          placeholder="留空 = 使用本机 /spider.jar"
        />
        <p className="muted small">
          留空就用本机 <code>/spider.jar</code>；填写后改用该地址。改完对已生成的订阅需点「更新」才生效。
        </p>
      </details>

      {publishOrigin && origin && publishOrigin !== origin ? (
        <div className="hint">
          当前用本机回环地址打开，订阅链接已自动改用局域网地址 <code>{publishOrigin}</code>，方便电视盒子访问。
        </div>
      ) : null}

      {ipFallback ? (
        <div className="banner warn">
          没能自动识别本机局域网 IP，订阅链接仍是 <code>{origin}</code>。请改用局域网地址（例如{" "}
          <code>http://192.168.1.10:3000</code>）打开 Milo 后再复制。
        </div>
      ) : null}

      {hasLegacy ? (
        <div className="banner warn">
          订阅链接已改由本机生成，旧版长链接已失效。请在下方对应订阅点「生成链接」。
        </div>
      ) : null}

      <section className="card">
        <div className="section-head">
          <div>
            <h3>新建订阅</h3>
            <p className="section-sub">勾选站点生成，可多选；站点之后还能在订阅列表里增减。</p>
          </div>
        </div>
        <label className="field">
          <span>订阅名称</span>
          <input
            className="input"
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="例如：客厅电视"
          />
        </label>
        {sites.length === 0 ? (
          <p className="muted small">先在左侧添加站点。</p>
        ) : (
          <div className="check-list">
            {sites.map((site) => (
              <label className="check-item" key={site.id}>
                <input
                  type="checkbox"
                  checked={newSiteIds.includes(site.id)}
                  onChange={() => setNewSiteIds((current) => toggle(current, site.id))}
                />
                <span className="check-name">{site.name}</span>
                <em>{site.categories.filter((category) => !category.hidden).length} 个分类</em>
              </label>
            ))}
          </div>
        )}
        <div className="actions">
          <button className="btn" type="button" onClick={() => setNewSiteIds(sites.map((site) => site.id))}>
            全选
          </button>
          <button className="btn" type="button" onClick={() => setNewSiteIds([])}>
            清空
          </button>
          <button className="btn primary" type="button" onClick={createNew} disabled={sites.length === 0}>
            生成订阅
          </button>
        </div>
      </section>

      {error ? <p className="error">{error}</p> : null}

      <section className="card">
        <div className="section-head">
          <div>
            <h3>订阅列表</h3>
            <p className="section-sub">{guides.length} 条</p>
          </div>
        </div>

        {guides.length === 0 ? (
          <p className="muted small">还没有订阅。</p>
        ) : (
          <div className="sub-list">
            {guides.map((guide) => {
              const list = guideSites(guide, sites);
              const latest = list.reduce((max, site) => Math.max(max, site.updatedAt || 0), 0);
              const stale = Boolean(guide.shortId) && latest > (guide.syncedAt || 0);
              const outdated = guide.jsonVersion !== SUBSCRIPTION_VERSION;
              const link = guide.shortId && publishOrigin ? subscriptionLink(publishOrigin, guide.shortId) : "";
              return (
                <article className="sub-card" key={guide.id}>
                  <div className="sub-head">
                    <strong className="sub-name" title={guide.name}>
                      {guide.name}
                    </strong>
                    <div className="sub-actions">
                      <button
                        className="btn sm"
                        type="button"
                        disabled={busyId === guide.id || list.length === 0}
                        onClick={() => sync(guide)}
                      >
                        {busyId === guide.id ? "处理中…" : guide.shortId ? "更新" : "生成链接"}
                      </button>
                      <button
                        className="btn sm"
                        type="button"
                        disabled={sites.length === 0}
                        onClick={() => startEdit(guide)}
                      >
                        {editingId === guide.id ? "收起站点" : "编辑站点"}
                      </button>
                      <button className="btn sm danger" type="button" onClick={() => remove(guide)}>
                        删除
                      </button>
                    </div>
                    <div className="sub-meta">
                      {guide.shortId ? <span className="badge ok">已生成</span> : <span className="badge old">旧链接失效</span>}
                      {outdated ? <span className="badge warn">需更新（格式升级）</span> : null}
                      {stale ? <span className="badge warn">站点已变更</span> : null}
                      {list.length > 1 ? <span className="badge">{list.length} 个站点</span> : null}
                      {list.length < guide.siteIds.length ? <span className="badge warn">部分站点已删除</span> : null}
                    </div>
                  </div>

                  <p
                    className="sub-sites"
                    title={list.length > 0 ? list.map((site) => site.name).join(" · ") : undefined}
                  >
                    {list.map((site) => site.name).join(" · ") || "没有可用站点"}
                  </p>

                  {editingId === guide.id ? (
                    <>
                      <div className="check-list">
                        {sites.map((site) => (
                          <label className="check-item" key={site.id}>
                            <input
                              type="checkbox"
                              checked={draftSiteIds.includes(site.id)}
                              onChange={() => setDraftSiteIds((current) => toggle(current, site.id))}
                            />
                            <span className="check-name">{site.name}</span>
                            <em>{site.categories.filter((category) => !category.hidden).length} 个分类</em>
                          </label>
                        ))}
                      </div>
                      <div className="actions">
                        <button
                          className="btn sm"
                          type="button"
                          onClick={() => setDraftSiteIds(sites.map((site) => site.id))}
                        >
                          全选
                        </button>
                        <button className="btn sm" type="button" onClick={() => setDraftSiteIds([])}>
                          清空
                        </button>
                        <button
                          className={sitesChanged(guide) ? "btn is-dirty sm" : "btn sm"}
                          type="button"
                          disabled={busyId === guide.id || !sitesChanged(guide)}
                          onClick={() => saveSites(guide)}
                        >
                          {busyId === guide.id ? "保存中…" : "保存站点"}
                        </button>
                        <button className="btn sm" type="button" onClick={() => setEditingId("")}>
                          取消
                        </button>
                      </div>
                      <p className="muted small">
                        {guide.shortId
                          ? "保存后沿用原订阅链接，地址不变，只更新订阅内容。"
                          : "这份订阅还没有生成链接，保存后再点「生成链接」。"}
                      </p>
                    </>
                  ) : null}

                  {guide.shortId ? (
                    <div className="link-row">
                      <input
                        className="input mono"
                        readOnly
                        value={link}
                        onFocus={(event) => event.currentTarget.select()}
                      />
                      <button className="btn accent sm" type="button" onClick={() => copy(guide)}>
                        {copiedId === guide.id ? "已复制" : "复制"}
                      </button>
                      <button className="btn sm" type="button" onClick={() => download(guide)}>
                        导出
                      </button>
                    </div>
                  ) : (
                    <p className="error">旧版长链接已失效，点「生成链接」获取新的订阅链接。</p>
                  )}

                  {list.length > 0 ? (
                    <details className="preview">
                      <summary>预览 JSON</summary>
                      <pre className="json">{JSON.stringify(buildSubscription(guide, sites, publishOrigin, jarUrl), null, 2)}</pre>
                    </details>
                  ) : null}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
