import os from "node:os";

/**
 * 跳过虚拟网卡：Windows 的 Hyper-V / WSL / VirtualBox，Linux 的 docker / 网桥 / VPN 等。
 * 这些网卡的地址对局域网里的电视盒子没有意义，挑出来反而会生成打不开的订阅链接。
 */
const SKIP_INTERFACE =
  /vEthernet|Hyper-V|WSL|VirtualBox|VMware|Tailscale|Loopback|Bluetooth|docker|podman|br-|veth|virbr|vnet|tun|tap|wg|zt|cali|flannel|cni|kube/i;

export function score(address: string): number {
  if (address.startsWith("192.168.")) return 0;
  if (address.startsWith("10.")) return 1;
  // 仅 172.16.0.0/12（第二段 16-31）属于私有网段，优先展示
  const match = /^172\.(\d+)\./.exec(address);
  if (match && Number(match[1]) >= 16 && Number(match[1]) <= 31) return 2;
  // 其余 172.x（如 172.32.0.0/16）是公网地址，与普通公网同级，不能排在公网之后
  return 3;
}

/**
 * 列出本机可被局域网设备访问的 IPv4 地址，供界面生成盒子可用的订阅链接。
 * Linux 与 Windows 都走同一套逻辑；识别不到时返回空数组，由前端回退到当前访问地址并提示。
 */
export async function GET() {
  const addresses: string[] = [];

  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (SKIP_INTERFACE.test(name)) continue;
    for (const item of list ?? []) {
      if (String(item.family) !== "IPv4" || item.internal) continue;
      if (item.address.startsWith("169.254.")) continue;
      addresses.push(item.address);
    }
  }

  const unique = [...new Set(addresses)].sort((a, b) => score(a) - score(b));
  return Response.json({ addresses: unique });
}
