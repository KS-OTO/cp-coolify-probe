import { createAuthPlugin } from "@better-auth-ui/core";
import {
  organizationPlugin as coreOrganizationPlugin,
  type OrganizationPluginOptions,
} from "@better-auth-ui/core/plugins/organization";
import { Briefcase } from "lucide-react";

import { AcceptInvitation } from "@/components/auth/organization/accept-invitation";
import { OrganizationsSettings } from "@/components/auth/organization/organizations-settings";
import { ORGANIZATION_PERMISSION_REGISTRY } from "@/lib/auth/organization-permissions";

/**
 * 组织 slug 的 URL 前缀（唯一来源）。
 *
 * 路由侧（`/dashboard/organization/@acme/settings`）与 UI 插件侧必须同值，
 * 否则 catch-all 的 `@` 校验（A-83）与组件拼链接的 `slugPrefix` 会分叉。
 */
export const ORGANIZATION_SLUG_PREFIX = "@";

/**
 * UI 插件的服务端对齐默认值（A-32）。
 *
 * `src/lib/auth/plugins.ts` 的组织插件设 `allowUserToCreateOrganization:false`
 * （租户由管理后台创建），UI 必须同步关闭「创建组织」入口，否则会出现
 * 「按钮可见 → 官方端点 FORBIDDEN」的能力错位；`slugPrefix` 同理。
 * 调用方显式传值时仍以调用方为准（prov 目前传同名值，行为不变）。
 *
 * teams / dynamicAccessControl 与服务端 `organization()` 严格同开（用户裁决）：
 * - 服务端：`teams: { enabled: true }`、`dynamicAccessControl: { enabled: true }`
 * - 客户端：`organizationClient({ teams: { enabled: true }, dynamicAccessControl: { enabled: true } })`
 * 任一侧漂移都会让 UI 页签可达而端点 404/400，因此默认值集中在此，
 * 调用方只需传入 `slug` 等动态参数。
 */
const SERVER_ALIGNED_DEFAULTS: OrganizationPluginOptions = {
  slugPrefix: ORGANIZATION_SLUG_PREFIX,
  allowOrganizationCreation: false,
  teams: true,
  dynamicAccessControl: {
    enabled: true,
    permissions: ORGANIZATION_PERMISSION_REGISTRY,
  },
};

export const organizationPlugin = createAuthPlugin(
  coreOrganizationPlugin.id,
  (options: OrganizationPluginOptions = {}) => {
    const core = coreOrganizationPlugin({ ...SERVER_ALIGNED_DEFAULTS, ...options });

    return {
      ...core,
      localization: core.localization,
      views: {
        auth: { acceptInvitation: AcceptInvitation },
      },
      settingsTabs: [
        {
          view: "organizations",
          label: (
            <>
              <Briefcase className="text-muted-foreground" />
              {core.localization.organizations}
            </>
          ),
          component: OrganizationsSettings,
        },
      ],
    };
  },
);
