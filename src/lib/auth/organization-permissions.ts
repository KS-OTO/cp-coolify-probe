import type { OrganizationPermissionRegistry } from "@better-auth-ui/core/plugins/organization";

/**
 * 动态角色权限矩阵（UI 侧资源/动作清单）。
 *
 * 键与动作**逐项对齐** better-auth 官方 organization `defaultStatements`
 * （`better-auth/plugins/organization/access`）：
 * - organization: update / delete
 * - member: create / update / delete
 * - invitation: create / cancel
 * - team: create / update / delete
 * - ac: create / read / update / delete
 *
 * 禁止在此新增官方未声明的资源或动作——服务端 `checkForInvalidResources`
 * 会直接拒绝创建角色，UI 也会出现「可勾选但保存失败」的能力错位。
 * 一致性由 `organization-access.test.ts` 对官方 statements 做逐项断言。
 *
 * @remarks
 * 资源/动作标签暂用官方英文；三语文案由后续 localization 批次覆盖。
 * 本模块必须保持 client-safe（不 import 任何 better-auth 服务端入口），
 * 因为 `organization-plugin.tsx` → 客户端组件会加载它。
 */
export const ORGANIZATION_PERMISSION_REGISTRY: OrganizationPermissionRegistry = {
  organization: {
    label: "Organization",
    actions: {
      update: "Update organization",
      delete: "Delete organization",
    },
  },
  member: {
    label: "Members",
    actions: {
      create: "Invite member",
      update: "Update member role",
      delete: "Remove member",
    },
  },
  invitation: {
    label: "Invitations",
    actions: {
      create: "Create invitation",
      cancel: "Cancel invitation",
    },
  },
  team: {
    label: "Teams",
    actions: {
      create: "Create team",
      update: "Update team",
      delete: "Delete team",
    },
  },
  apiKey: {
    label: "API Keys",
    actions: {
      create: "Create API key",
      read: "Read API keys",
      update: "Update API key",
      delete: "Delete API key",
    },
  },
  ac: {
    label: "Roles",
    actions: {
      create: "Create role",
      read: "Read roles",
      update: "Update role",
      delete: "Delete role",
    },
  },
};
