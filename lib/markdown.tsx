import { createElement, type ReactNode } from "react";

type ListItemNode = {
  indent: number;
  ordered: boolean;
  text: string;
  children: ListItemNode[];
};

type Align = "left" | "center" | "right";

/** GitHub 风格的标题锚点：保留中英文与数字，空格转连字符 */
function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[*_~]/g, "")
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]/gu, "")
    .replace(/\s+/g, "-");
}

/** 行内 Markdown：代码、链接、加粗 */
function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`]+`)|\[([^\]]+)\]\(([^)\s]+)\)|(\*\*([^*]+)\*\*)/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;

  const push = (node: ReactNode) => {
    nodes.push(node);
  };

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) push(text.slice(last, match.index));
    if (match[1]) {
      push(<code key={`${keyPrefix}-c${index}`}>{match[1].slice(1, -1)}</code>);
    } else if (match[2] && match[3]) {
      const href = match[3];
      const external = /^https?:\/\//i.test(href);
      push(
        <a
          key={`${keyPrefix}-a${index}`}
          href={href}
          {...(external ? { target: "_blank", rel: "noreferrer noopener" } : {})}
        >
          {renderInline(match[2], `${keyPrefix}-a${index}`)}
        </a>,
      );
    } else if (match[4] && match[5]) {
      push(<strong key={`${keyPrefix}-s${index}`}>{renderInline(match[5], `${keyPrefix}-s${index}`)}</strong>);
    }
    last = pattern.lastIndex;
    index += 1;
  }

  if (last < text.length) push(text.slice(last));
  return nodes;
}

