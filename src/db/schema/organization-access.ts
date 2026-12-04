import { index, integer, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { organizationTable } from "./organization-plugin";
import { users } from "./users";

/**
 * better-auth organization 插件「团队 / 动态角色」扩展表。
 *
 * 仅在服务端启用下列插件选项时才会被 better-auth 访问（缺表会 500）：
 * ```ts
 * organization({
 *   teams: { enabled: true },
 *   dynamicAccessControl: { enabled: true },
 * })
 * ```
 *
 * @remarks
 * - 模型键（adapter schema map）必须是 `team` / `teamMember` / `organizationRole`，
 *   与 better-auth 的 `getDefaultModelName` 完全一致；大小写漂移会命中
 *   `The model "team" was not found in the schema object`
 * - 物理表名用 snake_case（仓库既有口径），属性键保持官方驼峰——drizzle adapter
 *   以属性键（`table[getFieldName(...)]`）定位列，物理名由列对象自带
 * - 官方 required 列一律 NOT NULL；可选列保持 nullable（避免官方省略写入报错）
 */
export const teamTable = pgTable(
  "team",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    /**
     * 团队席位计数（官方 `memberCount`：required + defaultValue 0 + input/returned=false，
     * 由 adapter `incrementOne`/`syncTeamMemberCount` 维护，禁止业务侧手写）。
     */
    memberCount: integer("member_count").notNull().default(0),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationTable.id, { onDelete: "cascade" }),
    /** 官方 `createdAt` required（create-team 路由总是写入） */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 官方 `updatedAt` optional + onUpdate */
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    // 官方 team.organizationId 声明 index:true（listTeams 按组织过滤）
    index("team_organization_id_idx").on(table.organizationId),
  ],
);

export const teamMemberTable = pgTable(
  "team_member",
  {
    id: text("id").primaryKey(),
    teamId: text("team_id")
      .notNull()
      .references(() => teamTable.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    /**
     * 官方 `membershipKey`（required=false + unique + input/returned=false）：
     * better-auth 写入 `base64url(sha256(JSON.stringify([teamId, userId])))`，
     * 用于并发加入团队时的幂等去重（唯一约束是最后一道防线）。
     */
    membershipKey: text("membership_key").unique(),
    /** 官方 optional（adapter `createTeamMemberWithKey` 总是写入） */
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    // 官方 teamMember.teamId / userId 均声明 index:true
    index("team_member_team_id_idx").on(table.teamId),
    index("team_member_user_id_idx").on(table.userId),
    // 官方通过 (teamId,userId) 回查幂等记录；复合唯一兜底防重复成员
    uniqueIndex("team_member_team_id_user_id_idx").on(table.teamId, table.userId),
  ],
);

export const organizationRoleTable = pgTable(
  "organization_role",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizationTable.id, { onDelete: "cascade" }),
    /** 动态角色名（组织内唯一性由路由层校验） */
    role: text("role").notNull(),
    /**
     * 权限声明 JSON 字符串（官方 `type:"string"`；`create-role` 路由写入
     * `JSON.stringify(permission)`，读侧由 better-auth 自行 `JSON.parse`）。
     * 禁止改 jsonb——与官方 schema 契约冲突（A-56 同类口径）。
     */
    permission: text("permission").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 官方 optional + onUpdate */
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (table) => [
    // 官方 organizationRole.organizationId / role 均声明 index:true
    index("organization_role_organization_id_idx").on(table.organizationId),
    index("organization_role_role_idx").on(table.role),
  ],
);

/** 团队行类型（插件模型 team） */
export type PluginTeam = typeof teamTable.$inferSelect;
/** 团队成员行类型（插件模型 teamMember） */
export type PluginTeamMember = typeof teamMemberTable.$inferSelect;
/** 组织动态角色行类型（插件模型 organizationRole） */
export type PluginOrganizationRole = typeof organizationRoleTable.$inferSelect;
