import { SECURITY_DEVICE_TOKEN } from "@/extensions/internal/rule-data/openapi-base";

/**
 * 设备令牌鉴权（`spec` 回调）。
 *
 * 生成器只消费 `spec` 回写的 `security`，静态字段不会被读取（`orpc:check` 门禁）。
 *
 * @param current - 生成器产出的最终 operation
 * @returns 附加设备令牌 security 的 operation
 */
export function deviceTokenSpec<T extends object>(
  current: T,
): T & { security: ReadonlyArray<Record<string, string[]>> } {
  return { ...current, security: [{ [SECURITY_DEVICE_TOKEN]: [] }] };
}
