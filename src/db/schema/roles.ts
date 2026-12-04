import { boolean, index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * 角色表（RBAC）。
 *
 * 管理系统角色及权限配置。
 * - `permissions`: JSONB 存储权限树（如 `["users:read","users:write"]`）
 */
export const roles = pgTable(
  "roles",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull().unique(),
    description: text("description"),
    permissions: jsonb("permissions").$type<string[]>().default([]),
    /** 预置角色标记（v2.2）：true=不可编辑/不可删除，仅可禁用 */
    isBuiltin: boolean("is_builtin").notNull().default(false),
    /** 启用状态（v2.2）：false=该角色用户禁止登录 */
    enabled: boolean("enabled").notNull().default(true),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  // 权限点包含查询（`permissions @> '["users:read"]'`）走 GIN，避免全表扫描
  (table) => [index("roles_permissions_gin_idx").using("gin", table.permissions)],
);
/** roles 表单行类型 */
export type Role = typeof roles.$inferSelect;
/** roles 表插入类型 */
export type NewRole = typeof roles.$inferInsert;
