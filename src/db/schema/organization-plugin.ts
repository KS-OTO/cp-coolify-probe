import { index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { users } from "./users";

/**
 * better-auth organization 插件表（v2.2 契约 §2.5）。
 *
 * 对齐官方 schema（organization/member/invitation）：
 * - `organization.parentId`：项目树形组织扩展（additionalFields），旧 organizations 表迁移来源
 * - `member`：组织成员（多对多，SaaS 语义）
 * - `invitation`：成员邀请（owner/admin 可发）
 *
 * @remarks
 * - 必须注册进 drizzleAdapter schema map（缺模型 better-auth 启动抛错）
 * - 旧自定义 organizations 表随迁移 M5 废弃删除
 */
export const organizationTable = pgTable(
  "organization",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    /** 官方必填唯一字段（迁移时由 name 派生 + 冲突后缀） */
    slug: text("slug").notNull().unique(),
    logo: text("logo"),
    /**
     * 组织元数据（A-56 裁决：类型定为 text，对齐官方 `type:"string"`）。
     * 官方 adapter 写前 `JSON.stringify`、读后 `betterJSONParse`（非字符串原样返回）；
     * 自研 DAL 写侧须存 JSON 字符串、读侧容错 parse、禁止对字符串 spread——
     * 两入口读写一致由 W5（tenant-org）保证。旧 jsonb 两态数据由迁移 0022
     * `USING metadata::text` 归一（jsonb 值转合法 JSON 文本，可逆回滚 `::jsonb`）。
     */
    metadata: text("metadata"),
    /**
     * 项目扩展：父组织（树形架构，旧 organizations.parent_id）。
     * A-16：better-auth organization additionalFields 必须用属性键 `parentId`
     * 声明（不得声明 `fieldName: "parent_id"`）——drizzle adapter 以解析名索引
     * 表对象属性键取列；物理 SQL 列名 `parent_id` 由列对象自带。契约测试见
     * organization-plugin.test.ts。
     */
    parentId: text("parent_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index().on(table.parentId),
    // 官方 slug 声明 unique+index:true（organization.mjs:714-726）；`auth generate`
    // 实测只输出列级 .unique()（唯一约束自带索引），不另出独立 btree——仓库同构，
    // 勿加 slug 冗余索引（DoD §6.6-4 零 diff 实证口径，2026-10-30）
  ],
);

export const memberTable = pgTable(
  "member",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /** 组织内角色：owner / admin / member */
    role: text("role").notNull().default("member"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex().on(table.organizationId, table.userId),
    index().on(table.userId),
    // 官方 member.organizationId 声明 index:true（organization.mjs:744-758）。
    // ARCH-P2-3 认为唯一索引前缀行为可接受，但 `auth generate`/CLI check 以官方元数据
    // 为准——补独立索引换取零 diff（纯读加速冗余，member 表写入频度低）
    index("member_organization_id_idx").on(table.organizationId),
  ],
);

export const invitationTable = pgTable(
  "invitation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationTable.id, { onDelete: "cascade" }),
    /** 邀请邮箱 */
    email: text("email").notNull(),
    /** 受邀组织角色 */
    role: text("role").notNull().default("member"),
    /**
     * 受邀加入的团队（teams 插件开启时官方 schema 才有此列，required=false）。
     * 缺列会让 `inviteMember({ teamId })` / 团队邀请列表在写读两侧报
     * "field does not exist"；物理列名 snake_case、属性键必须为 teamId。
     */
    teamId: text("team_id"),
    /** pending / accepted / rejected / canceled */
    status: text("status").notNull().default("pending"),
    /** A-59：官方 required；迁移 0022 先回填 created_at+48h 再收紧 NOT NULL */
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    inviterId: text("inviter_id")
      .notNull()
      // OCR-M1：邀请随邀请人注销级联失效（账号自删已启用，否则外键阻塞注销）
      .references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index().on(table.organizationId), index().on(table.email)],
);

/** 组织表单行类型（v2.2 插件模型；旧 organizations.ts 的 Organization 为 v2.1 遗留） */
export type PluginOrganization = typeof organizationTable.$inferSelect;
/** 组织成员行类型 */
export type PluginOrganizationMember = typeof memberTable.$inferSelect;
/** 组织邀请行类型 */
export type PluginOrganizationInvitation = typeof invitationTable.$inferSelect;
