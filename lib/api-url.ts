/**
 * 客户端同源 API 地址构造（仅在浏览器中使用）。
 *
 * 统一把 "/api/..." 拼成带 origin 的绝对地址，避免在不同页面/基础路径下
 * 依赖相对路径的隐式解析；日后若要支持子路径部署，只需在这一处接入 basePath。
 *
 * 注意：window.location.origin 本身不含路径前缀，因此真正的子路径部署
 * 仍需配合 Next 的 basePath 与反向代理重写，这里先保证同源绝对地址的一致性。
 */
export function apiUrl(path: string): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (typeof window === "undefined") return normalized;
  return `${window.location.origin}${normalized}`;
}
