/**
 * 客户端 IP 解析唯一实现（契约 1；A-25 / A-04）。
 *
 * 威胁模型（05-security §5 P1-6）：`X-Forwarded-For` 左段由客户端自控，
 * 直接取左值可被任意伪造换桶（绕过 oRPC 100/min 与登录 3/10s 限流、污染
 * `operation_logs.ip`）。正确口径与 better-auth `getIPFromHeader`
 * （@better-auth/core/utils/ip）一致：
 *
 * - 配置了 `trustedProxies`（受信回源网段，CIDR）时：**从右向左**剥离受信跳，
 *   取第一个不可信地址即真实客户端；链中任一跳非法 → 整体 fail-closed（null）；
 *   整条链都受信 → null（无可信「客户端」段）
 * - 未配置受信网段时：仅信任**单值**头（多段链无法区分伪造 → null）
 * - 头优先级：`x-forwarded-for` → `x-real-ip`（国内反代常见回源头）→ null
 * - 规范化：IPv4-mapped IPv6（`::ffff:1.2.3.4` 及展开式）还原点分 IPv4；过滤
 *   未指定 IPv6（`::` / 全零，本地容器直连占位、无审计价值）；输出恒小写
 *
 * `trustedProxies` 由调用方显式传入（纯函数口径，便于单测）；缺省读取
 * `process.env.TRUSTED_PROXIES`（逗号分隔 CIDR，与 `src/lib/auth/config.ts`
 * 的服务端限流同一 env 事实源——该处由 W1 接线，本模块不导入 config 以免
 * 客户端/边缘 bundle 拖入 server-only 链）。
 */

/** 最小请求头接口（兼容标准 `Headers` 与 next/headers 只读视图） */
export interface ClientIpHeaders {
  get(name: string): string | null;
}

/** `x-forwarded-for`（代理追加链） */
const XFF_HEADER = "x-forwarded-for";
/** `x-real-ip`（反代收敛单值） */
const REAL_IP_HEADER = "x-real-ip";

/** 合法 IPv4 点分十进制（严格 octet 0-255、无前导零），返回 true/false */
function isIpv4(ip: string): boolean {
  const parts = ip.split(".");
  if (parts.length !== 4) return false;
  return parts.every(
    (part) => /^\d{1,3}$/.test(part) && Number(part) <= 255 && String(Number(part)) === part,
  );
}

/** 单个 16-bit hex 组 */
const HEX_GROUP_RE = /^[0-9a-f]{1,4}$/i;

/**
 * 点分 IPv4 段 → 两个 hex 组（`1.2.3.4` → `0102`,`0304`）；非法返回 null。
 *
 * @param part - 含点的候选段
 * @returns 两个 hex 组或 null
 */
function expandIpv4Group(part: string): string[] | null {
  if (!isIpv4(part)) return null;
  const [a = 0, b = 0, c = 0, d = 0] = part.split(".").map(Number);
  return [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
}

/**
 * 解析 `:` 分隔的单侧分组序列：仅允许**末段**为点分 IPv4（展开为两个 hex 组），
 * 其余必须为 1-4 位 hex。非法段返回 null。
 *
 * @param parts - `split(":")` 结果（非空串）
 * @returns hex 组序列或 null
 */
function parseSideParts(parts: string[]): string[] | null {
  const out: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i] ?? "";
    if (i === parts.length - 1 && part.includes(".")) {
      const groups = expandIpv4Group(part);
      if (!groups) return null;
      out.push(...groups);
    } else if (HEX_GROUP_RE.test(part)) {
      out.push(part);
    } else {
      return null;
    }
  }
  return out;
}

/** 解析 `::` 单侧为 hex 组列表；空串视为 0 组，非法返回 null */
const parseSide = (side: string): string[] | null =>
  side === "" ? [] : parseSideParts(side.split(":"));

/**
 * 将 IPv6（含 `::` 压缩与尾部 IPv4-mapped 点分段）展开为 8 个 hex 组。
 * 非法返回 null。
 */
function expandIpv6Groups(ip: string): string[] | null {
  if (!ip.includes(":")) return null;
  const sides = ip.split("::");
  if (sides.length > 2) return null;
  const head = parseSide(sides[0] ?? "");
  if (head === null) return null;
  if (sides.length === 2) {
    const tail = parseSide(sides[1] ?? "");
    if (tail === null) return null;
    // `::` 必须替代至少一个组：head+tail（含 IPv4 展开）≤ 7
    if (head.length + tail.length > 7) return null;
    return [...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail];
  }
  return head.length === 8 ? head : null;
}

/**
 * IP → 原始字节（IPv4 得 4 字节、IPv6 得 16 字节）；非法返回 null。
 * 供 CIDR 前缀匹配与规范化使用。
 */
function ipToBytes(ip: string): Uint8Array | null {
  if (isIpv4(ip)) return Uint8Array.from(ip.split(".").map(Number));
  const groups = expandIpv6Groups(ip);
  if (!groups) return null;
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 8; i += 1) {
    const value = Number.parseInt(groups[i] ?? "0", 16);
    bytes[i * 2] = value >> 8;
    bytes[i * 2 + 1] = value & 0xff;
  }
  return bytes;
}