function splitRow(line: string): string[] {
  let value = line.trim();
  if (value.startsWith("|")) value = value.slice(1);
  if (value.endsWith("|")) value = value.slice(0, -1);
  return value.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

function alignOf(cell: string): Align {
  if (cell.startsWith(":") && cell.endsWith(":")) return "center";
  if (cell.endsWith(":")) return "right";
  return "left";
}

function isBlockStart(lines: string[], index: number): boolean {
  const raw = lines[index] ?? "";
  const line = raw.trim();
  if (!line) return true;
  if (/^```/.test(line)) return true;
  if (/^#{1,6}\s+/.test(line)) return true;
  if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) return true;
  if (/^>\s?/.test(line)) return true;
  if (/^\s*([-*+]|\d+\.)\s+/.test(raw)) return true;
  if (line.includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1])) return true;
  return false;
}

function renderListItems(items: ListItemNode[], keyPrefix: string): ReactNode[] {
  const blocks: ReactNode[] = [];
  let cursor = 0;
  while (cursor < items.length) {
    const ordered = items[cursor].ordered;
    const group: ListItemNode[] = [];
    while (cursor < items.length && items[cursor].ordered === ordered) {
      group.push(items[cursor]);
      cursor += 1;
    }
    const children = group.map((item, itemIndex) => (
      <li key={`${keyPrefix}-li-${cursor}-${itemIndex}`}>
        {renderInline(item.text, `${keyPrefix}-li-${cursor}-${itemIndex}`)}
        {item.children.length > 0 ? renderListItems(item.children, `${keyPrefix}-n-${cursor}-${itemIndex}`) : null}
      </li>
    ));
    blocks.push(createElement(ordered ? "ol" : "ul", { key: `${keyPrefix}-list-${cursor}` }, children));
  }
  return blocks;
}

function parseList(lines: string[], start: number, keyPrefix: string): { nodes: ReactNode[]; next: number } {
  const roots: ListItemNode[] = [];
  const stack: ListItemNode[] = [];
  let last: ListItemNode | null = null;
  let index = start;

  while (index < lines.length) {
    const raw = (lines[index] ?? "").replace(/\t/g, "    ");
    if (!raw.trim()) break;
    const bullet = raw.match(/^(\s*)([-*+]|\d+\.)\s+(.*)$/);
    if (bullet) {
      const node: ListItemNode = {
        indent: bullet[1].length,
        ordered: /^\d+\.$/.test(bullet[2]),
        text: bullet[3],
        children: [],
      };
      while (stack.length > 0 && stack[stack.length - 1].indent >= node.indent) stack.pop();
      if (stack.length === 0) roots.push(node);
      else stack[stack.length - 1].children.push(node);
      stack.push(node);
      last = node;
      index += 1;
      continue;
    }
    // 列表项的续行：缩进 2 个空格以上的普通文本并入上一项
    if (/^\s{2,}\S/.test(raw) && last && !isBlockStart(lines, index)) {
      last.text = `${last.text} ${raw.trim()}`;
      index += 1;
      continue;
    }
    break;
  }

  return { nodes: renderListItems(roots, keyPrefix), next: index };
}

function renderHeading(level: number, id: string, content: ReactNode[], keyPrefix: string): ReactNode {
  const depth = Math.min(6, Math.max(2, level + 1));
  const props = { id, key: `${keyPrefix}-h-${level}` };
  return createElement(`h${depth}`, props, content);
}

function parseBlocks(lines: string[], keyPrefix: string, slugs: Map<string, number>): ReactNode[] {
  const nodes: ReactNode[] = [];
  let index = 0;

  while (index < lines.length) {
    const raw = lines[index];
    const line = raw.trim();
    if (!line) {
      index += 1;
      continue;
    }

    const fence = line.match(/^```([\w-]*)\s*$/);
    if (fence) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !lines[index].trim().startsWith("```")) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      nodes.push(
        <pre className="doc-pre" key={`${keyPrefix}-pre-${index}`}>
          <code className={fence[1] ? `language-${fence[1]}` : undefined}>{code.join("\n")}</code>
        </pre>,
      );
      continue;
    }

    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) {
      const text = heading[2].replace(/\s+#+\s*$/, "").trim();
      const base = slugify(text) || "section";
      const count = slugs.get(base) ?? 0;
      slugs.set(base, count + 1);
      const id = count === 0 ? base : `${base}-${count}`;
      nodes.push(renderHeading(heading[1].length, id, renderInline(text, `${keyPrefix}-h${index}`), `${keyPrefix}-${index}`));
      index += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      nodes.push(<hr key={`${keyPrefix}-hr-${index}`} />);
      index += 1;
      continue;
    }

    if (line.includes("|") && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const header = splitRow(line);
      const aligns = splitRow(lines[index + 1]).map(alignOf);
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && lines[index].trim() !== "" && lines[index].includes("|")) {
        rows.push(splitRow(lines[index]));
        index += 1;
      }
      nodes.push(
        <div className="doc-table" key={`${keyPrefix}-table-${index}`}>
          <table>
            <thead>
              <tr>
                {header.map((cell, cellIndex) => (
                  <th key={`${keyPrefix}-th-${cellIndex}`} style={{ textAlign: aligns[cellIndex] ?? "left" }}>
                    {renderInline(cell, `${keyPrefix}-th-${cellIndex}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIndex) => (
                <tr key={`${keyPrefix}-tr-${rowIndex}`}>
                  {header.map((_, cellIndex) => (
                    <td key={`${keyPrefix}-td-${rowIndex}-${cellIndex}`} style={{ textAlign: aligns[cellIndex] ?? "left" }}>
                      {renderInline(row[cellIndex] ?? "", `${keyPrefix}-td-${rowIndex}-${cellIndex}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^>\s?/.test(line)) {
      const quote: string[] = [];
      while (index < lines.length && /^>\s?/.test(lines[index].trim())) {
        quote.push(lines[index].trim().replace(/^>\s?/, ""));
        index += 1;
      }
      nodes.push(
        <blockquote key={`${keyPrefix}-quote-${index}`}>{parseBlocks(quote, `${keyPrefix}-q${index}`, slugs)}</blockquote>,
      );
      continue;
    }

    if (/^\s*([-*+]|\d+\.)\s+/.test(raw)) {
      const parsed = parseList(lines, index, `${keyPrefix}-l${index}`);
      nodes.push(...parsed.nodes);
      index = parsed.next;
      continue;
    }

    const paragraph: string[] = [line];
    index += 1;
    while (index < lines.length && !isBlockStart(lines, index)) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    nodes.push(<p key={`${keyPrefix}-p-${index}`}>{renderInline(paragraph.join(" "), `${keyPrefix}-p-${index}`)}</p>);
  }

  return nodes;
}

/** 把 Markdown 渲染成 React 节点；覆盖标题、列表、表格、代码块、引用、分隔线与锚点链接 */
export function renderMarkdown(markdown: string): ReactNode[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  return parseBlocks(lines, "md", new Map<string, number>());
}
