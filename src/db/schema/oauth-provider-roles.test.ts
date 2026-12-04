import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { oauthProviderRoles } from "./oauth-provider-roles";

/**
 * oauth_provider_roles 表 schema 导出契约（OAuth 角色规则表）。
 */
describe("oauth-provider-roles schema 导出", () => {
  it("导出表定义与行类型", async () => {
    const mod = await import("./oauth-provider-roles");
    expect(mod.oauthProviderRoles).toBeDefined();
  });
});

const rolesConfig = getTableConfig(oauthProviderRoles);

describe("oauth-provider-roles 表 DDL 形状", () => {
  it("(provider_id, external_role) 组合唯一：同一来源内角色名不可重复", () => {
    expect(rolesConfig.indexes).toHaveLength(1);
    const unique = rolesConfig.indexes[0];
    expect(unique.config.unique).toBe(true);
    expect(unique.config.columns.map((column) => ("name" in column ? column.name : undefined))).toEqual([
      "provider_id",
      "external_role",
    ]);
  });

  it("provider_id 外键指向 oauth_providers.provider_id 且随源删除级联清理", () => {
    const fk = rolesConfig.foreignKeys[0];
    expect(fk.reference().columns.map((column) => column.name)).toEqual(["provider_id"]);
    expect(fk.reference().foreignTable[Symbol.for("drizzle:Name")]).toBe("oauth_providers");
    expect(fk.reference().foreignColumns.map((column) => column.name)).toEqual(["provider_id"]);
    expect(fk.onDelete).toBe("cascade");
  });
});
