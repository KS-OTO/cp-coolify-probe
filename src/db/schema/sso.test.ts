import { getTableColumns } from "drizzle-orm";

import { describe, expect, it } from "bun:test";

import { getTableConfig } from "drizzle-orm/pg-core";

import { ssoProvider } from "./sso";

/**
 * `ssoProvider` 表 schema 契约（better-auth `@better-auth/sso` 1.7.18）。
 *
 * 用户故事：作为组织管理员，我需要把组织的 IdP（OIDC/SAML）注册成 provider，
 * 让成员用企业邮箱登录；作为系统，我需要 provider 行与官方插件的字段名逐字一致，
 * 否则 adapter 读取（按属性键索引表对象）会抛「field does not exist」。
 */
describe("ssoProvider schema（官方 SSO 插件表）", () => {
  const columns = getTableColumns(ssoProvider);

  it("字段集与官方 schema.ssoProvider 逐字一致（驼峰属性键）", () => {
    expect(Object.keys(columns).toSorted()).toEqual(
      [
        "createdAt",
        "domain",
        "domainVerified",
        "id",
        "issuer",
        "oidcConfig",
        "organizationId",
        "providerId",
        "samlConfig",
        "updatedAt",
        "userId",
      ].toSorted(),
    );
  });

  it("物理列名为 snake_case，且 OIDC/SAML 配置按官方 type:string 存文本", () => {
    expect(columns.oidcConfig.name).toBe("oidc_config");
    expect(columns.samlConfig.name).toBe("saml_config");
    expect(columns.providerId.name).toBe("provider_id");
    expect(columns.domainVerified.name).toBe("domain_verified");
    expect(columns.oidcConfig.dataType).toBe("string");
    expect(columns.samlConfig.dataType).toBe("string");
    expect(columns.oidcConfig.notNull).toBe(false);
    expect(columns.samlConfig.notNull).toBe(false);
  });

  it("issuer / providerId / domain 必填，providerId 唯一（重复注册返回 422 的依赖）", () => {
    expect(columns.issuer.notNull).toBe(true);
    expect(columns.domain.notNull).toBe(true);
    expect(columns.providerId.notNull).toBe(true);
    expect(columns.providerId.isUnique).toBe(true);
  });

  it("userId / organizationId 可空（个人 provider 与组织 provider 同表）", () => {
    expect(columns.userId.notNull).toBe(false);
    expect(columns.organizationId.notNull).toBe(false);
    expect(columns.domainVerified.notNull).toBe(false);
  });

  it("时间戳列带 DB 默认值（插件不写 createdAt/updatedAt，缺失会触发 NOT NULL 违约）", () => {
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
    expect(columns.createdAt.hasDefault).toBe(true);
    expect(columns.updatedAt.hasDefault).toBe(true);
  });

  it("外键：userId 注销置空（保留组织 SSO），organizationId 随组织级联删除", () => {
    const config = getTableConfig(ssoProvider);
    const foreignTables = config.foreignKeys.map((fk) => fk.reference().foreignTable[Symbol.for("drizzle:Name")]);
    expect(foreignTables).toEqual(["users", "organization"]);

    const byColumn = new Map(config.foreignKeys.map((fk) => [fk.reference().columns[0]?.name, fk.onDelete]));
    expect(byColumn.get("user_id")).toBe("set null");
    expect(byColumn.get("organization_id")).toBe("cascade");
  });

  it("按组织 / 按用户建普通索引（provider 列表与配额统计路径）", () => {
    const config = getTableConfig(ssoProvider);
    expect(config.indexes.map((entry) => entry.config.unique)).toEqual([false, false]);
    expect(
      config.indexes.map((entry) => entry.config.columns.map((column) => ("name" in column ? column.name : undefined))),
    ).toEqual([["organization_id"], ["user_id"]]);
  });
});
