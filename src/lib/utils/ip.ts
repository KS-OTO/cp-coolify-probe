/**
 * IP 地址工具
 *
 * 审计日志等场景需要统一的客户端 IP 规范化。
 * 策略（与审计诉求一致）：
 * - 只过滤「未指定」IPv6 占位与非法值；loopback / 内网 / 公网地址一律保留
 *   （本地开发、内网部署都是真实来源，有审计价值）
 * - `normalizeClientIp`：单值/链的宽容规范化（供存量已入库值如
 *   `sessions.ip_address` 再规范化）
 * - `resolveClientIp`：**委托 `@/lib/net/client-ip` 唯一实现**（A-25 收紧
 *   为受信网段从右向左剥离，未配置网段时多段链 fail-closed），不再取左值
 */
import { resolveClientIp as resolveClientIpFromHeaders } from "@/lib/net/client-ip";

const IPV4_PART = "(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4_RE = new RegExp(`^${IPV4_PART}(?:\\.${IPV4_PART}){3}$`);

/** 判断是否为合法 IPv4 地址（0.0.0.0 - 255.255.255.255）。 */
export function isValidIpv4(ip: string): boolean {
  return IPV4_RE.test(ip);
}

/**
 * 判断是否为合法 IPv6 地址（启发式：1-4 位 hex 分组，允许 `::` 压缩，组数 ≤ 8）。
 * 不校验完整展开语义（审计场景足够），IPv4-mapped（::ffff:x.x.x.x）在此视为 IPv6。
 */
/**
 * 解析 IPv6 压缩写法 `::` 的尾部：普通 hex 组，或 IPv4-mapped 的
 * `ffff:1.2.3.4` 形式（末段为点分 IPv4，其余为 hex 组）。
 * 非法返回 null。
 */
function parseIpv6Tail(tail: string): string[] | null {
  const lastColon = tail.lastIndexOf(":");
  if (tail.includes(".")) {
    const v4Part = tail.slice(lastColon + 1);
    if (!isValidIpv4(v4Part)) return null;
    const hexPart = tail.slice(0, lastColon);
    return hexPart ? hexPart.split(":") : [];
  }
  return tail.split(":");
}

export function isValidIpv6(ip: string): boolean {
  if (!ip.includes(":")) return false;
  if (ip === "::") return true;
  if ((ip.match(/::/g) ?? []).length > 1) return false; // 多个 :: 非法
  const [head, tail] = ip.split("::");
  const headGroups = head ? head.split(":") : [];
  const tailGroups = tail ? parseIpv6Tail(tail) : [];
  if (tailGroups === null) return false;
  const groups = [...headGroups, ...tailGroups];
  if (groups.length === 0 || groups.length > 8) return false;
  return groups.every((group) => /^[0-9a-fA-F]{0,4}$/.test(group));
}

/**
 * 判断是否为 IPv6 未指定地址（无审计价值，需过滤）。
 *
 * 支持全零的完整/压缩写法：
 * - `0000:0000:0000:0000:0000:0000:0000:0000`
 * - `0:0:0:0:0:0:0:0`
 * - `::`
 *
 * @param ip - 规范化后的候选 IP
 * @returns 是否为未指定 IPv6 地址
 */
function isUnspecifiedIpv6(ip: string): boolean {
  if (!ip.includes(":")) return false;
  if (ip === "::") return true;
  const [head, tail] = ip.split("::");
  const groups = head ? head.split(":") : [];
  if (tail) groups.push(...tail.split(":"));
  return groups.length > 0 && groups.every((group) => /^0{0,4}$/.test(group));
}

/**
 * 规范化客户端 IP（单值或 x-forwarded-for 链）。
 *
 * - 逐段处理 x-forwarded-for 链，返回第一个合法地址（真实客户端在最前）
 * - 去掉 IPv4-mapped IPv6 前缀（::ffff:1.2.3.4 → 1.2.3.4；
 *   按 RFC 4291 IPv6 不区分大小写，支持 ::FFFF: 大写形式）
 * - 过滤 IPv6 未指定/全零地址（本地开发时 better-auth 等可能产生
 *   `0000:0000:...` 占位值，无审计价值）与非法值（防垃圾数据入库）
 * - 保留 loopback / 内网地址（本地与内网环境下的真实来源，有审计价值）
 * - 无合法地址返回 null
 *
 * @param header - x-forwarded-for / x-real-ip 原始值
 * @returns 规范化后的 IP 或 null
 */
export function normalizeClientIp(header: string | null | undefined): string | null {
  if (!header) return null;
  for (const raw of header.split(",")) {
    const candidate = raw.trim();
    if (!candidate) continue;
    const stripped = candidate.replace(/^::ffff:/i, "");
    if (isUnspecifiedIpv6(stripped)) continue;
    if (!isValidIpv4(stripped) && !isValidIpv6(stripped)) continue;
    return stripped;
  }
  return null;
}

/** 兼容 Headers / next/headers 的最小接口。 */
export interface HeadersLike {
  get(name: string): string | null;
}

/**
 * 从请求头解析客户端 IP（统一入口，审计日志全部写入点共用）。
 *
 * **委托 `src/lib/net/client-ip.ts`（契约 1 / A-25 唯一实现）**：配置
 * `TRUSTED_PROXIES` 时从右向左剥离受信网段取真实客户端；未配置时仅信
 * 单值头，多段链直接返回 null（旧「恒取链首」语义可被伪造左值换限流桶，
 * 已按 fail-closed 收紧）。取值顺序 `x-forwarded-for` → `x-real-ip` → null
 * 与 better-auth 服务端限流口径一致。
 *
 * @param headers - 请求头（next/headers 的 Headers 或标准 Headers）
 * @returns 客户端 IP 或 null
 */
export function resolveClientIp(headers: HeadersLike | null | undefined): string | null {
  return resolveClientIpFromHeaders(headers);
}
