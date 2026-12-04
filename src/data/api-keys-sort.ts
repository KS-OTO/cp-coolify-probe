/**
 * API Key 列表排序（契约白名单 → Drizzle orderBy / 多来源合并排序）。
 *
 * 白名单与 `src/server/contracts/api-keys.ts` 的 `apiKeyListInputSchema` 保持一致；
 * 缺省 createdAt desc，兼容既有列表语义（插件表 + legacy 表合并后按创建时间倒序）。
 */
import { asc, desc, type AnyColumn, type SQL } from "drizzle-orm";

/** 排序字段（白名单） */
export type ApiKeySortField = "createdAt" | "name";

/** 排序方向 */
export type ApiKeySortDirection = "asc" | "desc";

/** 排序描述（契约 sortBy/sortDirection 的归一形态） */
export interface ApiKeySort {
  field: ApiKeySortField;
  direction: ApiKeySortDirection;
}

/** 默认排序：创建时间倒序（列表既有语义） */
export const DEFAULT_API_KEY_SORT: ApiKeySort = { field: "createdAt", direction: "desc" };

/**
 * 排序描述 → Drizzle orderBy 表达式。
 *
 * @param sort - 排序描述
 * @param columns - 目标表的 createdAt / name 列
 * @returns orderBy 可用的 SQL 表达式（name=按名称，createdAt=按创建时间）
 */
export function apiKeyOrderBy(
  sort: ApiKeySort,
  columns: { createdAt: AnyColumn; name: AnyColumn },
): SQL {
  const column = sort.field === "name" ? columns.name : columns.createdAt;
  return sort.direction === "asc" ? asc(column) : desc(column);
}

/**
 * 按排序描述比较两条 Key（插件/组织/legacy 多来源合并时使用）。
 *
 * 同值回退：字段相等时按 createdAt 同方向兜底，保证合并结果稳定。
 *
 * @param a - 左值（name + createdAt）
 * @param b - 右值（name + createdAt）
 * @param sort - 排序描述（缺省 createdAt desc）
 * @returns 比较结果（<0 表示 a 在前）
 */
export function compareApiKeyOrder(
  a: { name: string; createdAt: Date },
  b: { name: string; createdAt: Date },
  sort: ApiKeySort = DEFAULT_API_KEY_SORT,
): number {
  const direction = sort.direction === "asc" ? 1 : -1;
  if (sort.field === "name") {
    const byName = a.name.localeCompare(b.name);
    if (byName !== 0) return byName * direction;
  }
  return (a.createdAt.getTime() - b.createdAt.getTime()) * direction;
}
