/**
 * 生成客户端本地 id（站点 / 订阅草稿，只存在浏览器 localStorage 里）。
 *
 * - 不用 Math.random：它是可预测的伪随机数，同一进程内存在被推算的可能；
 * - 也不用 crypto.randomUUID：它只在安全上下文（HTTPS / localhost）暴露，
 *   本项目常见「局域网 http://192.168.x.x:3000」访问场景，那里 window.crypto.randomUUID
 *   是 undefined，会直接抛错；而 crypto.getRandomValues 在非安全上下文同样可用。
 */
export function newId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
