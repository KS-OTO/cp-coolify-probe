/**
 * organization teams / dynamicAccessControl schema 契约。
 *
 * 断言方式与 `organization-plugin.test.ts` 一致：`getTableConfig` 读取 DDL 形状
 * （列名 / notNull / 索引 / 外键），确保与 better-auth 官方 schema map
 * （`team` / `teamMember` / `organizationRole`）逐字段对齐。
 */
import { describe, expect, it } from "bun:test";

import { getTableConfig, type PgTable } from "drizzle-orm/pg-core";

import { organizationRoleTable, teamMemberTable, teamTable } from "./organization-access";
import { invitationTable } from "./organization-plugin";

const columnNames = (table: PgTable) => getTableConfig(table).columns.map((column) => column.name);

const indexColumns = (table: PgTable) =>
  getTableConfig(table).indexes.map((entry) => ({
    columns: entry.config.columns.map((column) =>
      typeof column === "object" && "name" in column ? String(column.name) : String(column),
    ),
    unique: entry.config.unique === true,
  }));

const foreignTables = (table: PgTable) =>
  getTableConfig(table).foreignKeys.map((fk) => fk.reference().foreignTable[Symbol.for("drizzle:Name")]);

describe("organization-access schema（teams + dynamicAccessControl）", () => {
  it("物理表名与官方模型键一一对应", () => {
    expect(getTableConfig(teamTable).name).toBe("team");
    expect(getTableConfig(teamMemberTable).name).toBe("team_member");
    expect(getTableConfig(organizationRoleTable).name).toBe("organization_role");
  });

  it("team：name/memberCount/organizationId/createdAt 必填，updatedAt 可空", () => {
    expect(columnNames(teamTable).toSorted()).toEqual(
      ["created_at", "id", "member_count", "name", "organization_id", "updated_at"].toSorted(),
    );
    expect(teamTable.name.notNull).toBe(true);
    expect(teamTable.memberCount.notNull).toBe(true);
    expect(teamTable.memberCount.hasDefault).toBe(true);
    expect(teamTable.memberCount.getSQLType()).toBe("integer");
    expect(teamTable.organizationId.notNull).toBe(true);
    expect(teamTable.createdAt.notNull).toBe(true);
    expect(teamTable.updatedAt.notNull).toBe(false);
    expect(foreignTables(teamTable)).toEqual(["organization"]);
    expect(getTableConfig(teamTable).foreignKeys[0]?.onDelete).toBe("cascade");
  });

  it("teamMember：teamId/userId 索引 + 复合唯一，membershipKey 列级 unique，双外键级联", () => {
    expect(columnNames(teamMemberTable).toSorted()).toEqual(
      ["created_at", "id", "membership_key", "team_id", "user_id"].toSorted(),
    );
    expect(teamMemberTable.membershipKey.isUnique).toBe(true);
    expect(teamMemberTable.teamId.notNull).toBe(true);
    expect(teamMemberTable.userId.notNull).toBe(true);
    expect(indexColumns(teamMemberTable)).toEqual([
      { columns: ["team_id"], unique: false },
      { columns: ["user_id"], unique: false },
      { columns: ["team_id", "user_id"], unique: true },
    ]);
    expect(foreignTables(teamMemberTable)).toEqual(["team", "users"]);
    for (const fk of getTableConfig(teamMemberTable).foreignKeys) {
      expect(fk.onDelete).toBe("cascade");
    }
  });

  it("organizationRole：permission 为官方 string（JSON 文本），organizationId/role 建索引", () => {
    expect(columnNames(organizationRoleTable).toSorted()).toEqual(
      ["created_at", "id", "organization_id", "permission", "role", "updated_at"].toSorted(),
    );
    expect(organizationRoleTable.permission.getSQLType()).toBe("text");
    expect(organizationRoleTable.permission.notNull).toBe(true);
    expect(organizationRoleTable.role.notNull).toBe(true);
    expect(organizationRoleTable.organizationId.notNull).toBe(true);
    expect(organizationRoleTable.updatedAt.notNull).toBe(false);
    expect(indexColumns(organizationRoleTable)).toEqual([
      { columns: ["organization_id"], unique: false },
      { columns: ["role"], unique: false },
    ]);
    expect(foreignTables(organizationRoleTable)).toEqual(["organization"]);
  });

  it("invitation：teams 开启时官方 schema 的 teamId 可空列存在（属性键 teamId → team_id）", () => {
    expect(invitationTable.teamId.name).toBe("team_id");
    expect(invitationTable.teamId.notNull).toBe(false);
  });
});
