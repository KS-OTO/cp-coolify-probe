import { describe, expect, it } from "bun:test";

import {
  buildSsoOptions,
  buildSsoPlugins,
  SSO_DOMAIN_VERIFICATION_TOKEN_PREFIX,
  SSO_ORGANIZATION_PROVISIONING_ROLE,
} from "./sso-config";

/**
 * 官方 `@better-auth/sso` 服务端选项构建测试。
 *
 * 覆盖：域名验证开启与 TXT 前缀、组织自动开通角色、SAML 安全硬化默认值、
 * 插件实例可注册（id = sso），以及「不传入 UI 概念选项」的类型边界。
 */
describe("buildSsoOptions（组织级 SSO 服务端选项）", () => {
  it("开启域名验证并显式声明 TXT 前缀", () => {
    const options = buildSsoOptions();
    expect(options.domainVerification?.enabled).toBe(true);
    expect(options.domainVerification?.tokenPrefix).toBe(SSO_DOMAIN_VERIFICATION_TOKEN_PREFIX);
  });

  it("组织开通显式声明默认角色 member（不依赖官方隐式兜底）", () => {
    const options = buildSsoOptions();
    expect(options.organizationProvisioning?.disabled).toBeUndefined();
    expect(options.organizationProvisioning?.defaultRole).toBe(SSO_ORGANIZATION_PROVISIONING_ROLE);
    expect(SSO_ORGANIZATION_PROVISIONING_ROLE).toBe("member");
  });

  it("SAML 硬化：拒绝未关联 AuthnRequest 的响应 / 时间戳必备 / 弃用算法拒绝", () => {
    const saml = buildSsoOptions().saml;
    expect(saml?.enableInResponseToValidation).toBe(true);
    expect(saml?.allowIdpInitiated).toBe(false);
    expect(saml?.requireTimestamps).toBe(true);
    expect(saml?.algorithms?.onDeprecated).toBe("reject");
  });

  it("不显式信任 provider 的 email_verified（官方 deprecated 选项保持默认 false）", () => {
    const options = buildSsoOptions();
    expect(options.trustEmailVerified).toBeUndefined();
    expect(options.defaultOverrideUserInfo).toBeUndefined();
  });

  it("模型名保持官方默认（adapter schema map 键 ssoProvider）", () => {
    const options = buildSsoOptions();
    expect(options.modelName).toBeUndefined();
    expect(options.schema?.ssoProvider?.modelName).toBeUndefined();
  });
});

describe("buildSsoPlugins", () => {
  it("返回单个 sso 插件实例（id = sso，路径前缀 /sso）", () => {
    const plugins = buildSsoPlugins();
    expect(plugins).toHaveLength(1);
    expect(plugins[0]?.id).toBe("sso");
    expect(buildSsoPlugins()[0]?.endpoints).toBeDefined();
  });

  it("域名验证端点随 domainVerification.enabled 注册（request/verify 闭环）", () => {
    const plugin = buildSsoPlugins()[0] as unknown as {
      endpoints: Record<string, unknown>;
    };
    expect(Object.keys(plugin.endpoints)).toContain("requestDomainVerification");
    expect(Object.keys(plugin.endpoints)).toContain("verifyDomain");
  });
});
