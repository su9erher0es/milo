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
  mergeCategories,
  resetCategories,
  restoreDefaultOrder,
  siteNameFromApi,
  type RawCategory,
} from "@/lib/maccms";
import { looksLikeXml, parseMaccmsXml } from "@/lib/maccms-xml";
import { proxyFetch } from "@/lib/proxy";
import type { ApiFormat, Category, Site } from "@/lib/types";

type Props = {
  site: Site | null;
  onUpdate: (site: Site) => void;
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
};

type Notice = { tone: "ok" | "error"; text: string } | null;

/**
 * 严格解析分类列表响应：只有拿到结构完整的空 list 才算「无数据」；
 * 解析不开、结构不对（例如接口报错页）都按异常处理，避免把故障误判成空分类。
 */
function parseVideoList(text: string): { status: "ok" | "empty" | "abnormal"; count: number } {
  if (looksLikeXml(text)) {
    const data = parseMaccmsXml(text);
    if (!data) return { status: "abnormal", count: 0 };
    return { status: data.list.length > 0 ? "ok" : "empty", count: data.list.length };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { status: "abnormal", count: 0 };
  }
  const list = parsed && typeof parsed === "object" ? (parsed as { list?: unknown }).list : null;
  if (!Array.isArray(list)) return { status: "abnormal", count: 0 };
  return { status: list.length > 0 ? "ok" : "empty", count: list.length };
}

