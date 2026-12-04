/**
 * 幂等键契约（C-12；APP `02_设备与邀请.md:206`「缺失或非 UUIDv7 → 422 `EC-55`」）。
 *
 * 仅做**格式**判定：UUIDv7（版本位 7、变体位 8/9/a/b），大小写不敏感。
 * 语义去重由 `src/data/idempotency.ts` 的键表承担——本模块不碰数据库，
 * 也不决定缺失时抛什么错（各端点按自身错误表决定）。
 */

/** 幂等键请求头（小写，`Headers` 归一化后的形态） */
export const IDEMPOTENCY_KEY_HEADER = "idempotency-key";

/** UUIDv7 字面量（版本 7 + RFC 4122 变体） */
const UUID_V7_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * 是否为合法 UUIDv7。
 *
 * @param value - 待判定字符串（允许大写）
 * @returns 合法返回 true
 */
export function isUuidV7(value: string): boolean {
  return UUID_V7_PATTERN.test(value.trim());
}

/**
 * 读取并归一化幂等键。
 *
 * @param headers - 请求头
 * @returns 小写归一后的键；缺失或为空返回 null（格式错误仍返回原值，交由调用方判定）
 */
export function readIdempotencyKey(headers: Headers): string | null {
  const raw = headers.get(IDEMPOTENCY_KEY_HEADER)?.trim();
  return raw === undefined || raw === "" ? null : raw.toLowerCase();
}
