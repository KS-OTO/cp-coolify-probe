import { index, integer, pgTable, text, timestamp, type AnyPgColumn } from "drizzle-orm/pg-core";

/**
 * 组织架构表。
 *
 * - `parentId`: 自引用父组织 ID（null = 顶层）
 * - `memberCount`: 冗余计数字段
 */
export const organizations = pgTable(
  "organizations",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    description: text("description"),
    /**
     * 父组织 ID（null = 顶层）。
     *
     * 自引用外键 + `onDelete: "set null"`：父组织被删时子组织提升为顶层，
     * 而非级联删除整棵子树（避免误删造成不可恢复的组织结构丢失）。
     */
    parentId: text("parent_id").references((): AnyPgColumn => organizations.id, {
      onDelete: "set null",
    }),
    memberCount: integer("member_count").default(0),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  // 树形渲染与「取子组织」按 parent_id 过滤
  (table) => [index("organizations_parent_id_idx").on(table.parentId)],
);
/** organizations 表单行类型 */
export type Organization = typeof organizations.$inferSelect;
/** organizations 表插入类型 */
export type NewOrganization = typeof organizations.$inferInsert;
