"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import AccessPasswordCard from "@/components/AccessPasswordCard";
import BackupPanel from "@/components/BackupPanel";
import AuthControls from "@/components/AuthControls";
import CategoryWorkspace from "@/components/CategoryWorkspace";
import LocalCacheCard from "@/components/LocalCacheCard";
import SiteList from "@/components/SiteList";
import SubscriptionBoard from "@/components/SubscriptionBoard";
import { emptyStore, loadStore, saveStore } from "@/lib/storage";
import type { Guide, Site, Store } from "@/lib/types";

export default function HomePage() {
  const [store, setStore] = useState<Store>(emptyStore);
  const [ready, setReady] = useState(false);
  const [selectedSiteId, setSelectedSiteId] = useState("");
  const [origin, setOrigin] = useState("");

  useEffect(() => {
    const loaded = loadStore();
    // 上一版曾把服务端条目写成以 server- 开头的本地占位订阅；
    // 现在服务端条目统一由订阅列表按短 id 合并展示，清掉这些重复记录
    const guides = loaded.guides.filter(
      (guide) => !(guide.id.startsWith("server-") && guide.siteIds.length === 0),
    );
    const next = guides.length === loaded.guides.length ? loaded : { ...loaded, guides };
    setStore(next);
    setSelectedSiteId(next.sites[0]?.id ?? "");
    setReady(true);
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  useEffect(() => {
    if (ready) saveStore(store);
  }, [store, ready]);

  // 删除当前站点后自动选中剩下的第一个
  useEffect(() => {
    if (!ready || selectedSiteId || store.sites.length === 0) return;
    setSelectedSiteId(store.sites[0].id);
  }, [ready, selectedSiteId, store.sites]);

  const addSite = (site: Site) => {
    setStore((current) => ({ ...current, sites: [...current.sites, site] }));
    setSelectedSiteId(site.id);
  };

  const updateSite = (site: Site) => {
    setStore((current) => ({
      ...current,
      sites: current.sites.map((item) => (item.id === site.id ? { ...site, updatedAt: Date.now() } : item)),
    }));
  };

  // 改名不算内容变更，不动 updatedAt，避免订阅被误标为“站点已变更”
  const renameSite = (id: string, name: string) => {
    setStore((current) => ({
      ...current,
      sites: current.sites.map((item) => (item.id === id ? { ...item, name } : item)),
    }));
  };

  const removeSite = (id: string) => {
    setStore((current) => ({
      ...current,
      sites: current.sites.filter((item) => item.id !== id),
      guides: current.guides.map((guide) => ({
        ...guide,
        siteIds: guide.siteIds.filter((siteId) => siteId !== id),
      })),
    }));
    setSelectedSiteId((current) => (current === id ? "" : current));
  };

  // 站点顺序会保存到 localStorage，并决定订阅里站点的排列
  const moveSite = (id: string, direction: -1 | 1) => {
    setStore((current) => {
      const index = current.sites.findIndex((site) => site.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= current.sites.length) return current;
      const sites = [...current.sites];
      [sites[index], sites[target]] = [sites[target], sites[index]];
      return { ...current, sites };
    });
  };

  /** 拖动排序：顺序由组件算好后整体写回，与上下移共用同一份数组 */
  const reorderSites = (sites: Site[]) => {
    setStore((current) => ({ ...current, sites }));
  };

  const addGuide = (guide: Guide) => {
    setStore((current) => ({ ...current, guides: [...current.guides, guide] }));
  };

  const updateGuide = (guide: Guide) => {
    setStore((current) => ({
      ...current,
      guides: current.guides.map((item) => (item.id === guide.id ? guide : item)),
    }));
  };

  const removeGuide = (id: string) => {
    setStore((current) => ({ ...current, guides: current.guides.filter((guide) => guide.id !== id) }));
  };

  const changeJarUrl = (jarUrl: string) => {
    setStore((current) => ({ ...current, settings: { ...current.settings, jarUrl } }));
  };

  // 备份恢复：整份替换本地配置，并选中第一个站点
  const restoreStore = (next: Store) => {
    setStore(next);
    setSelectedSiteId(next.sites[0]?.id ?? "");
  };

  const selectedSite = store.sites.find((site) => site.id === selectedSiteId) ?? null;

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <img className="brand-mark" src="/icon.svg" alt="觅络 Milo" width={36} height={36} />
          <div className="brand-text">
            <div className="brand-name">觅络 Milo</div>
            <div className="brand-sub">采集资源站接口 · 自定义分类菜单 · 生成影视仓订阅</div>
          </div>
        </div>
        <div className="header-right">
          <span className="pill">纯本地运行</span>
          <span className="pill mono">{origin || "…"}</span>
          <Link className="btn" href="/help">
            帮助
          </Link>
          <AuthControls />
        </div>
      </header>

      {!ready ? (
        <div className="loading">加载中…</div>
      ) : (
        <div className="layout">
          <aside className="panel">
            <SiteList
              sites={store.sites}
              selectedId={selectedSiteId}
              onSelect={setSelectedSiteId}
              onAdd={addSite}
              onMove={moveSite}
              onReorder={reorderSites}
            />
          </aside>

          <main className="panel">
            <CategoryWorkspace
              site={selectedSite}
              onUpdate={updateSite}
              onRename={renameSite}
              onRemove={removeSite}
            />
          </main>

          <aside className="panel">
            <div className="stack">
              <SubscriptionBoard
                sites={store.sites}
                guides={store.guides}
                currentSiteId={selectedSiteId}
                origin={origin}
                jarUrl={store.settings.jarUrl}
                onChangeJarUrl={changeJarUrl}
                onAddGuide={addGuide}
                onUpdateGuide={updateGuide}
                onRemoveGuide={removeGuide}
              />
              <AccessPasswordCard />
              <BackupPanel store={store} onRestore={restoreStore} />
              <LocalCacheCard />
            </div>
          </aside>
        </div>
      )}

      <footer className="footer">
        配置只保存在你自己运行的 Milo 里：站点和分类在浏览器中，订阅在服务端数据目录的{" "}
        <code>data/subscriptions.json</code>，不会上传到任何第三方服务器。
      </footer>
    </div>
  );
}
