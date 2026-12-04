import { createElement } from "react";

/**
 * better-auth-ui OAuth Provider 插件（shadcn 适配层）。
 *
 * 在官方 `oauthProviderPlugin` 之上挂载本地组件：
 * - 认证视图：同意页 / OAuth 感知注册页 / 账号选择页
 * - 安全设置卡片：已授权应用（`AuthorizedApplications`）
 * - 设置页签：OAuth 客户端管理（官方 `OAuthClients`，仅平台 admin；服务端
 *   `clientPrivileges` 同权限门）
 *
 * @remarks
 * - 个人客户端管理使用官方浏览器适配器；服务端 `clientPrivileges` 仅放行 admin；
 * - 组织客户端管理需自建 `organizationClientManager` 服务端端点，本轮不启用；
 * - `showConnectedApplications` 默认 true，由官方 core 决定是否贡献卡片。
 */
import { createAuthPlugin } from "@better-auth-ui/core";
import {
  oauthProviderPlugin as coreOAuthProviderPlugin,
  type OAuthProviderPluginOptions,
} from "@better-auth-ui/core/plugins/oauth-provider";
import { Code2 } from "lucide-react";

import { AuthorizedApplications } from "@/components/auth/oauth-provider/authorized-applications";
import { UserOAuthClients } from "@/components/auth/oauth-provider/oauth-clients";
import { OAuthConsent } from "@/components/auth/oauth-provider/oauth-consent";
import { OAuthSelectAccount } from "@/components/auth/oauth-provider/oauth-select-account";
import { OAuthSignUp } from "@/components/auth/oauth-provider/oauth-sign-up";

const clientManagementLabel = (label: string) =>
  createElement("span", { className: "flex items-center gap-1" }, createElement(Code2), label);

export const oauthProviderPlugin = createAuthPlugin(
  coreOAuthProviderPlugin.id,
  (options: OAuthProviderPluginOptions = {}) => {
    const core = coreOAuthProviderPlugin(options);

    return {
      ...core,
      views: {
        auth: {
          oauthConsent: OAuthConsent,
          // 独立路由，避免覆盖普通注册页（官方建议）
          oauthSignUp: OAuthSignUp,
          oauthSelectAccount: OAuthSelectAccount,
        },
      },
      ...(core.showConnectedApplications ? { securityCards: [AuthorizedApplications] } : {}),
      ...(core.clientManagement
        ? {
            settingsTabs: [
              {
                view: "oauthClients" as const,
                label: clientManagementLabel(core.localization.oauthClients),
                component: UserOAuthClients,
              },
            ],
          }
        : {}),
    };
  },
);
