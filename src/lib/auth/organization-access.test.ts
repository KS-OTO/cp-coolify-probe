import { describe, expect, it } from "bun:test";

import { adminAc, defaultRoles, defaultStatements, memberAc, ownerAc } from "better-auth/plugins/organization/access";

import { ORGANIZATION_AC_STATEMENTS, organizationAc, organizationRoles } from "./organization-access";

/**
 * 服务端动态 AC 配置必须与官方 `defaultAc` / `defaultRoles` 等价；
 * 任何自造资源/动作/角色语句都会让 `hasPermission` 与官方端点判定分叉。
 */
describe("organization-access（dynamicAccessControl AC 配置）", () => {
  it("statements 与官方 defaultStatements 深相等", () => {
    // 官方 defaultStatements + api-key 文档要求的组织 apiKey 资源
    expect(ORGANIZATION_AC_STATEMENTS).toEqual({
      ...defaultStatements,
      apiKey: ["create", "read", "update", "delete"],
    });
    expect(organizationAc.statements).toEqual(ORGANIZATION_AC_STATEMENTS);
  });

  it("owner / admin / member 角色语句与官方 defaultRoles 完全一致", () => {
    const withApiKeys = (statements: Record<string, readonly string[]>) => ({
      ...statements,
      apiKey: ["create", "read", "update", "delete"],
    });
    expect(organizationRoles.owner.statements).toEqual(withApiKeys(ownerAc.statements));
    expect(organizationRoles.admin.statements).toEqual(withApiKeys(adminAc.statements));
    expect(organizationRoles.member.statements).toEqual({ ...memberAc.statements, apiKey: [] });
    expect(organizationRoles.owner.statements).toEqual(withApiKeys(defaultRoles.owner.statements));
  });

  it("角色授权行为与官方一致（spot check：member 无 member:create，owner 有）", () => {
    expect(organizationRoles.member.authorize({ member: ["create"] }).success).toBe(false);
    expect(organizationRoles.owner.authorize({ member: ["create"] }).success).toBe(true);
    expect(organizationRoles.admin.authorize({ ac: ["create", "read"] }).success).toBe(true);
  });
});
