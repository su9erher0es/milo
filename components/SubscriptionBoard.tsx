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
import {
  listStoredSubscriptions,
  removeStoredSubscription,
  renameStoredSubscription,
  saveStoredSubscription,
  type StoredSubscriptionSummary,
} from "@/lib/sub-api";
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

function formatTime(value: number): string {
  return value ? new Date(value).toLocaleString() : "未知";
}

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
  /** 服务端 data/subscriptions.json 里的订阅：本地没有站点映射的条目补在列表末尾展示 */
  const [serverItems, setServerItems] = useState<StoredSubscriptionSummary[]>([]);
  const [serverLoading, setServerLoading] = useState(true);
  /** 所有订阅共用的名称草稿，键为本地订阅 id 或服务端订阅短 id；没有草稿时显示已保存的名字 */
  const [nameDrafts, setNameDrafts] = useState<Record<string, string>>({});
  /** 正在保存名称的那条订阅（本地 id 或短 id），与「更新」的 busyId 分开，互不影响按钮文案 */
  const [savingNameId, setSavingNameId] = useState("");

  // 页面加载即读取服务端订阅，再按短 id 与本地记录合并，清空浏览器缓存后列表仍然完整
  useEffect(() => {
    let alive = true;
    listStoredSubscriptions()
      .then((items) => {
        if (alive) setServerItems(items);
      })
      .catch((err: unknown) => {
        if (alive) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (alive) setServerLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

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

  /** 名称输入框的当前值：有草稿用草稿，否则用已保存的名字 */
  const nameDraft = (key: string, saved: string): string => nameDrafts[key] ?? saved;

  /** 有改动且非空才算“可保存”，空白名称不允许覆盖已保存的名字 */
  const nameChanged = (key: string, saved: string): boolean => {
    const draft = (nameDrafts[key] ?? saved).trim();
    return draft !== "" && draft !== saved;
  };

  const editName = (key: string, value: string) => {
    setNameDrafts((current) => ({ ...current, [key]: value }));
  };

  const dropNameDraft = (key: string) => {
    setNameDrafts((current) => {
      if (current[key] === undefined) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  /** 失焦时丢掉空草稿，避免输入框停在空内容上、看不到已保存的名字 */
  const dropEmptyDraft = (key: string) => {
    setNameDrafts((current) => {
      const draft = current[key];
      if (draft === undefined || draft.trim() !== "") return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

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
    dropNameDraft(guide.id);
    if (guide.shortId) {
      await removeStoredSubscription(guide.shortId);
      // 服务端记录已删除，同步移除服务端列表里的同一条，避免它以只读卡片“复活”
      setServerItems((current) => current.filter((item) => item.id !== guide.shortId));
    }
  };

  const copyLink = async (key: string, shortId: string) => {
    if (!shortId || !publishOrigin) return;
    const link = subscriptionLink(publishOrigin, shortId);
    try {
      await navigator.clipboard.writeText(link);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((current) => (current === key ? "" : current)), 1500);
    } catch {
      window.prompt("自动复制失败，请手动复制链接：", link);
    }
  };

  /**
   * 本地订阅改名：先更新本地 guide 名称；已生成链接的再 PATCH 服务端定义与 payload，
   * 订阅链接与站点保持不变。PATCH 失败时保留本地名字并提示，点「更新」会再写入一次。
   */
  const saveName = async (guide: Guide) => {
    const name = nameDraft(guide.id, guide.name).trim();
    if (!name || name === guide.name) return;
    setSavingNameId(guide.id);
    let savedName = name;
    let failure = "";
    if (guide.shortId) {
      try {
        savedName = (await renameStoredSubscription(guide.shortId, name)).name;
      } catch (err) {
        failure = `名称已保存到本地，但同步服务端失败：${
          err instanceof Error ? err.message : String(err)
        }。点「更新」可重新写入。`;
      }
    }
    onUpdateGuide({ ...guide, name: savedName });
    dropNameDraft(guide.id);
    setError(failure);
    setSavingNameId("");
  };

  /**
   * 服务端条目改名：PATCH 写回后同步列表显示，订阅链接与站点不变。
   * 这类条目不经过父组件的 guides，只更新本地的服务端摘要。
   */
  const saveServerName = async (item: StoredSubscriptionSummary) => {
    const name = nameDraft(item.id, item.name).trim();
    if (!name || name === item.name) return;
    setSavingNameId(item.id);
    try {
      const saved = await renameStoredSubscription(item.id, name);
      setServerItems((current) =>
        current.map((entry) =>
          entry.id === item.id ? { ...entry, name: saved.name, updatedAt: saved.updatedAt } : entry,
        ),
      );
      dropNameDraft(item.id);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingNameId("");
    }
  };

  const removeServerItem = async (item: StoredSubscriptionSummary) => {
    if (!window.confirm(`删除订阅「${item.name}」？删除后这条订阅链接立即失效。`)) return;
    await removeStoredSubscription(item.id);
    setServerItems((current) => current.filter((entry) => entry.id !== item.id));
    dropNameDraft(item.id);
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

  // 与浏览器本地记录按短 id 合并：本地有站点映射的照旧可更新/编辑站点，
  // 只在服务端存在的条目追加在同一列表末尾，避免出现第二份订阅列表
  const localShortIds = new Set(guides.map((guide) => guide.shortId).filter((id) => id !== ""));
  const serverOnly = serverItems.filter((item) => !localShortIds.has(item.id));
  const totalCount = guides.length + serverOnly.length;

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
            <p className="section-sub">{totalCount} 条</p>
          </div>
        </div>

        {totalCount === 0 ? (
          <p className="muted small">{serverLoading ? "正在读取服务端订阅…" : "还没有订阅。"}</p>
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
                    <input
                      className="input sub-name-input"
                      value={nameDraft(guide.id, guide.name)}
                      maxLength={100}
                      aria-label={`订阅名称：${guide.name}`}
                      onChange={(event) => editName(guide.id, event.target.value)}
                      onBlur={() => dropEmptyDraft(guide.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void saveName(guide);
                        }
                      }}
                    />
                    <div className="sub-actions">
                      <button
                        className={nameChanged(guide.id, guide.name) ? "btn is-dirty sm" : "btn sm"}
                        type="button"
                        disabled={savingNameId === guide.id || !nameChanged(guide.id, guide.name)}
                        onClick={() => void saveName(guide)}
                      >
                        {savingNameId === guide.id ? "保存中…" : "保存"}
                      </button>
                      <button
                        className="btn sm"
                        type="button"
                        disabled={busyId === guide.id || savingNameId === guide.id || list.length === 0}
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
                          disabled={
                            busyId === guide.id || savingNameId === guide.id || !sitesChanged(guide)
                          }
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
                      <button
                        className="btn accent sm"
                        type="button"
                        onClick={() => void copyLink(guide.id, guide.shortId)}
                      >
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

            {/* 只在服务端、浏览器里没有站点映射的订阅：名称可改、链接可复制、可删除，但无法更新内容 */}
            {serverOnly.map((item) => {
              const draft = nameDraft(item.id, item.name);
              const dirty = nameChanged(item.id, item.name);
              return (
                <article className="sub-card" key={item.id}>
                  <div className="sub-head">
                    <input
                      className="input sub-name-input"
                      value={draft}
                      maxLength={100}
                      aria-label={`订阅名称：${item.name}`}
                      onChange={(event) => editName(item.id, event.target.value)}
                      onBlur={() => dropEmptyDraft(item.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          void saveServerName(item);
                        }
                      }}
                    />
                    <div className="sub-actions">
                      <button
                        className={dirty ? "btn is-dirty sm" : "btn sm"}
                        type="button"
                        disabled={!dirty || savingNameId === item.id}
                        onClick={() => void saveServerName(item)}
                      >
                        {savingNameId === item.id ? "保存中…" : "保存"}
                      </button>
                      <button
                        className="btn sm danger"
                        type="button"
                        onClick={() => void removeServerItem(item)}
                      >
                        删除
                      </button>
                    </div>
                    <div className="sub-meta">
                      <span className="badge warn">站点映射缺失</span>
                      <span className="badge">{item.siteCount} 个站点</span>
                      <span className="badge">更新于 {formatTime(item.updatedAt)}</span>
                    </div>
                  </div>

                  <p className="muted small">
                    浏览器里没有这份订阅的站点映射，无法更新内容或编辑站点；导入包含该订阅的备份后才能更新。
                  </p>

                  {publishOrigin ? (
                    <div className="link-row">
                      <input
                        className="input mono"
                        readOnly
                        value={subscriptionLink(publishOrigin, item.id)}
                        onFocus={(event) => event.currentTarget.select()}
                      />
                      <button
                        className="btn accent sm"
                        type="button"
                        onClick={() => void copyLink(item.id, item.id)}
                      >
                        {copiedId === item.id ? "已复制" : "复制"}
                      </button>
                    </div>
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
