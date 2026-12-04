import { describe, expect, it } from "bun:test";

import type { BetterAuthDBSchema } from "@better-auth/core/db";
import { initGetFieldName } from "@better-auth/core/db/adapter";
import { getTableConfig } from "drizzle-orm/pg-core";

import { buildAuthPlugins } from "@/lib/auth/plugins";

import { invitationTable, memberTable, organizationTable } from "./organization-plugin";

/**
 * organization-plugin schema 导出契约（组织插件表组）。
 */
describe("organization-plugin schema 导出", () => {
  it("导出组织/成员/邀请三表定义", () => {
    expect(organizationTable).toBeDefined();
    expect(memberTable).toBeDefined();
    expect(invitationTable).toBeDefined();
  });
});

/** DDL 配置：getTableConfig 实例化列外键回调与额外配置回调（索引）。 */
const organizationConfig = getTableConfig(organizationTable);
const memberConfig = getTableConfig(memberTable);
const invitationConfig = getTableConfig(invitationTable);

describe("organization-plugin 表 DDL 形状（索引 / 外键）", () => {
  it("组织表 parentId 建索引（项目树形组织按父级查询）；slug 仅列级 unique（与 auth generate 输出一致）", () => {
    expect(organizationConfig.indexes).toHaveLength(1);
    expect(
      organizationConfig.indexes[0].config.columns.map((column) => ("name" in column ? column.name : undefined)),
    ).toEqual(["parent_id"]);
    expect(organizationTable.slug.isUnique).toBe(true);
  });

  it("成员表：组织内成员唯一 + 按用户/按组织索引（官方 organizationId index:true），双外键级联", () => {
    expect(memberConfig.indexes.map((entry) => entry.config.unique)).toEqual([true, false, false]);
    expect(
      memberConfig.indexes[0].config.columns.map((column) => ("name" in column ? column.name : undefined)),
    ).toEqual(["organization_id", "user_id"]);
    expect(memberConfig.foreignKeys).toHaveLength(2);
    for (const fk of memberConfig.foreignKeys) {
      expect(fk.reference().columns.map((column) => column.name)).toHaveLength(1);
      expect(fk.onDelete).toBe("cascade");
    }
    const foreignTables = memberConfig.foreignKeys.map((fk) => fk.reference().foreignTable[Symbol.for("drizzle:Name")]);
    expect(foreignTables).toEqual(["organization", "users"]);
  });

  it("邀请表：按组织与邮箱建索引，邀请随邀请人注销级联失效", () => {
    expect(invitationConfig.indexes).toHaveLength(2);
    const indexedColumns = invitationConfig.indexes.map((entry) =>
      entry.config.columns.map((column) => ("name" in column ? column.name : undefined)),
    );
    expect(indexedColumns).toEqual([["organization_id"], ["email"]]);
    // A-59：官方 invitation.expiresAt required；迁移 0022 先回填 created_at+48h 再收紧 NOT NULL
    expect(invitationTable.expiresAt.notNull).toBe(true);
    expect(invitationConfig.foreignKeys).toHaveLength(2);
    const foreignTables = invitationConfig.foreignKeys.map(
      (fk) => fk.reference().foreignTable[Symbol.for("drizzle:Name")],
    );
    expect(foreignTables).toEqual(["organization", "users"]);
    for (const fk of invitationConfig.foreignKeys) {
      expect(fk.onDelete).toBe("cascade");
    }
  });

  it("组织 metadata 列为 text（A-56：对齐官方 type:string；adapter 写前 JSON.stringify / 读后 betterJSONParse，两入口读写一致由 W5 DAL 归一保证）", () => {
    const metadataColumn = organizationConfig.columns.find((column) => column.name === "metadata");
    expect(metadataColumn?.getSQLType()).toBe("text");
  });
});

/**
 * A-16（ARCH-P1-7 / V-8）契约测试：
 * drizzle adapter `checkMissingFields`/`convertWhereClause` 以
 * `表对象[getFieldName({model, field})]` 取列，而 drizzle 表对象只暴露 JS 属性键
 * （SQL 列名在列对象 `name` 上）。因此 organization additionalFields 若声明
 * `fieldName: "parent_id"`（下划线蛇形），解析名将命中不了属性键 `parentId`，
 * 任何经 adapter 携带 parentId 的 create/where/select 抛
 * 「The field "parentId" does not exist in the "organization" Drizzle schema」。
 * 修复 = plugins.ts（W1）删除 `fieldName`，键名即正确 DB 字段名。
 * 本测试用真实 `initGetFieldName`（@better-auth/core/db/adapter）与真实插件声明
 * （buildAuthPlugins）驱动断言，非镜像实现。
 */
describe("organization additionalFields ↔ drizzle 表属性键映射（A-16 契约）", () => {
  interface OrgAdditionalFieldDecl {
    type?: string;
    required?: boolean;
    fieldName?: string;
  }

  const organizationPlugin = buildAuthPlugins({
    oauthProviders: [],
    url: "http://localhost:3000",
  })?.find((plugin) => plugin.id === "organization");

  const additionalFields: Record<string, OrgAdditionalFieldDecl> =
    (
      organizationPlugin as
        | {
            options?: {
              schema?: { organization?: { additionalFields?: Record<string, OrgAdditionalFieldDecl> } };
            };
          }
        | undefined
    )?.options?.schema?.organization?.additionalFields ?? {};

  it("插件声明了 parentId 树形扩展（守护：声明被误删时本契约失守可见）", () => {
    expect(additionalFields.parentId).toBeDefined();
  });

  for (const [field, attribute] of Object.entries(additionalFields)) {
    it(`声明字段 ${field} 经 adapter getFieldName 解析后必须命中 organization 表属性键`, () => {
      const getFieldName = initGetFieldName({
        schema: { organization: { fields: { [field]: attribute } } } as unknown as BetterAuthDBSchema,
        usePlural: false,
      });
      const resolved = getFieldName({ model: "organization", field });
      expect(
        resolved in organizationTable,
        `解析名 "${resolved}" 不在 organization 表属性键中：adapter 将做表对象["${resolved}"] 取列并抛 "field does not exist"（不得声明蛇形 fieldName）`,
      ).toBe(true);
    });
  }
});
