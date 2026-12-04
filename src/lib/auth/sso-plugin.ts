import { createElement } from "react";

import {
  type AuthPluginLocalizationContext,
  type AuthPluginLocalizationResolver,
  createAuthPlugin,
} from "@better-auth-ui/core";
import {
  ssoPlugin as coreSsoPlugin,
  type SsoLocalization,
  type SsoPluginOptions,
} from "@better-auth-ui/core/plugins/sso";
import type { AuthPluginViews, OrganizationTab } from "@better-auth-ui/react";
import { ShieldCheck } from "lucide-react";

import { EmailFirstSignIn } from "@/components/auth/sso/email-first-sign-in";
import { OrganizationSsoProviders } from "@/components/auth/sso/organization-sso-providers";
import type { AuthViewProps, SettingsViewProps } from "@/lib/auth/auth-plugin";
import { jsonField } from "@/lib/json";
import { displayText } from "@/lib/text";

/**
 * 官方 core `ssoPlugin()` 实例形状（无语义推断，逐字对齐
 * `@better-auth-ui/core/plugins/sso` 的返回类型）。
 *
 * @remarks `localization` 是该选项归一后的**完整**文案表（官方默认英文，
 * 传入 `localization` 仅做深合并），UI 侧可直接安全读取。
 */
export interface CoreSsoPluginInstance {
  id: "sso";
  /** 是否用「邮箱优先 SSO 发现」替换标准登录视图 */
  emailFirst: boolean;
  /** 是否贡献组织级 SSO 提供方管理 */
  organization: boolean;
  /** 组织页签路由段（默认 `sso`） */
  path: string;
  /** 归一后的插件文案 */
  localization: SsoLocalization;
}

/**
 * 本项目 shadcn 版 SSO UI 插件实例。
 *
 * 显式声明（而非依赖工厂推断）的原因：官方工厂按 `organization` / `emailFirst`
 * 条件展开字段，推断结果是多分支联合，无法稳定满足 `createAuthPlugin` 的
 * `Omit<AuthPlugin,"id">` 约束；一旦失配，`useAuthPlugin(ssoPlugin)` 的泛型会
 * 回退到约束类型，`localization` 退化为 `Record<string, unknown> | undefined`。
 */
export type SsoAuthPlugin = CoreSsoPluginInstance & {
  /** 组织设置页 `sso` 页签（仅 `organization: true` 时贡献）。 */
  organizationTabs?: OrganizationTab[];
  /** `emailFirst: true` 时替换登录视图（邮箱优先发现组织 SSO）。 */
  views?: AuthPluginViews<AuthViewProps, SettingsViewProps>;
  /** 语言切换后按新文案重算页签标签（官方 localization resolver 契约）。 */
  _localizationResolver: AuthPluginLocalizationResolver;
};

/**
 * 构造组织设置页的 SSO 提供方页签。
 *
 * @param path - 页签路由段（来自 `SsoPluginOptions.path`，默认 `sso`）
 * @param label - 当前语言下的页签文案
 * @returns 单元素页签数组
 */
function buildOrganizationTabs(path: string, label: string): OrganizationTab[] {
  return [
    {
      id: "sso",
      path,
      label: createElement(
        "span",
        { className: "inline-flex items-center gap-1" },
        createElement(ShieldCheck, { "aria-hidden": true, className: "text-muted-foreground" }),
        label,
      ),
      component: OrganizationSsoProviders,
    },
  ];
}

/**
 * better-auth-ui SSO 插件（shadcn 适配层）。
 *
 * 在官方 `ssoPlugin` 之上补两处 UI 贡献：
 * - `organization: true` → 组织设置页 `sso` 页签（`OrganizationSsoProviders`）；
 * - `emailFirst: true` → 登录视图替换为邮箱优先的 SSO 发现（`EmailFirstSignIn`）。
 *
 * @param options - 官方 `SsoPluginOptions`（`emailFirst` / `organization` / `path` / `localization`）
 * @returns 含 UI 槽位的插件实例
 */
export const ssoPlugin = createAuthPlugin(
  coreSsoPlugin.id,
  (options: SsoPluginOptions = {}): SsoAuthPlugin => {
    const plugin = coreSsoPlugin(options);
    const localization = plugin.localization;

    return {
      ...plugin,
      ...(plugin.organization
        ? { organizationTabs: buildOrganizationTabs(plugin.path, localization.providerList) }
        : {}),
      ...(plugin.emailFirst
        ? {
            views: {
              auth: { signIn: EmailFirstSignIn },
            },
          }
        : {}),
      _localizationResolver: (resolvedPlugin, context: AuthPluginLocalizationContext) => ({
        ...resolvedPlugin,
        ...(plugin.organization
          ? {
              organizationTabs: buildOrganizationTabs(
                plugin.path,
                displayText(jsonField(context.localization, "providerList")),
              ),
            }
          : {}),
      }),
    };
  },
);
