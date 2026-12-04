/**
 * 条目列表服务端筛选条件（A14：关键词 / 匹配方式 / 来源 / 启停）。
 *
 * 从 `policies-admin.ts` 拆出：主文件保持行数上限，筛选条件独立可测，
 * 且 `listAdminPolicyEntries` 的圈复杂度留在预算内。
 */
import "server-only";
import { sql, type SQL } from "drizzle-orm";

/** 条目匹配方式（与 `rule_entries.entry_type` 取值一致） */
export type AdminEntryTypeFilter = "domain" | "wildcard" | "regex" | "adblock";

/** 条目来源（与 `rule_entries.origin` 取值一致） */
export type AdminEntryOriginFilter = "user" | "source";

/** 条目筛选入参（未传的字段不参与 WHERE）。 */
export interface AdminEntryFilters {
  /** 关键词：对 `pattern` 与 `raw_pattern` 做 ILIKE 匹配 */
  q?: string | undefined;
  /** 匹配方式筛选 */
  entryType?: AdminEntryTypeFilter | undefined;
  /** 来源筛选 */
  origin?: AdminEntryOriginFilter | undefined;
  /** 启停筛选（不传为全部） */
  enabled?: boolean | undefined;
}

/**
 * `q` → ILIKE 模式（转义 `%` / `_` / `\`，防通配符放大搜索语义）。
 *
 * @param q - 用户关键词
 * @returns ILIKE 模式；未传或 trim 后为空串时为 null
 */
export function likePattern(q: string | undefined): string | null {
  const trimmed = q?.trim();
  if (trimmed === undefined || trimmed === "") return null;
  return `%${trimmed.replaceAll(/[%_\\]/g, (ch) => `\\${ch}`)}%`;
}

/**
 * 追加条目筛选条件（原地修改 `where`）。
 *
 * @param where - WHERE 片段数组
 * @param filters - 筛选入参
 */
export function pushEntryFilters(where: SQL[], filters: AdminEntryFilters): void {
  const pattern = likePattern(filters.q);
  if (pattern !== null) {
    where.push(sql`(en.pattern ILIKE ${pattern} OR en.raw_pattern ILIKE ${pattern})`);
  }
  if (filters.entryType !== undefined) where.push(sql`en.entry_type = ${filters.entryType}`);
  if (filters.origin !== undefined) where.push(sql`en.origin = ${filters.origin}`);
  if (filters.enabled !== undefined) where.push(sql`en.enabled = ${filters.enabled}`);
}
