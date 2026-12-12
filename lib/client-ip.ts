import { isIP } from "node:net";

/**
 * 客户端真实 IP 解析（仅服务端使用）。
 *
 * 安全模型：
 * - X-Forwarded-For / X-Real-IP 都是客户端可写的请求头，默认不可信；
 * - 只有显式配置了可信反代网段 MILO_TRUSTED_PROXY_CIDRS 时，才沿 XFF 链
 *   从「直连本服务的最右一跳」开始校验，确认对端属于可信代理后再回溯真实客户端；
 * - 未配置可信代理时一律返回 "unknown"，让限流聚合到单一桶，
 *   攻击者无法靠伪造头拆分出独立桶来绕过 IP 维度的防暴力破解。
 */

export type Cidr4 = { network: number; mask: number };

/** 解析 IPv4 CIDR（兼容单 IP，按 /32 处理）；非法输入返回 null */
export function parseCidr4(input: string): Cidr4 | null {
  const raw = input.trim();
  if (!raw) return null;
  const [addr, prefixRaw] = raw.split("/");
  if (isIP(addr) !== 4) return null;
  const prefix = prefixRaw === undefined ? 32 : Number(prefixRaw);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return null;
  const network = ipv4ToInt(addr);
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return { network: (network & mask) >>> 0, mask };
}

function ipv4ToInt(ip: string): number {
  const parts = ip.split(".");
  return (
    (((Number(parts[0]) << 24) >>> 0) +
      ((Number(parts[1]) << 16) >>> 0) +
      ((Number(parts[2]) << 8) >>> 0) +
      (Number(parts[3]) >>> 0)) >>>
    0
  );
}

export function ipInCidr4(ip: string, cidrs: Cidr4[]): boolean {
  if (isIP(ip) !== 4 || cidrs.length === 0) return false;
  const value = ipv4ToInt(ip);
  return cidrs.some((cidr) => (value & cidr.mask) >>> 0 === cidr.network);
}

/** 读取并解析 MILO_TRUSTED_PROXY_CIDRS（逗号分隔），非法条目自动忽略 */
export function trustedProxyCidrs(): Cidr4[] {
  return (process.env.MILO_TRUSTED_PROXY_CIDRS ?? "")
    .split(",")
    .map((item) => parseCidr4(item))
    .filter((item): item is Cidr4 => item !== null);
}

/**
 * 返回用于限流等安全用途的客户端标识。
 * 无法验证来源时返回 "unknown"（保守聚合），而不是采信可伪造的请求头。
 */
export function getClientIp(headers: Headers): string {
  const cidrs = trustedProxyCidrs();
  // 未声明可信反代：不采信任何转发头（XFF 与 X-Real-IP 都可被客户端伪造），
  // 直接保守聚合为 unknown，避免靠伪造头拆分防暴力破解的限流桶。
  if (cidrs.length === 0) return "unknown";

  const xff = headers.get("x-forwarded-for");
  const chain = xff
    ? xff
        .split(",")
        .map((part) => part.trim())
        .filter((part) => isIP(part) === 4)
    : [];

  if (chain.length > 0) {
    // XFF 最右一段是直连本服务的上游代理，必须落在可信网段内，整条链才可信
    const peer = chain[chain.length - 1];
    if (!ipInCidr4(peer, cidrs)) return "unknown";
    // 从右向左跳过可信代理，第一个非可信地址即真实客户端
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      if (!ipInCidr4(chain[i], cidrs)) return chain[i];
    }
    return chain[0];
  }

  // 无 XFF 时，仅在已配置可信反代（约定其会强制覆写该头、客户端无法注入）的前提下采信 X-Real-IP。
  // 此分支位于 cidrs.length > 0 的提前返回之后，未配置可信代理时绝不可达。
  const realIp = headers.get("x-real-ip")?.trim() || "";
  if (realIp && isIP(realIp) === 4) return realIp;
  return "unknown";
}
