import { createAccessControl } from "better-auth/plugins/access";
import { defaultStatements } from "better-auth/plugins/organization/access";

/**
 * 服务端动态访问控制（dynamicAccessControl）实例。
 *
 * better-auth 的 `organization({ dynamicAccessControl: { enabled: true } })`
 * 要求显式传入 `ac`（否则 create-role 端点抛 `MISSING_AC_INSTANCE`）。
 * 此处以官方 `defaultStatements` 构造，不新增资源/动作：
 * - organization: update / delete
 * - member: create / update / delete
 * - invitation: create / cancel
 * - team: create / update / delete
 * - ac: create / read / update / delete
 *
 * @remarks
 * 语句与角色定义必须与官方 `defaultAc` / `defaultRoles`（owner/admin/member）
 * 完全一致，由 `organization-access.test.ts` 逐项断言；如需业务自定义权限，
 * 新增 statement 后同步 `organization-permissions.ts` 的 UI 矩阵。
 */
/**
 * 官方默认 statements + API Key 组织权限（官方 api-key 文档要求为组织角色
 * 显式声明 apiKey 资源，否则只有 owner 可用组织 Key）。
 */
export const ORGANIZATION_AC_STATEMENTS = {
  ...defaultStatements,
  apiKey: ["create", "read", "update", "delete"],
} as const;

/** 与官方 `defaultAc` 等价的 AC 实例（服务端 `organization({ ac })` 入参） */
export const organizationAc = createAccessControl(ORGANIZATION_AC_STATEMENTS);

/** 组织内置角色（与官方 `defaultRoles` 的 statements 完全一致） */
export const organizationRoles = {
  owner: organizationAc.newRole({
    organization: ["update", "delete"],
    member: ["create", "update", "delete"],
    invitation: ["create", "cancel"],
    team: ["create", "update", "delete"],
    ac: ["create", "read", "update", "delete"],
    apiKey: ["create", "read", "update", "delete"],
  }),
  admin: organizationAc.newRole({
    organization: ["update"],
    invitation: ["create", "cancel"],
    member: ["create", "update", "delete"],
    team: ["create", "update", "delete"],
    ac: ["create", "read", "update", "delete"],
    apiKey: ["create", "read", "update", "delete"],
  }),
  member: organizationAc.newRole({
    organization: [],
    member: [],
    invitation: [],
    team: [],
    ac: ["read"],
    apiKey: [],
  }),
};
