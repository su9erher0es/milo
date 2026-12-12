"use client";

import { useEffect, useRef, useState } from "react";
import CategoryEditor, { type CategoryHealth } from "@/components/CategoryEditor";
import { findAdapter, categoryListUrlsFor, homepageUrlsFor } from "@/lib/adapters";
import {
  apiFormatFromText,
  apiFormatFromUrl,
  apiOrigin,
  categoriesFromHomepage,
  classesFromText,
  isMergeCategory,
  mergeCategories,
  mergeCategoriesInto,
  resetCategories,
  restoreDefaultOrder,
  siteNameFromApi,
  unmergeCategory,
  videosFromText,
  type RawCategory,
} from "@/lib/maccms";
import { proxyFetch } from "@/lib/proxy";
import { mapWithConcurrency } from "@/lib/concurrency";
import type { ApiFormat, Category, Site } from "@/lib/types";

type Props = {
  site: Site | null;
  onUpdate: (site: Site) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
};

type Notice = { tone: "ok" | "error"; text: string } | null;

export default function CategoryWorkspace({ site, onUpdate, onRename, onRemove }: Props) {
  const [busy, setBusy] = useState(false);
  const [nameDraft, setNameDraft] = useState(site?.name ?? "");
  const [apiDraft, setApiDraft] = useState(site?.api ?? "");
  const [homeDraft, setHomeDraft] = useState(site?.homepage ?? "");
  const [notice, setNotice] = useState<Notice>(null);
  const [health, setHealth] = useState<Record<string, CategoryHealth>>({});
  const [picked, setPicked] = useState<string[]>([]);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false);
  const timer = useRef<number | null>(null);
  const siteId = site?.id ?? "";

  useEffect(() => {
    setNameDraft(site?.name ?? "");
    setApiDraft(site?.api ?? "");
    setHomeDraft(site?.homepage ?? "");
    setNotice(null);
    setHealth({});
    setPicked([]);
    setProgress(null);
    stopRef.current = true;
    // 只在切换站点时重置草稿；保存后草稿本身会同步成新值，避免清掉保存反馈
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId]);

  useEffect(() => {
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, []);

  const flash = (next: Notice) => {
    setNotice(next);
    if (timer.current) window.clearTimeout(timer.current);
    if (next?.tone === "ok") {
      timer.current = window.setTimeout(() => setNotice(null), 3000);
    }
  };

  /** 按指定站点配置抓分类，失败时把错误写回站点而不是抛异常 */
  const fetchCategories = async (target: Site): Promise<Site> => {
    try {
      let fetched: RawCategory[] = [];
      let source: "api" | "homepage" = "api";
      let error = "";
      let apiFormat: ApiFormat = apiFormatFromUrl(target.api);

      const adapter = findAdapter(target.api);
      const listUrls = categoryListUrlsFor(target.api);

      let lastStatus = 0;

      for (const candidate of listUrls) {
        const response = await proxyFetch(candidate);
        lastStatus = response.status;
        if (!response.ok) {
          error = response.error || `接口返回 HTTP ${response.status}`;
          // 网络层就连不上时，同域名的其它候选地址也不必再等
          if (response.status === 0) break;
          continue;
        }
        apiFormat = apiFormatFromText(response.text, apiFormat);
        const parsed = classesFromText(response.text);
        if (parsed.length > 0) {
          fetched = parsed;
          error = "";
          break;
        }
        error = "接口响应里没有解析到分类";
      }

      if (fetched.length === 0) {
        const home = homepageUrlsFor(target.api, target.homepage)[0] ?? "";
        // 接口在本机网络层面就连不上时，同域名首页也没必要再等一遍
        const sameHostAsApi = Boolean(home) && apiOrigin(home) === apiOrigin(target.api);
        if (home && !(lastStatus === 0 && sameHostAsApi)) {
          const page = await proxyFetch(home);
          if (page.ok) {
            const homeCategories = (adapter?.parseHomepage ?? categoriesFromHomepage)(page.text);
            if (homeCategories.length > 0) {
              fetched = homeCategories;
              source = "homepage";
              error = "";
            } else if (!error) {
              error = "接口和首页都没有解析到分类";
            }
          } else if (!error) {
            error = page.error || `首页返回 HTTP ${page.status}`;
          }
        }
      }

      if (fetched.length === 0) throw new Error(error || "没有解析到分类");

      return {
        ...target,
        name: target.name.trim() || siteNameFromApi(target.api),
        apiFormat,
        categories: mergeCategories(target.categories, fetched),
        originalCategories: fetched.map((item) => ({ id: item.id, name: item.name })),
        fetchedAt: Date.now(),
        fetchSource: source,
        fetchError: "",
      };
    } catch (err) {
      return { ...target, fetchError: err instanceof Error ? err.message : String(err) };
    }
  };

  /** 检测一个真实分类：请求该分类第一页列表，不拉详情 */
  const detectSingle = async (
    target: Site,
    categoryId: string,
  ): Promise<{ status: "ok" | "empty" | "error"; count: number; note: string }> => {
    const urls = categoryListUrlsFor(target.api).map(
      (url) => `${url}${url.includes("?") ? "&" : "?"}t=${encodeURIComponent(categoryId)}`,
    );
    let note = "";

    for (const url of urls) {
      const response = await proxyFetch(url);
      if (!response.ok) {
        note = response.error || `接口返回 HTTP ${response.status}`;
        // 网络层失败时同域名其它候选地址也不必再试
        if (response.status === 0) return { status: "error", count: 0, note: `网络：${note}` };
        continue;
      }
      const videos = videosFromText(response.text);
      return { status: videos.length > 0 ? "ok" : "empty", count: videos.length, note: "" };
    }

    return { status: "error", count: 0, note: note ? `接口：${note}` : "接口没有响应" };
  };

  /** 分类健康检测；合并项会并发测所有成员（上限 3），条数取总和 */
  const detectCategory = async (target: Site, category: Category): Promise<CategoryHealth> => {
    const started = Date.now();
    const memberIds = category.group?.length ? category.group : [category.id];
    const results = await mapWithConcurrency(memberIds, 3, (memberId) => detectSingle(target, memberId));
    const ms = Date.now() - started;

    const okResults = results.filter((result) => result.status === "ok");
    if (okResults.length > 0) {
      return {
        status: "ok",
        count: okResults.reduce((sum, result) => sum + result.count, 0),
        ms,
        note: "",
      };
    }
    if (results.some((result) => result.status === "empty")) {
      return { status: "empty", count: 0, ms, note: "" };
    }
    return { status: "error", count: 0, ms, note: results[0]?.note ?? "接口没有响应" };
  };

  const checkOne = async (categoryId: string) => {
    if (!site) return;
    const category = site.categories.find((item) => item.id === categoryId);
    if (!category) return;
    setHealth((current) => ({ ...current, [categoryId]: { status: "running", count: 0, ms: 0, note: "" } }));
    const result = await detectCategory(site, category);
    setHealth((current) => ({ ...current, [categoryId]: result }));
  };

  /** 一键检测：并发 3 个，避免把站点打挂；可中途停止（已在途的请求会跑完） */
  const checkAll = async () => {
    if (!site || site.categories.length === 0 || progress) return;
    const items = site.categories;
    stopRef.current = false;
    setStopping(false);
    setProgress({ done: 0, total: items.length });

    let cursor = 0;
    const worker = async () => {
      while (!stopRef.current) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) return;
        const category = items[index];
        setHealth((current) => ({ ...current, [category.id]: { status: "running", count: 0, ms: 0, note: "" } }));
        const result = await detectCategory(site, category);
        setHealth((current) => ({ ...current, [category.id]: result }));
        setProgress((current) => (current ? { ...current, done: current.done + 1 } : current));
      }
    };

    await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => worker()));
    setProgress(null);
    setStopping(false);
  };

  const stopCheck = () => {
    stopRef.current = true;
    setStopping(true);
  };

  const togglePick = (id: string) => {
    setPicked((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  /** 批量勾选合并：只针对可合并的普通分类，合并项本身不再参与 */
  const pickAllMerges = () => {
    if (!site) return;
    setPicked(
      site.categories.filter((category) => !isMergeCategory(category)).map((category) => category.id),
    );
  };

  const clearMerges = () => setPicked([]);

  /** 多选合并：合并项可改名、隐藏、排序，成员按原顺序快照保存 */
  const mergePicked = () => {
    if (!site) return;
    const chosen = site.categories.filter(
      (category) => picked.includes(category.id) && !isMergeCategory(category),
    );
    if (chosen.length < 2) {
      flash({ tone: "error", text: "至少选中两个分类才能合并" });
      return;
    }
    const defaultName = chosen.map((category) => category.alias.trim() || category.name).join("+");
    const name = window.prompt(`把选中的 ${chosen.length} 个分类合并成一个分类，输入名称：`, defaultName);
    if (name === null) return;
    onUpdate({ ...site, categories: mergeCategoriesInto(site.categories, picked, name) });
    setPicked([]);
    flash({ tone: "ok", text: `已合并 ${chosen.length} 个分类，点「更新」后播放器生效` });
  };

  const unmerge = (id: string) => {
    if (!site) return;
    onUpdate({ ...site, categories: unmergeCategory(site.categories, id) });
    setPicked((current) => current.filter((item) => item !== id));
    flash({ tone: "ok", text: "已解除合并，成员恢复原顺序与原名称" });
  };

  const resetAll = () => {
    if (!site || site.categories.length === 0) return;
    const ok = window.confirm(
      "还原全部会把改名、隐藏、合并与排序一起还原成接口原始分类。确定继续？",
    );
    if (!ok) return;
    onUpdate({ ...site, categories: resetCategories(site.categories, site.originalCategories ?? []) });
    setPicked([]);
  };

  /** 只还原排序：按接口原始顺序排列，改名 / 隐藏 / 合并状态保持不变 */
  const restoreOrder = () => {
    if (!site) return;
    const original = site.originalCategories ?? [];
    if (original.length === 0) {
      flash({ tone: "error", text: "还没有接口原始分类顺序，先点「重新抓取分类」" });
      return;
    }
    const ok = window.confirm("按接口原始顺序还原分类排序？改名、隐藏与合并分组都会保留。");
    if (!ok) return;
    onUpdate({ ...site, categories: restoreDefaultOrder(site.categories, original) });
    setPicked([]);
    flash({ tone: "ok", text: "已按接口原始顺序还原排序" });
  };

  if (!site) {
    return (
      <div className="empty">
        <p>从左侧选择一个站点</p>
        <p className="muted small">选中后在这里抓取分类、调整分类设置，右侧直接生成订阅。</p>
      </div>
    );
  }

  const refresh = async () => {
    setBusy(true);
    flash(null);
    try {
      onUpdate(await fetchCategories(site));
    } finally {
      setBusy(false);
    }
  };

  const saveChanges = async () => {
    if (!site || !dirty) return;
    const api = apiDraft.trim();
    const homepage = homeDraft.trim();
    const name = nameDraft.trim() || siteNameFromApi(api);

    if (!/^https?:\/\/\S+$/i.test(api)) {
      flash({ tone: "error", text: "API 地址需以 http:// 或 https:// 开头" });
      return;
    }
    if (homepage && !/^https?:\/\/\S+$/i.test(homepage)) {
      flash({ tone: "error", text: "官网地址需以 http:// 或 https:// 开头，留空表示不填" });
      return;
    }

    const syncDrafts = () => {
      setNameDraft(name);
      setApiDraft(api);
      setHomeDraft(homepage);
    };

    if (api === site.api) {
      if (homepage !== site.homepage) {
        onUpdate({ ...site, name, homepage });
      } else {
        onRename(site.id, name);
      }
      syncDrafts();
      flash({ tone: "ok", text: "修改已保存" });
      return;
    }

    setBusy(true);
    const reset: Site = {
      ...site,
      name,
      api,
      apiFormat: apiFormatFromUrl(api),
      homepage,
      categories: [],
      fetchedAt: 0,
      fetchSource: "",
      fetchError: "",
    };
    onUpdate(reset);
    syncDrafts();
    try {
      const result = await fetchCategories(reset);
      onUpdate(result);
      flash(
        result.fetchError
          ? { tone: "error", text: `修改已保存，但按新地址抓分类失败：${result.fetchError}` }
          : { tone: "ok", text: `修改已保存，已按新地址抓到 ${result.categories.length} 个分类` },
      );
    } finally {
      setBusy(false);
    }
  };

  const dirty =
    Boolean(site) &&
    (nameDraft !== site.name || apiDraft !== site.api || homeDraft !== site.homepage);

  const visible = site.categories.filter((category) => !category.hidden).length;
  const setAll = (hidden: boolean) => {
    onUpdate({ ...site, categories: site.categories.map((category) => ({ ...category, hidden })) });
  };

  // 两个批量开关按当前状态显示「全选 / 取消全选」
  const pickable = site.categories.filter((category) => !isMergeCategory(category));
  const allPicked = pickable.length > 0 && pickable.every((category) => picked.includes(category.id));
  const allShown = site.categories.length > 0 && visible === site.categories.length;

  return (
    <div className="stack">
      <div className="site-fields">
        <label className="field">
          <span>API 地址</span>
          <input
            className="input mono"
            value={apiDraft}
            placeholder="https://example.com/api.php/provide/vod/"
            onChange={(event) => {
              const value = event.target.value;
              setApiDraft(value);
              // 名称还是自动识别的值时，跟着新 API 一起更新；用户改过的名称不动
              if (!nameDraft.trim() || nameDraft === siteNameFromApi(site.api)) {
                setNameDraft(value.trim() ? siteNameFromApi(value) : "");
              }
              setNotice(null);
            }}
          />
          <span className="field-hint">保存后会按新地址自动重新抓取分类</span>
        </label>
        <label className="field">
          <span>站点名称（自动识别，可改）</span>
          <input
            className="input"
            value={nameDraft}
            placeholder="填入 API 后自动识别"
            onChange={(event) => {
              setNameDraft(event.target.value);
              setNotice(null);
            }}
          />
        </label>
        <label className="field">
          <span>官网地址（可选）</span>
          <input
            className="input"
            value={homeDraft}
            placeholder="https://example.com"
            onChange={(event) => {
              setHomeDraft(event.target.value);
              setNotice(null);
            }}
          />
        </label>
      </div>

      <div className="actions">
        <button
          className={dirty ? "btn is-dirty" : "btn"}
          type="button"
          disabled={!dirty || busy}
          onClick={saveChanges}
        >
          保存修改
        </button>
        <button className="btn primary" type="button" disabled={busy} onClick={refresh}>
          {busy ? "抓取中…" : site.categories.length > 0 ? "重新抓取分类" : "抓取分类"}
        </button>
        <button
          className="btn danger"
          type="button"
          onClick={() => {
            if (window.confirm(`删除站点「${site.name}」？`)) onRemove(site.id);
          }}
        >
          删除站点
        </button>
      </div>

      {notice ? <p className={notice.tone === "ok" ? "notice ok" : "error"}>{notice.text}</p> : null}

      <p className="section-sub">
        {site.fetchedAt
          ? `分类来源：${site.fetchSource === "homepage" ? "首页菜单解析" : "接口"} · ${new Date(
              site.fetchedAt,
            ).toLocaleString()}`
          : "尚未抓取分类"}
      </p>

      {site.fetchError ? <p className="error">抓取失败：{site.fetchError}</p> : null}

      {site.categories.length > 0 ? (
        <>
          <div className="toolbar">
            <span className="muted small">
              共 {site.categories.length} 个分类 · 显示 {visible} 个
              {progress ? ` · 检测 ${progress.done}/${progress.total}` : ""}
            </span>
            <div className="toolbar-grid">
              <div className="toolbar-cell">
                {progress ? (
                  <button
                    className="btn sm danger"
                    type="button"
                    title="停止本次检测，已经发出的请求会跑完"
                    disabled={stopping}
                    onClick={stopCheck}
                  >
                    {stopping ? "停止中…" : "停止检测"}
                  </button>
                ) : (
                  <button
                    className="btn sm"
                    type="button"
                    title="逐个检测每个分类的第一页是否有数据（并发 3，不写配置）"
                    onClick={checkAll}
                  >
                    一键检测
                  </button>
                )}
              </div>
              <div className="toolbar-cell">
                <button
                  className="btn sm"
                  type="button"
                  title="把已勾选「合并」的分类合成一个分类（至少勾选 2 个）"
                  disabled={picked.length < 2}
                  onClick={mergePicked}
                >
                  合并选中{picked.length > 0 ? `（${picked.length}）` : ""}
                </button>
              </div>
              <div className="toolbar-cell">
                <button
                  className="btn sm"
                  type="button"
                  title={
                    allPicked
                      ? "清空所有合并勾选（不改变分类的显示/隐藏）"
                      : "勾选所有可合并的分类，方便批量合并（不改变分类的显示/隐藏）"
                  }
                  onClick={allPicked ? clearMerges : pickAllMerges}
                >
                  {allPicked ? "取消合并全选" : "合并全选"}
                </button>
              </div>
              <div className="toolbar-cell">
                <button
                  className="btn sm"
                  type="button"
                  title={
                    allShown
                      ? "隐藏所有分类（关闭显示开关），订阅里不再出现"
                      : "让所有分类在订阅里显示（打开显示开关）"
                  }
                  onClick={() => setAll(allShown)}
                >
                  {allShown ? "取消分类全选" : "分类全选"}
                </button>
              </div>
              <div className="toolbar-cell">
                <button
                  className="btn sm"
                  type="button"
                  title="只按接口原始顺序重排分类，不改动改名、隐藏与合并分组"
                  onClick={restoreOrder}
                >
                  还原排序
                </button>
              </div>
              <div className="toolbar-cell">
                <button
                  className="btn sm"
                  type="button"
                  title="把改名、隐藏、合并与排序全部还原成接口原始分类（会二次确认）"
                  onClick={resetAll}
                >
                  还原全部
                </button>
              </div>
            </div>
          </div>
          <CategoryEditor
            categories={site.categories}
            onChange={(categories) => onUpdate({ ...site, categories })}
            health={health}
            onCheck={checkOne}
            picked={picked}
            onTogglePick={togglePick}
            onUnmerge={unmerge}
          />
        </>
      ) : (
        <div className="empty">
          <p>还没有分类</p>
          <p className="muted small">点「重新抓取分类」优先读取接口分类，失败时退回解析首页菜单。</p>
        </div>
      )}
    </div>
  );
}
