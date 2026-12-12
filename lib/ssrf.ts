import { isIP } from "node:net";
import { lookup } from "node:dns/promises";

/**
 * SSRF 目标地址防护（仅服务端使用）。
 *
 * 设计取舍：本应用的核心用途就是抓取用户填写的采集站，常见部署在 NAS / 内网，
 * 目标经常是 192.168.x.x 这类私有地址，因此默认不拦截；
 * 公网部署时设置 MILO_BLOCK_PRIVATE_TARGETS=1 开启，禁止转发通道访问内网与元数据地址。
 */

/** 是否启用内网目标拦截（默认关闭，保持局域网采集站可用） */
export function blockPrivateTargetsEnabled(): boolean {
  const value = (process.env.MILO_BLOCK_PRIVATE_TARGETS ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

/** 判断单个 IPv4 是否属于私有 / 回环 / 链路本地等不应被公网代理访问的网段 */
export function isPrivateIPv4(ip: string): boolean {
  if (isIP(ip) !== 4) return false;
  const [a, b] = ip.split(".").map(Number);
  if (a === 0) return true; // 0.0.0.0/8 本机网络
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 127) return true; // 127.0.0.0/8 回环
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 链路本地（含云元数据 169.254.169.254）
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  return false;
}

/** 判断单个 IPv6 是否为回环 / 唯一本地地址 / 链路本地 / 未指定地址 */
export function isPrivateIPv6(ip: string): boolean {
  if (isIP(ip) !== 6) return false;
  const lower = ip.toLowerCase();
  if (lower === "::1" || lower === "::") return true;
  if (/^f[cd]/.test(lower)) return true; // fc00::/7 唯一本地地址
  if (lower.startsWith("fe80")) return true; // fe80::/10 链路本地
  return false;
}

/** 字面主机名（IP 或 localhost）的内网判断 */
function isPrivateLiteral(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, ""); // 去掉 IPv6 的方括号
  if (host.toLowerCase() === "localhost") return true;
  const kind = isIP(host);
  if (kind === 4) return isPrivateIPv4(host);
  if (kind === 6) return isPrivateIPv6(host);
  return false;
}

export type TargetCheck = { allowed: boolean; reason?: string };

/**
 * 校验转发目标是否允许访问。
 * 域名会先做 DNS 解析，对解析出的全部地址做内网判断，缓解「域名解析到内网」的 SSRF；
 * 重定向由调用方（app/api/proxy/route.ts）逐跳重新校验，避免公网地址 302 到内网绕过这里。
 * 注意：fetch 内部仍会再次解析，理论上存在 TOCTOU 重绑定窗口；Node 内置 fetch 不暴露
 * 连接级 lookup 钩子（需要额外引入 undici 依赖），因此公网强防护场景应在网络层再做 egress 限制。
 */
export async function assertPublicTarget(target: string): Promise<TargetCheck> {
  if (!blockPrivateTargetsEnabled()) return { allowed: true };

  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return { allowed: false, reason: "地址无效" };
  }

  const hostname = url.hostname;
  if (isPrivateLiteral(hostname)) {
    return { allowed: false, reason: "已开启内网访问拦截，不能转发到私有 / 回环地址" };
  }

  // 非字面 IP：解析后逐一判断，任一地址落在内网即拒绝
  if (isIP(hostname) === 0) {
    try {
      const records = await lookup(hostname, { all: true });
      const hitPrivate = records.some((record) =>
        record.family === 4 ? isPrivateIPv4(record.address) : isPrivateIPv6(record.address),
      );
      if (hitPrivate) {
        return { allowed: false, reason: "目标域名解析到了内网地址，已被拦截" };
      }
    } catch {
      return { allowed: false, reason: "目标域名无法解析" };
    }
  }

  return { allowed: true };
}
