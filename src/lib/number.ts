/**
 * 数值收窄（DB 聚合列在驱动层可能以字符串返回）。
 *
 * @param value - 原始值
 * @param fallback - 非有限数值时的回落值
 * @returns 有限数值
 */
export function numberValue(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}
