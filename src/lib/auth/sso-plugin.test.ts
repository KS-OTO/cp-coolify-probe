import { describe, expect, it } from "bun:test";

import { EmailFirstSignIn } from "@/components/auth/sso/email-first-sign-in";
import { OrganizationSsoProviders } from "@/components/auth/sso/organization-sso-providers";

import { ssoPlugin } from "./sso-plugin";

/**
 * `ssoPlugin` UI 插件工厂测试（官方 `@better-auth-ui/core/plugins/sso` 适配层）。
 *
 * - 组织页签随 `organization` 开关贡献（id/path 与路由白名单同值）；
 * - 登录视图随 `emailFirst` 开关替换；
 * - 文案为官方默认 + 深合并覆盖，`_localizationResolver` 在语言切换后重算页签。
 */
describe("ssoPlugin（UI SSO 插件工厂）", () => {
  it("默认贡献组织 sso 页签（id/path 均为 sso，组件为 OrganizationSsoProviders）", () => {
    const plugin = ssoPlugin();
    expect(plugin.id).toBe("sso");
    expect(plugin.organizationTabs).toHaveLength(1);
    expect(plugin.organizationTabs?.[0]?.id).toBe("sso");
    expect(plugin.organizationTabs?.[0]?.path).toBe("sso");
    expect(plugin.organizationTabs?.[0]?.component).toBe(OrganizationSsoProviders);
  });

  it("organization: false 时不贡献页签", () => {
    const plugin = ssoPlugin({ organization: false });
    expect(plugin.organizationTabs).toBeUndefined();
  });

  it("自定义 path 透传到页签路由段", () => {
    const plugin = ssoPlugin({ organization: true, path: "enterprise-sso" });
    expect(plugin.organizationTabs?.[0]?.path).toBe("enterprise-sso");
  });

  it("默认 emailFirst 替换登录视图为 EmailFirstSignIn", () => {
    const plugin = ssoPlugin();
    expect(plugin.views?.auth?.signIn).toBe(EmailFirstSignIn as unknown as never);
  });

  it("emailFirst: false 时不替换登录视图", () => {
    const plugin = ssoPlugin({ emailFirst: false });
    expect(plugin.views).toBeUndefined();
  });

  it("localization 深合并：覆盖键生效，未覆盖键保留官方英文默认", () => {
    const plugin = ssoPlugin({ localization: { providerList: "企业 SSO" } });
    expect(plugin.localization.providerList).toBe("企业 SSO");
    expect(plugin.localization.addProvider).toBe("Add SSO provider");
  });

  it("_localizationResolver 在语言切换后按新文案重算页签", () => {
    const plugin = ssoPlugin();
    const resolved = plugin._localizationResolver?.(
      { id: "sso", localization: plugin.localization },
      {
        direction: "ltr",
        languageTag: "zh-CN",
        localization: { ...plugin.localization, providerList: "SSO 提供方" },
      },
    ) as { organizationTabs?: { label: { props: { children: unknown[] } } }[] } | undefined;

    const label = resolved?.organizationTabs?.[0]?.label;
    expect(label).toBeDefined();
    // 标签是 span(icon, text) 结构：第二个子节点为本地化文案
    expect(label?.props.children).toContain("SSO 提供方");
  });
});
