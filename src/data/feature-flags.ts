/**
 * 运行时开关读取（`feature_flags` → APP 心跳的 `featureFlags` map，C-21/C-50）。
 *
 * 口径：
 * - 库里键用点分小写（如 `stats.uplinkEnabled`），APP 契约用驼峰（`statsUplinkEnabled`），
 *   由 {@link toAppFlagKey} 统一转换；
 * - 只有**布尔**值下发；非布尔行（数组、字符串等）不下发，避免端上把配置类型猜错；
 * - 缺键不等于关闭：端侧对未知键一律忽略并使用自身默认（`02_设备与邀请.md` §3.10）。
 */
import "server-only";
import { db } from "@/db";
import { featureFlags } from "@/db/schema/feature-flags";

/** 下发给端侧的开关集合（键为驼峰，值为布尔） */
export type BooleanFeatureFlags = Record<string, boolean>;

/**
 * 库键 → APP 键（`stats.uplinkEnabled` → `statsUplinkEnabled`）。
 *
 * @param key - 库内点分键
 * @returns 驼峰键
 */
export function toAppFlagKey(key: string): string {
  const [head = key, ...rest] = key.split(".");
  return rest.reduce((acc, part) => `${acc}${part.charAt(0).toUpperCase()}${part.slice(1)}`, head);
}

/**
 * 读取全部布尔开关。
 *
 * @returns 驼峰键 → 布尔值
 */
export async function readBooleanFeatureFlags(): Promise<BooleanFeatureFlags> {
  const rows = await db
    .select({ key: featureFlags.key, value: featureFlags.value })
    .from(featureFlags);

  const result: BooleanFeatureFlags = {};
  for (const row of rows) {
    if (typeof row.value === "boolean") result[toAppFlagKey(row.key)] = row.value;
  }
  return result;
}
