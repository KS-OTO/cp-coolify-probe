/**
 * HMAC 与常数时间比较（邀请码 `code_hmac`、限流双盐、幂等键派生共用）。
 *
 * @remarks 零外部依赖（`node:crypto`），`bun test` 可直接运行。
 */

import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * 计算 HMAC-SHA256（hex 小写）。
 *
 * @param secret - 密钥（>=32 字符由调用方保证；本函数不限制以便测试）
 * @param message - 消息
 * @returns hex 摘要
 */
export function hmacHex(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message, "utf8").digest("hex");
}

/**
 * 计算 HMAC-SHA256（base64url，无填充）。
 *
 * @param secret - 密钥
 * @param message - 消息
 * @returns base64url 摘要
 */
export function hmacBase64Url(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message, "utf8").digest("base64url");
}

/**
 * 常数时间比较（长度不同直接 false，避免时序侧信道）。
 *
 * @param a - 比较值
 * @param b - 比较值
 * @returns 是否相等
 */
export function constantTimeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * 邀请码 HMAC（契约 C-17：`code_hmac = HMAC(pepper, code|inviteId)`）。
 *
 * @param pepper - 服务端密钥
 * @param code - 6 位明文码
 * @param inviteId - 邀请标识
 * @returns hex 摘要
 */
export function inviteCodeHmac(pepper: string, code: string, inviteId: string): string {
  return hmacHex(pepper, `${code}|${inviteId}`);
}

/**
 * IP 分桶键（契约 C-37：`HMAC(ip, daily_salt)`，不落明文 IP）。
 *
 * @param salt - 当日盐
 * @param ip - 客户端 IP
 * @returns hex 摘要
 */
export function ipBucketHmac(salt: string, ip: string): string {
  return hmacHex(salt, ip);
}
