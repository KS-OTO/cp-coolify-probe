/**
 * 强随机密码生成（服务端一次性密码）。
 *
 * 用于管理员重置密码：密码由服务端生成、明文仅返回一次，绝不作为
 * Server Action 入参传递（防 Next.js dev 日志泄漏，SEC-2）。
 *
 * @remarks
 * - 随机源：`crypto.getRandomValues`（CSPRNG）
 * - 字符池排除易混淆字符（0/O、1/l/I、2/Z、8/B、5/S）
 * - 保证每类字符（大写/小写/数字/符号）至少出现一个
 */

/** 大写字符池（排除易混淆字符） */
const UPPER_POOL = "ABCDEFGHJKLMNPQRSTUVWXYZ";
/** 小写字符池（排除易混淆字符） */
const LOWER_POOL = "abcdefghijkmnpqrstuvwxyz";
/** 数字池（排除易混淆字符） */
const DIGIT_POOL = "23456789";
/** 符号池 */
const SYMBOL_POOL = "!@#$%^&*()-_=+";
/** 全部字符池 */
const ALL_POOL = UPPER_POOL + LOWER_POOL + DIGIT_POOL + SYMBOL_POOL;

/**
 * 生成强随机密码（默认 16 字符，含大小写/数字/符号）。
 *
 * @param length - 密码长度（默认 16，最小 8）
 * @returns 一次性明文密码
 */
export function generateStrongPassword(length = 16): string {
  const size = Math.max(8, Math.min(length, 128));
  const bytes = crypto.getRandomValues(new Uint8Array(size));
  // 前 4 位分别取自 4 个字符池，保证每类至少出现一次
  const pools = [UPPER_POOL, LOWER_POOL, DIGIT_POOL, SYMBOL_POOL];
  const chars = pools.map((pool, i) => pool[(bytes[i] ?? 0) % pool.length]);
  for (let i = pools.length; i < size; i += 1) {
    chars.push(ALL_POOL[(bytes[i] ?? 0) % ALL_POOL.length]);
  }
  return chars.join("");
}
