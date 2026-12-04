import { jsonObject } from "@/lib/json";

/**
 * 数据库行集类型收窄的唯一入口（issue #201：data 层禁止散落 `as`）。
 *
 * @remarks
 * drizzle/postgres-js 的原始执行接口返回 `unknown` 行集；列语义由本仓
 * schema 与 migration 保证。此处集中承担「数据库边界 → 应用类型」的断言，
 * 使 `no-unsafe-type-assertion` 不在 `src/data/**` 逐个豁免。
 */

/**
 * 将 SQL 行集收窄为业务行类型。
 *
 * @param rows - 原始执行结果（`unknown`）
 * @returns 业务行数组（列语义由 schema/migration 保证）
 */
export function dbRows<T>(rows: unknown): T[] {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 数据库边界集中断言；列由 schema/migration 约束，data 层不再散落 as
  return rows as T[];
}

/**
 * 可空文本列的收窄（`unknown` → `string | null`）。
 *
 * @param value - 原始列值
 * @returns 字符串原值；非字符串一律视为 `null`
 */
export function nullishString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

/**
 * 对象形态值的收窄（JSON 列 / 插件响应）。
 *
 * @param value - 原始值
 * @returns 纯对象；数组、`null`、原始值一律为 `null`
 */
export function recordOf(value: unknown): Record<string, unknown> | null {
  return jsonObject(value);
}

/**
 * 单行结构化收窄（数据库/聚合 JSON 元素）。
 *
 * @param value - 原始元素
 * @returns 业务行类型（列语义由 schema/migration/SQL 聚合别名保证）
 */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- 数据库边界唯一断言入口
export function rowOf<T>(value: unknown): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 数据库边界集中断言；字段由 SQL 别名与 schema 约束
  return value as T;
}

/**
 * 枚举列的运行期收窄（DB/JSON 的 `string` → 业务枚举）。
 *
 * @param value - 原始字符串
 * @param allowed - 允许的枚举值（`as const` 数组）
 * @param fallback - 不在枚举内时的回落值（保持读路径不抛错）
 * @returns 业务枚举值
 */
export function asEnum<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- 先做成员判定，再按同一集合收窄
  return allowed.some((item) => item === value) ? (value as T) : fallback;
}
