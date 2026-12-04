import "server-only";
import { resolve4, resolve6 } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

import { displayText } from "@/lib/text";

const nonPublicAddresses = new BlockList();

for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  nonPublicAddresses.addSubnet(network, prefix, "ipv4");
}

for (const [network, prefix] of [
  ["::", 96],
  ["::1", 128],
  ["64:ff9b::", 96],
  ["64:ff9b:1::", 48],
  ["100::", 64],
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
  ["5f00::", 16],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
] as const) {
  nonPublicAddresses.addSubnet(network, prefix, "ipv6");
}

function isNonPublicIp(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return nonPublicAddresses.check(address, "ipv4");
  if (family === 6) {
    if (nonPublicAddresses.check(address, "ipv6")) return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(address.toLowerCase())?.[1];
    return mapped ? nonPublicAddresses.check(mapped, "ipv4") : false;
  }
  return true;
}

/** E2E 逃生门判定：显式开关 + 仅回环（生产永不设置；私网仍拒绝）。 */
function e2eLoopbackSmtpHost(normalized: string): string | null {
  if (process.env.E2E_ALLOW_PRIVATE_SMTP !== "1") return null;
  const loopback = normalized === "127.0.0.1" || normalized === "::1" || normalized === "localhost";
  if (!loopback) return null;
  return normalized === "localhost" ? "127.0.0.1" : normalized;
}

/** 校验 SMTP 主机并返回当前解析到的全部公网地址。 */
export async function assertPublicSmtpHost(host: string): Promise<string[]> {
  const normalized = host
    .trim()
    .replace(/^\[|\]$/g, "")
    .toLowerCase();
  const loopback = e2eLoopbackSmtpHost(normalized);
  if (loopback) return [loopback];
  if (
    !normalized ||
    normalized === "localhost" ||
    normalized.endsWith(".localhost") ||
    normalized.endsWith(".local")
  ) {
    throw new Error("SMTP host must resolve to a public address");
  }
  const addresses = isIP(normalized)
    ? [normalized]
    : await (async () => {
        const results = await Promise.allSettled([resolve4(normalized), resolve6(normalized)]);
        const resolved = results.flatMap((result) =>
          result.status === "fulfilled" ? result.value : [],
        );
        if (resolved.length === 0) {
          throw new Error("SMTP host DNS resolution failed", {
            cause: new AggregateError(
              results.flatMap((result) =>
                result.status === "rejected" ? [displayText(result.reason)] : [],
              ),
            ),
          });
        }
        return resolved;
      })();
  if (addresses.some(isNonPublicIp)) {
    throw new Error("SMTP host must resolve only to public addresses");
  }
  return addresses;
}

/** 拒绝 CR/LF，防止 Subject/From/Reply-To 邮件头注入。 */
export function assertSafeEmailHeader(value: string): string {
  if (/\r|\n/.test(value)) throw new Error("Unsafe email header");
  return value;
}

/** 生成不可逆、稳定的 recipient HMAC 审计标识。 */
export async function hmacRecipient(recipient: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode(recipient.trim().toLowerCase()),
  );
  return Buffer.from(signature).toString("hex");
}