export default function CategoryWorkspace({ site, onUpdate, onRename, onRemove }: Props) {
  const [busy, setBusy] = useState(false);
  const [nameDraft, setNameDraft] = useState(site?.name ?? "");
  const [apiDraft, setApiDraft] = useState(site?.api ?? "");
  const [homeDraft, setHomeDraft] = useState(site?.homepage ?? "");
  const [notice, setNotice] = useState<Notice>(null);
  const [health, setHealth] = useState<Record<string, CategoryHealth>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [stopping, setStopping] = useState(false);
  const stopRef = useRef(false);
  const timer = useRef<number | null>(null);
  const siteId = site?.id ?? "";
  // 最近一次渲染的站点，异步检测结束后用它写配置，避免覆盖切换后的新状态
  const latestSite = useRef<Site | null>(site);
  // 「隐藏空分类」这一次自动隐藏的分类 id，只用于按钮切换状态与恢复
  const [autoHidden, setAutoHidden] = useState<string[]>([]);

  useEffect(() => {
    latestSite.current = site;
  }, [site]);

  useEffect(() => {
    setNameDraft(site?.name ?? "");
    setApiDraft(site?.api ?? "");
    setHomeDraft(site?.homepage ?? "");
    setNotice(null);
    setHealth({});
    setProgress(null);
    setAutoHidden([]);
    stopRef.current = true;
    // 只在切换站点时重置草稿；保存后草稿本身会同步成新值，避免清掉保存反馈
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [siteId]);

  // 重新抓取分类后这批自动隐藏的 id 可能已失效，一并清掉，避免恢复错站点的分类
  useEffect(() => {
    setAutoHidden([]);
  }, [site?.fetchedAt]);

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
        originalCategories: fetched.map((item) => ({
          id: item.id,
          name: item.name,
          pid: item.pid,
        })),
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
      const videos = parseVideoList(response.text);
      if (videos.status === "abnormal") {
        note = "接口返回异常：没有解析到列表数据";
        continue;
      }
      return { status: videos.status, count: videos.count, note: "" };
    }

    return { status: "error", count: 0, note: note ? `接口：${note}` : "接口没有响应" };
  };

  /** 分类健康检测：请求该分类第一页列表 */
  const detectCategory = async (target: Site, category: Category): Promise<CategoryHealth> => {
    const started = Date.now();
    const result = await detectSingle(target, category.id);
    return { ...result, ms: Date.now() - started };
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
  const runDetection = async (target: Site) => {
    const items = target.categories;
    stopRef.current = false;
    setStopping(false);
    setProgress({ done: 0, total: items.length });

    // 检测结果同时收集到局部变量里，供「隐藏空分类」在检测结束后直接使用
    const results: Record<string, CategoryHealth> = {};
    let cursor = 0;
    const worker = async () => {
      while (!stopRef.current) {
        const index = cursor;
        cursor += 1;
        if (index >= items.length) return;
        const category = items[index];
        setHealth((current) => ({ ...current, [category.id]: { status: "running", count: 0, ms: 0, note: "" } }));
        const result = await detectCategory(target, category);
        results[category.id] = result;
        setHealth((current) => ({ ...current, [category.id]: result }));
        setProgress((current) => (current ? { ...current, done: current.done + 1 } : current));
      }
    };

    await Promise.all(Array.from({ length: Math.min(3, items.length) }, () => worker()));
    setProgress(null);
    setStopping(false);
    return { results, stopped: stopRef.current };
  };

  const checkAll = async () => {
    if (!site || site.categories.length === 0 || progress) return;
    await runDetection(site);
  };

  /** 隐藏空分类：先跑一遍全量检测，检测成功且无数据的分类才隐藏；已有隐藏状态的不动 */
  const hideEmpty = async () => {
    if (!site || site.categories.length === 0 || progress) return;
    const target = site;
    const { results, stopped } = await runDetection(target);

    // 中途停止、切换站点或重新抓取分类时都不写配置，避免误隐藏
    const latest = latestSite.current;
    if (stopped || !latest || latest.id !== target.id || latest.fetchedAt !== target.fetchedAt) return;

    const ids = latest.categories
      .filter((category) => !category.hidden && results[category.id]?.status === "empty")
      .map((category) => category.id);

    if (ids.length === 0) {
      flash({ tone: "ok", text: "检测完成，没有需要隐藏的空分类" });
      return;
    }

    const picked = new Set(ids);
    onUpdate({
      ...latest,
      categories: latest.categories.map((category) =>
        picked.has(category.id) ? { ...category, hidden: true } : category,
      ),
    });
    setAutoHidden(ids);
    flash({ tone: "ok", text: `检测完成，已隐藏 ${ids.length} 个无数据的分类` });
  };

  /** 显示空分类：只恢复这次自动隐藏的那批，用户手动隐藏的分类保持不变 */
  const showAutoHidden = () => {
    const latest = latestSite.current;
    if (!latest || autoHidden.length === 0) return;
    const picked = new Set(autoHidden);
    const restore = latest.categories.filter((category) => category.hidden && picked.has(category.id));
    if (restore.length > 0) {
      onUpdate({
        ...latest,
        categories: latest.categories.map((category) =>
          picked.has(category.id) ? { ...category, hidden: false } : category,
        ),
      });
      flash({ tone: "ok", text: `已恢复 ${restore.length} 个自动隐藏的分类` });
    }
    setAutoHidden([]);
  };

  const stopCheck = () => {
    stopRef.current = true;
    setStopping(true);
  };

  const resetAll = () => {
    if (!site || site.categories.length === 0) return;
    const ok = window.confirm(
      "还原全部会把改名、隐藏与排序一起还原成接口原始分类。确定继续？",
    );
    if (!ok) return;
    onUpdate({ ...site, categories: resetCategories(site.categories, site.originalCategories ?? []) });
  };

  /** 只还原排序：按接口原始顺序排列，改名 / 隐藏状态保持不变 */
  const restoreOrder = () => {
    if (!site) return;
    const original = site.originalCategories ?? [];
    if (original.length === 0) {
      flash({ tone: "error", text: "还没有接口原始分类顺序，先点「重新抓取分类」" });
      return;
    }
    const ok = window.confirm("按接口原始顺序还原分类排序？改名与隐藏都会保留。");
    if (!ok) return;
    onUpdate({ ...site, categories: restoreDefaultOrder(site.categories, original) });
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

  // 批量开关按当前状态显示「全选 / 取消全选」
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
                  title={
                    autoHidden.length > 0
                      ? "恢复这次自动隐藏的分类，手动隐藏的分类不受影响"
                      : "检测后把没有数据的分类设为隐藏，可随时点「显示空分类」恢复"
                  }
                  disabled={Boolean(progress)}
                  onClick={autoHidden.length > 0 ? showAutoHidden : hideEmpty}
                >
                  {autoHidden.length > 0 ? "显示空分类" : "隐藏空分类"}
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
                  title="只按接口原始顺序重排分类，不改动改名与隐藏"
                  onClick={restoreOrder}
                >
                  还原排序
                </button>
              </div>
              <div className="toolbar-cell">
                <button
                  className="btn sm"
                  type="button"
                  title="把改名、隐藏与排序全部还原成接口原始分类（会二次确认）"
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
