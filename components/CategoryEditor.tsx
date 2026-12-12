"use client";

import { useRef, useState } from "react";
import type { Category } from "@/lib/types";

/** 单个分类的健康检测结果，只存在界面状态里，不写入站点配置 */
export type CategoryHealth = {
  status: "running" | "ok" | "empty" | "error";
  /** 第一页返回的条目数 */
  count: number;
  /** 这次检测的耗时（毫秒） */
  ms: number;
  /** 失败时的具体原因，展示在 title 里 */
  note: string;
};

type Props = {
  categories: Category[];
  onChange: (categories: Category[]) => void;
  health: Record<string, CategoryHealth>;
  onCheck: (id: string) => void;
  /** 合并多选：普通分类的 id */
  picked: string[];
  onTogglePick: (id: string) => void;
  onUnmerge: (id: string) => void;
};

function displayName(category: Category): string {
  return category.alias.trim() || category.name;
}

function healthLabel(state: CategoryHealth | undefined): string {
  if (!state) return "检测";
  if (state.status === "running") return "检测中…";
  if (state.status === "ok") return `正常 ${state.count} 条 · ${state.ms}ms`;
  if (state.status === "empty") return `无数据 · ${state.ms}ms`;
  return state.note.startsWith("网络") ? "失败 · 网络" : `失败 · ${state.ms}ms`;
}

function healthClass(state: CategoryHealth | undefined): string {
  if (!state || state.status === "running") return "btn sm cat-health";
  if (state.status === "ok") return "btn sm cat-health ok";
  if (state.status === "empty") return "btn sm cat-health muted";
  return "btn sm cat-health danger";
}

export default function CategoryEditor({
  categories,
  onChange,
  health,
  onCheck,
  picked,
  onTogglePick,
  onUnmerge,
}: Props) {
  const [expanded, setExpanded] = useState("");
  const [dragId, setDragId] = useState("");
  const [dropAt, setDropAt] = useState<{ id: string; place: "before" | "after" } | null>(null);
  // 拖动中的 id 用 ref 同步记录，避免 dragover 拿到上一次渲染的旧值
  const dragRef = useRef("");

  const update = (index: number, patch: Partial<Category>) => {
    onChange(categories.map((category, i) => (i === index ? { ...category, ...patch } : category)));
  };

  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= categories.length) return;
    const next = [...categories];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  };

  /** 拖动落点：把被拖的行插到目标行的前/后 */
  const reorder = (fromId: string, toId: string, place: "before" | "after") => {
    if (!fromId || fromId === toId) return;
    const from = categories.findIndex((category) => category.id === fromId);
    if (from < 0) return;
    const next = [...categories];
    const [moved] = next.splice(from, 1);
    const targetIndex = next.findIndex((category) => category.id === toId);
    if (targetIndex < 0) return;
    next.splice(place === "after" ? targetIndex + 1 : targetIndex, 0, moved);
    onChange(next);
  };

  return (
    <ul className="cat-list">
      {categories.map((category, index) => {
        const state = health[category.id];
        const merged = Boolean(category.group && category.group.length > 0);
        const open = expanded === category.id;
        const count = category.members?.length ?? category.group?.length ?? 0;
        return (
          <li
            key={category.id}
            className={[
              "cat-item",
              category.hidden ? "hidden" : "",
              dragId === category.id ? "dragging" : "",
              dropAt?.id === category.id
                ? dropAt.place === "before"
                  ? "drop-before"
                  : "drop-after"
                : "",
            ]
              .filter(Boolean)
              .join(" ")}
            onDragOver={(event) => {
              if (!dragRef.current) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
              const rect = event.currentTarget.getBoundingClientRect();
              const place = event.clientY - rect.top < rect.height / 2 ? "before" : "after";
              setDropAt((current) =>
                current?.id === category.id && current.place === place
                  ? current
                  : { id: category.id, place },
              );
            }}
            onDragLeave={() => {
              setDropAt((current) => (current?.id === category.id ? null : current));
            }}
            onDrop={(event) => {
              event.preventDefault();
              const fromId = dragRef.current || event.dataTransfer.getData("text/plain");
              const rect = event.currentTarget.getBoundingClientRect();
              const place = event.clientY - rect.top < rect.height / 2 ? "before" : "after";
              reorder(fromId, category.id, place);
              dragRef.current = "";
              setDragId("");
              setDropAt(null);
            }}
          >
            <div className={category.hidden ? "cat-row hidden" : "cat-row"}>
              <span className="cat-pick">
                {merged ? (
                  <button
                    className="cat-toggle"
                    type="button"
                    aria-expanded={open}
                    title={open ? "收起成员分类" : `展开 ${count} 个成员分类`}
                    onClick={() => setExpanded(open ? "" : category.id)}
                  >
                    {open ? "收起" : "展开"}
                  </button>
                ) : (
                  <input
                    type="checkbox"
                    title="选中后可与其它分类合并"
                    checked={picked.includes(category.id)}
                    onChange={() => onTogglePick(category.id)}
                  />
                )}
              </span>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!category.hidden}
                  onChange={(event) => update(index, { hidden: !event.target.checked })}
                />
                显示
              </label>
              <span className="cat-name" title={displayName(category)}>
                <span className="cat-name-text">{displayName(category)}</span>
                {merged ? <span className="badge cat-merge-badge">合{count}</span> : null}
              </span>
              <input
                className="input cat-alias"
                value={category.alias}
                placeholder={merged ? "合并分类名称" : "改名（留空用原名）"}
                onChange={(event) => update(index, { alias: event.target.value })}
              />
              <button
                type="button"
                className={healthClass(state)}
                disabled={state?.status === "running"}
                title={state?.note || "点一下检测该分类第一页"}
                onClick={() => onCheck(category.id)}
              >
                {healthLabel(state)}
              </button>
              <button
                type="button"
                className="btn sm move"
                disabled={index === 0}
                onClick={() => move(index, -1)}
                title="上移"
              >
                ↑
              </button>
              <button
                type="button"
                className="btn sm move"
                disabled={index === categories.length - 1}
                onClick={() => move(index, 1)}
                title="下移"
              >
                ↓
              </button>
              <span
                className="drag-handle"
                role="button"
                aria-label={`拖动 ${displayName(category)} 排序`}
                title="按住拖动排序"
                draggable
                onDragStart={(event) => {
                  dragRef.current = category.id;
                  setDragId(category.id);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", category.id);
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

            {merged && open ? (
              <div className="cat-members">
                <span className="cat-members-label">合并的分类（{count}）：</span>
                {(category.members ?? []).map((member) => (
                  <span className="badge" key={member.id} title={`分类 id ${member.id}`}>
                    {member.alias.trim() || member.name}
                  </span>
                ))}
                <button className="btn sm" type="button" onClick={() => onUnmerge(category.id)}>
                  解除合并
                </button>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
