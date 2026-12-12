"use client";

import { useRef, useState, type FormEvent } from "react";
import { newId } from "@/lib/id";
import { apiFormatFromUrl, siteNameFromApi } from "@/lib/maccms";
import type { Site } from "@/lib/types";

type Props = {
  sites: Site[];
  selectedId: string;
  onSelect: (id: string) => void;
  onAdd: (site: Site) => void;
  onMove: (id: string, direction: -1 | 1) => void;
  onReorder: (sites: Site[]) => void;
};

function hostOf(api: string): string {
  try {
    return new URL(api).host;
  } catch {
    return api;
  }
}

export default function SiteList({ sites, selectedId, onSelect, onAdd, onMove, onReorder }: Props) {
  const [formOpen, setFormOpen] = useState(sites.length === 0);
  const [name, setName] = useState("");
  const [nameTouched, setNameTouched] = useState(false);
  const [homepage, setHomepage] = useState("");
  const [api, setApi] = useState("");
  const [error, setError] = useState("");
  const [dragId, setDragId] = useState("");
  const [dropAt, setDropAt] = useState<{ id: string; place: "before" | "after" } | null>(null);
  // 拖动中的 id 用 ref 同步记录，避免 dragover 拿到上一次渲染的旧值
  const dragRef = useRef("");

  const reorder = (fromId: string, toId: string, place: "before" | "after") => {
    if (!fromId || fromId === toId) return;
    const from = sites.findIndex((site) => site.id === fromId);
    if (from < 0) return;
    const next = [...sites];
    const [moved] = next.splice(from, 1);
    const targetIndex = next.findIndex((site) => site.id === toId);
    if (targetIndex < 0) return;
    next.splice(place === "after" ? targetIndex + 1 : targetIndex, 0, moved);
    onReorder(next);
  };

  const changeApi = (value: string) => {
    setApi(value);
    if (!nameTouched) setName(value.trim() ? siteNameFromApi(value) : "");
  };

  const changeName = (value: string) => {
    setName(value);
    setNameTouched(value.trim() !== "" && value.trim() !== siteNameFromApi(api));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const apiValue = api.trim();
    const nameValue = name.trim() || (apiValue ? siteNameFromApi(apiValue) : "");
    if (!/^https?:\/\/\S+$/i.test(apiValue)) {
      setError("API 地址需以 http:// 或 https:// 开头");
      return;
    }
    if (!nameValue) {
      setError("请填写 API 地址或站点名称");
      return;
    }
    onAdd({
      id: newId(),
      name: nameValue,
      homepage: homepage.trim(),
      api: apiValue,
      apiFormat: apiFormatFromUrl(apiValue),
      categories: [],
      fetchedAt: 0,
      fetchSource: "",
      fetchError: "",
      updatedAt: Date.now(),
    });
    setName("");
    setNameTouched(false);
    setHomepage("");
    setApi("");
    setError("");
    setFormOpen(false);
  };

  return (
    <div className="stack">
      <div className="section-head">
        <div>
          <h2>站点</h2>
          <p className="section-sub">{sites.length} 个资源站</p>
        </div>
        <button className="btn sm" type="button" onClick={() => setFormOpen((open) => !open)}>
          {formOpen ? "收起" : "添加"}
        </button>
      </div>

      {formOpen ? (
        <form className="add-form" onSubmit={submit}>
          <label className="field">
            <span>API 地址</span>
            <input
              className="input"
              value={api}
              onChange={(e) => changeApi(e.target.value)}
              placeholder="https://example.com/api.php/provide/vod/"
            />
          </label>
          <label className="field">
            <span>站点名称（自动识别，可改）</span>
            <input
              className="input"
              value={name}
              onChange={(e) => changeName(e.target.value)}
              placeholder="填入 API 后自动识别"
            />
          </label>
          <label className="field">
            <span>官网地址（可选）</span>
            <input
              className="input"
              value={homepage}
              onChange={(e) => setHomepage(e.target.value)}
              placeholder="https://example.com"
            />
          </label>
          {error ? <p className="error">{error}</p> : null}
          <button className="btn primary" type="submit">
            保存站点
          </button>
        </form>
      ) : null}

      {sites.length === 0 ? (
        <div className="empty">还没有站点，先添加一个苹果CMS 资源站。</div>
      ) : (
        <nav className="site-list">
          {sites.map((site, index) => (
            <div
              className={[
                "site-row",
                dragId === site.id ? "dragging" : "",
                dropAt?.id === site.id ? (dropAt.place === "before" ? "drop-before" : "drop-after") : "",
              ]
                .filter(Boolean)
                .join(" ")}
              key={site.id}
              onDragOver={(event) => {
                if (!dragRef.current) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                const rect = event.currentTarget.getBoundingClientRect();
                const place = event.clientY - rect.top < rect.height / 2 ? "before" : "after";
                setDropAt((current) =>
                  current?.id === site.id && current.place === place ? current : { id: site.id, place },
                );
              }}
              onDragLeave={() => {
                setDropAt((current) => (current?.id === site.id ? null : current));
              }}
              onDrop={(event) => {
                event.preventDefault();
                const fromId = dragRef.current || event.dataTransfer.getData("text/plain");
                const rect = event.currentTarget.getBoundingClientRect();
                const place = event.clientY - rect.top < rect.height / 2 ? "before" : "after";
                reorder(fromId, site.id, place);
                dragRef.current = "";
                setDragId("");
                setDropAt(null);
              }}
            >
              <button
                type="button"
                className={site.id === selectedId ? "site-item active" : "site-item"}
                onClick={() => onSelect(site.id)}
              >
                <span className="site-name">{site.name}</span>
                <span className="site-meta">
                  {hostOf(site.api)} · {site.categories.filter((c) => !c.hidden).length}/{site.categories.length} 分类
                </span>
              </button>
              <div className="site-move">
                <button
                  className="btn sm move"
                  type="button"
                  disabled={index === 0}
                  aria-label={`上移 ${site.name}`}
                  title="上移"
                  onClick={() => onMove(site.id, -1)}
                >
                  ↑
                </button>
                <button
                  className="btn sm move"
                  type="button"
                  disabled={index === sites.length - 1}
                  aria-label={`下移 ${site.name}`}
                  title="下移"
                  onClick={() => onMove(site.id, 1)}
                >
                  ↓
                </button>
              </div>
              <span
                className="drag-handle"
                role="button"
                aria-label={`拖动 ${site.name} 排序`}
                title="按住拖动排序"
                draggable
                onDragStart={(event) => {
                  dragRef.current = site.id;
                  setDragId(site.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", site.id);
                }}
                onDragEnd={() => {
                  dragRef.current = "";
                  setDragId("");
                  setDropAt(null);
                }}
              >
                ⠿
              </span>
            </div>
          ))}
        </nav>
      )}
    </div>
  );
}