/** CIDR 解析结果：网络字节 + 前缀长度（bits）。 */
interface Cidr {
  bytes: Uint8Array;
  prefix: number;
}

/**
 * 解析 `IP` 或 `IP/prefix` 条目；非法返回 null（畸形条目不参与匹配——
 * 坏配置不得静默变成「匹配一切」，与 better-auth 口径一致）。
 */
function parseCidr(entry: string): Cidr | null {
  const slash = entry.lastIndexOf("/");
  const addr = slash === -1 ? entry : entry.slice(0, slash);
  const bytes = ipToBytes(addr);
  if (!bytes) return null;
  const maxBits = bytes.length * 8;
  if (slash === -1) return { bytes, prefix: maxBits };
  const prefixPart = entry.slice(slash + 1);
  if (!/^\d+$/.test(prefixPart)) return null;
  const prefix = Number(prefixPart);
  return prefix <= maxBits ? { bytes, prefix } : null;
}

/** 判断 IP 字节是否落入 CIDR 网段（地址族不同直接 false）。 */
function matchesCidr(ipBytes: Uint8Array, net: Cidr): boolean {
  if (ipBytes.length !== net.bytes.length) return false;
  let remaining = net.prefix;
  for (let i = 0; i < ipBytes.length && remaining > 0; i += 1) {
    const take = Math.min(8, remaining);
    const mask = take === 8 ? 0xff : (0xff << (8 - take)) & 0xff;
    if (((ipBytes[i] ?? 0) & mask) !== ((net.bytes[i] ?? 0) & mask)) return false;
    remaining -= take;
  }
  return true;
}

/**
 * 规范化输出：IPv4-mapped IPv6（`::ffff:a.b.c.d` 及展开式）还原点分 IPv4；
 * 未指定 IPv6（`::`、全零）判为无审计价值返回 null；其余小写。
 */
function canonicalize(ip: string): string | null {
  if (isIpv4(ip)) return ip.toLowerCase();
  const bytes = ipToBytes(ip);
  if (!bytes) return null;
  if (bytes.every((b) => b === 0)) return null; // 未指定 IPv6
  const mapped =
    Array.from(bytes.subarray(0, 10)).every((b) => b === 0) &&
    bytes[10] === 0xff &&
    bytes[11] === 0xff;
  if (mapped) return `${bytes[12]}.${bytes[13]}.${bytes[14]}.${bytes[15]}`;
  return ip.toLowerCase();
}

/** 拆分逗号分隔 CIDR 列表（去空白/空项）。 */
function splitList(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * 解析单条转发头值为可信客户端 IP。
 *
 * @param value - 头原始值（`a, b, c` 链或单值）
 * @param proxies - 已解析受信网段（空数组 = 未配置 → 仅信单值）
 * @returns 客户端 IP 或 null
 */
function fromForwardedValue(value: string, proxies: Cidr[]): string | null {
  const chain = splitList(value);
  if (chain.length === 0) return null;
  if (proxies.length > 0) {
    // 从右向左剥离受信跳；链中任一不可解析跳 → fail-closed
    for (let i = chain.length - 1; i >= 0; i -= 1) {
      const hop = chain[i] ?? "";
      const bytes = ipToBytes(hop);
      if (!bytes) return null;
      if (proxies.some((proxy) => matchesCidr(bytes, proxy))) continue;
      return canonicalize(hop);
    }
    return null; // 整条链都受信：无可信「客户端」段
  }
  if (chain.length !== 1) return null; // 多跳且未配置受信网段：左值可伪造 → 放弃
  return canonicalize(chain[0] ?? "");
}

/**
 * 解析请求的客户端 IP（唯一实现，A-25 收敛全部手写 XFF 取左值点）。
 *
 * @param headers - 请求头（标准 `Headers` / next/headers 视图；null/undefined → null）
 * @param trustedProxies - 受信代理 CIDR 列表；缺省读取 `process.env.TRUSTED_PROXIES`
 * @returns 客户端 IP 或 null（null = 不可信定源，调用方按 fail-closed 处理：
 *          限流走更严桶并告警，审计不落垃圾值——A-04 / A-25）
 */
export function resolveClientIp(
  headers: ClientIpHeaders | null | undefined,
  trustedProxies?: readonly string[],
): string | null {
  if (!headers) return null;
  const proxies = (trustedProxies ?? splitList(process.env.TRUSTED_PROXIES))
    .map((entry) => parseCidr(entry.trim()))
    .filter((entry): entry is Cidr => entry !== null);
  const forwarded = headers.get(XFF_HEADER);
  if (forwarded) {
    const ip = fromForwardedValue(forwarded, proxies);
    if (ip) return ip;
  }
  const realIp = headers.get(REAL_IP_HEADER);
  if (realIp) return fromForwardedValue(realIp, proxies);
  return null;
}
