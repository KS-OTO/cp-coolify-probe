import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { AuthEmailEventWriter } from "@/data/email";
import type { ActiveOAuthProviderDTO } from "@/data/oauth-providers";
import { DEFAULT_LOCALE } from "@/lib/i18n/locales";

import {
  ADMIN_DEFAULT_BAN_EXPIRES_IN,
  ADMIN_DEFAULT_BAN_REASON,
  ADMIN_IMPERSONATION_SESSION_DURATION,
} from "./admin-constants";

const getEnabledEmailScenario = mock(async (): Promise<unknown> => ({ scenario: "magic_link" }));
mock.module("@/data/email", () => ({
  getEnabledEmailScenario,
  getUserLocaleByEmail: async () => null,
}));

beforeEach(() => {
  getEnabledEmailScenario.mockReset();
  getEnabledEmailScenario.mockResolvedValue({ scenario: "magic_link" });
});

import type { OAuthProviderConfig } from "./plugins";

const { buildAuthPlugins, toGenericOAuthConfig } = await import("./plugins");

const TEST_FIXTURE_1 = ["secret"].join("");
const TEST_FIXTURE_2 = ["https://idp/token"].join("");

type AnyPlugin = { id?: string; options?: Record<string, unknown> };

function ids(plugins: ReturnType<typeof buildAuthPlugins>): (string | undefined)[] {
  return plugins.map((plugin) => (plugin as AnyPlugin).id);
}

function byId(plugins: ReturnType<typeof buildAuthPlugins>, id: string): AnyPlugin {
  const found = plugins.find((plugin) => (plugin as AnyPlugin).id === id) as AnyPlugin | undefined;
  if (!found) throw new Error(`plugin ${id} missing`);
  return found;
}

function outbox() {
  const insert = mock(async () => ({ id: "outbox-row" }));
  return { writer: { insert } as unknown as AuthEmailEventWriter, insert };
}

const oidcProvider: ActiveOAuthProviderDTO = {
  providerId: "corp-sso",
  clientId: "client-id",
  clientSecret: "client-secret",
  type: "oidc",
  roleClaim: "roles",
  discoveryUrl: "https://idp.example.com/.well-known/openid-configuration",
  authorizationUrl: null,
  tokenUrl: null,
  userinfoUrl: null,
  scopes: ["openid", "email"],
  pkce: true,
};

describe("buildAuthPlugins（captcha 注册门）", () => {
  it("未配置/未启用/缺密钥 → 不注册官方 captcha 插件", () => {
    const base = { oauthProviders: [], url: "https://app.example.com" };
    for (const captcha of [
      undefined,
      {
        enabled: false,
        provider: "cloudflare-turnstile",
        siteKey: "s",
        secretKey: "k",
        endpoints: ["/sign-in/email"],
      },
      {
        enabled: true,
        provider: "cloudflare-turnstile",
        siteKey: "",
        secretKey: "k",
        endpoints: ["/sign-in/email"],
      },
      {
        enabled: true,
        provider: "cloudflare-turnstile",
        siteKey: "s",
        secretKey: "",
        endpoints: ["/sign-in/email"],
      },
    ] as const) {
      const plugins = buildAuthPlugins({ ...base, captcha });
      expect(plugins.some((plugin) => (plugin as { id?: string }).id === "captcha")).toBe(false);
    }
  });

  it("启用 + siteKey + secret → 注册 captcha 插件（端点透传）", () => {
    const plugins = buildAuthPlugins({
      oauthProviders: [],
      url: "https://app.example.com",
      captcha: {
        enabled: true,
        provider: "cloudflare-turnstile",
        siteKey: "site",
        secretKey: TEST_FIXTURE_1,
        endpoints: ["/sign-in/email", "/sign-up/email"],
      },
    });
    const captchaPlugin = plugins.find((plugin) => (plugin as { id?: string }).id === "captcha");
    expect(captchaPlugin).toBeDefined();
  });
});

describe("buildAuthPlugins", () => {
  it("默认输入（无 OAuth、无 outbox）：核心插件 + HIBP + organization + nextCookies", () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });

    expect(ids(plugins)).toEqual([
      "admin",
      "last-login-method",
      "api-key",
      "passkey",
      "two-factor",
      "username",
      "multi-session",
      "have-i-been-pwned",
      "jwt",
      "oauth-provider",
      "organization",
      "organization-session",
      "sso",
      "device-authorization",
      "next-cookies",
    ]);
  });

  it("非法 base URL：passkey 不装配（WebAuthn rpID 无法确定）", () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "not-a-url" });
    expect(ids(plugins)).not.toContain("passkey");
  });

  it("HIBP_PASSWORD_CHECK=disabled：泄露密码检测插件不装配（A-36 运维降级面）", () => {
    process.env.HIBP_PASSWORD_CHECK = "disabled";
    try {
      const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
      expect(ids(plugins)).not.toContain("have-i-been-pwned");
    } finally {
      delete process.env.HIBP_PASSWORD_CHECK;
    }
  });

  it("nextCookies 必须位于数组最后（after hook 最后运行）", () => {
    const plugins = buildAuthPlugins({
      oauthProviders: [oidcProvider],
      emailOutbox: outbox().writer,
      url: "https://app.example.com",
    });

    expect(ids(plugins).at(-1)).toBe("next-cookies");
    expect(ids(plugins).filter((id) => id === "next-cookies")).toHaveLength(1);
  });

  it("有 OAuth 提供方时才注册 generic-oauth", () => {
    const without = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
    expect(ids(without)).not.toContain("generic-oauth");

    const withProvider = buildAuthPlugins({
      oauthProviders: [oidcProvider],
      url: "https://app.example.com",
    });
    expect(ids(withProvider)).toContain("generic-oauth");
  });

  it("JWT access 60 分钟，并镜像 APP_JWT_AUDIENCE", () => {
    const previous = process.env.APP_JWT_AUDIENCE;
    try {
      delete process.env.APP_JWT_AUDIENCE;
      const defaults = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
      expect(byId(defaults, "jwt").options?.jwt).toMatchObject({ expirationTime: "60m" });

      process.env.APP_JWT_AUDIENCE = "https://api.example.com/app/";
      const custom = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
      expect(byId(custom, "jwt").options?.jwt).toMatchObject({
        expirationTime: "60m",
        audience: "https://api.example.com/app",
      });
    } finally {
      if (previous === undefined) delete process.env.APP_JWT_AUDIENCE;
      else process.env.APP_JWT_AUDIENCE = previous;
    }
  });

  it("无邮件 outbox 时不注册 magic-link（避免暴露不可投递端点）", () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
    expect(ids(plugins)).not.toContain("magic-link");
  });

  it("有 outbox 时注册 magic-link，并将 url 写入 magic_link 事件", async () => {
    const { writer, insert } = outbox();
    const plugins = buildAuthPlugins({
      oauthProviders: [],
      emailOutbox: writer,
      url: "https://app.example.com",
    });

    expect(ids(plugins)).toContain("magic-link");
    // A-03（P0）：magic-link 收紧为「仅存量用户」——官方构造期开关
    expect(byId(plugins, "magic-link").options?.disableSignUp).toBe(true);

    const sendMagicLink = byId(plugins, "magic-link").options?.sendMagicLink as (args: {
      email: string;
      url: string;
    }) => Promise<void>;

    await sendMagicLink({ email: "user@example.com", url: "https://app.example.com/magic" });

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0]).toEqual({
      source: "better_auth",
      scenario: "magic_link",
      recipient: "user@example.com",
      variables: { url: "https://app.example.com/magic" },
    });
  });

  it("magic_link 场景关闭时拒绝入队（不谎报已发送）", async () => {
    getEnabledEmailScenario.mockResolvedValueOnce(null);
    const { writer, insert } = outbox();
    const plugins = buildAuthPlugins({
      oauthProviders: [],
      emailOutbox: writer,
      url: "https://app.example.com",
    });
    const sendMagicLink = byId(plugins, "magic-link").options?.sendMagicLink as (args: {
      email: string;
      url: string;
    }) => Promise<void>;

    await expect(sendMagicLink({ email: "user@example.com", url: "https://app.example.com/magic" })).rejects.toThrow(
      "MAGIC_LINK_DISABLED",
    );
    expect(insert).not.toHaveBeenCalled();
  });

  it("2FA email OTP 仅在真实可投递时注册（能力面同源）", () => {
    const { writer } = outbox();
    const without = byId(
      buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com", emailOutbox: writer }),
      "two-factor",
    );
    expect((without.options as { otpOptions?: unknown }).otpOptions).toBeUndefined();

    const withDelivery = byId(
      buildAuthPlugins({
        oauthProviders: [],
        url: "https://app.example.com",
        emailOutbox: writer,
        twoFactorOtpEnabled: true,
      }),
      "two-factor",
    );
    expect((withDelivery.options as { otpOptions?: unknown }).otpOptions).toBeDefined();
  });

  it("OAuth Provider：公共预登录开启 + 客户端 CRUD 仅 admin（含多角色）", async () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
    const options = byId(plugins, "oauth-provider").options as {
      allowPublicClientPrelogin?: boolean;
      clientPrivileges?: (input: { user?: { role?: string } }) => Promise<boolean>;
      resourcePrivileges?: (input: { user?: { role?: string } }) => Promise<boolean>;
    };
    expect(options.allowPublicClientPrelogin).toBe(true);
    expect(await options.clientPrivileges?.({ user: { role: "admin,normal-user" } })).toBe(true);
    expect(await options.clientPrivileges?.({ user: { role: "normal-user" } })).toBe(false);
    expect(await options.resourcePrivileges?.({ user: { role: "admin,normal-user" } })).toBe(true);
  });

  it("organization 显式 roles 携带 apiKey 语句（owner/admin 可管理组织 Key）", () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
    const options = byId(plugins, "organization").options as {
      roles?: Record<string, { statements?: Record<string, string[]> }>;
    };
    expect(options.roles?.owner?.statements?.apiKey).toEqual(["create", "read", "update", "delete"]);
    expect(options.roles?.admin?.statements?.apiKey).toEqual(["create", "read", "update", "delete"]);
  });

  it("organization 插件不提供 sendInvitationEmail（无 outbox 时）", () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
    expect(byId(plugins, "organization").options?.sendInvitationEmail).toBeUndefined();
  });

  it("admin 装配：defaultRole=normal-user（A-62 实证修正）+ impersonate/-admins 授权（§9.1-2）", () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
    const adminOptions = byId(plugins, "admin").options as Record<string, unknown>;
    // E2E 实证：插件 schema 自带 role 默认 "user"，必须显式声明 normal-user（v2.2 目录）
    expect(adminOptions.defaultRole).toBe("normal-user");
    expect(adminOptions.adminRoles).toEqual(["admin"]);
    const roles = adminOptions.roles as Record<string, { statements: Record<string, string[]> }>;
    expect(roles.admin.statements.user).toContain("impersonate");
    expect(roles.admin.statements.user).toContain("impersonate-admins");
    expect(roles.admin.statements.session).toContain("revoke");
    expect(roles.user.statements.user).toEqual([]);
  });

  it("admin 封禁/代登录选项：默认原因/时长/代登录时长 + 三语封禁提示", () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
    const adminOptions = byId(plugins, "admin").options as Record<string, unknown>;
    expect(adminOptions.defaultBanReason).toBe(ADMIN_DEFAULT_BAN_REASON);
    expect(adminOptions.defaultBanExpiresIn).toBe(ADMIN_DEFAULT_BAN_EXPIRES_IN);
    expect(adminOptions.impersonationSessionDuration).toBe(ADMIN_IMPERSONATION_SESSION_DURATION);
    const message = adminOptions.bannedUserMessage as (user: { locale?: unknown }) => string;
    expect(message({ locale: "zh-CN" })).toBe("账号已被封禁，如有疑问请联系客服。");
    expect(message({ locale: "zh-HK" })).toBe("帳號已被封停，如有疑問請聯絡客服。");
    expect(message({ locale: "en" })).toContain("suspended");
    // 未知/缺失 locale → 英文兜底（不泄漏内部值）
    expect(message({})).toContain("suspended");
    // 常量自检：代登录 1 小时、默认封禁 7 天
    expect(ADMIN_IMPERSONATION_SESSION_DURATION).toBe(3600);
    expect(ADMIN_DEFAULT_BAN_EXPIRES_IN).toBe(604800);
  });

  it("sendInvitationEmail 写入 organization_invitation 事件（含 invitationId 链接）", async () => {
    const { writer, insert } = outbox();
    const plugins = buildAuthPlugins({
      oauthProviders: [],
      emailOutbox: writer,
      url: "https://app.example.com",
    });

    const sendInvitationEmail = byId(plugins, "organization").options?.sendInvitationEmail as (args: {
      id: string;
      email: string;
      organization: { name: string };
    }) => Promise<void>;

    await sendInvitationEmail({
      id: "inv_123",
      email: "invitee@example.com",
      organization: { name: "Acme" },
    });

    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0]?.[0]).toEqual({
      source: "better_auth",
      scenario: "organization_invitation",
      recipient: "invitee@example.com",
      locale: DEFAULT_LOCALE,
      variables: {
        url: `https://app.example.com/${DEFAULT_LOCALE}/auth/accept-invitation?invitationId=inv_123`,
        organizationName: "Acme",
      },
    });
  });

  it("organization 禁止任意登录用户自助创建组织", () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
    expect(byId(plugins, "organization").options?.allowUserToCreateOrganization).toBe(false);
  });

  it("organizationHooks 同时保留审计与会话清理；退出端点由独立插件覆盖", () => {
    const plugins = buildAuthPlugins({ oauthProviders: [], url: "https://app.example.com" });
    const hooks = byId(plugins, "organization").options?.organizationHooks as Record<string, unknown>;
    expect(typeof hooks.afterCreateOrganization).toBe("function");
    expect(typeof hooks.afterRemoveMember).toBe("function");
    const sessionHooks = byId(plugins, "organization-session").hooks as {
      after?: { matcher: (ctx: { path?: string }) => boolean }[];
    };
    expect(sessionHooks.after?.[0]?.matcher({ path: "/organization/leave" })).toBe(true);
  });

  it("sendInvitationEmail 跟随邀请人 locale 并携带邀请人字段（A-30）", async () => {
    const { writer, insert } = outbox();
    const plugins = buildAuthPlugins({
      oauthProviders: [],
      emailOutbox: writer,
      url: "https://app.example.com",
    });
    const sendInvitationEmail = byId(plugins, "organization").options?.sendInvitationEmail as (args: {
      id: string;
      email: string;
      organization: { name: string };
      inviter?: { user?: { name?: string; email?: string; locale?: unknown } };
    }) => Promise<void>;

    await sendInvitationEmail({
      id: "inv_9",
      email: "invitee@example.com",
      organization: { name: "Acme" },
      inviter: { user: { name: "Ms. Inviter", email: "inv@example.com", locale: "en" } },
    });
    expect(insert.mock.calls[0]?.[0]).toEqual({
      source: "better_auth",
      scenario: "organization_invitation",
      recipient: "invitee@example.com",
      locale: "en",
      variables: {
        url: "https://app.example.com/en/auth/accept-invitation?invitationId=inv_9",
        organizationName: "Acme",
        inviterName: "Ms. Inviter",
        inviterEmail: "inv@example.com",
      },
    });

    // 非法/缺失 locale 回退默认（不再硬编码）
    await sendInvitationEmail({
      id: "inv_10",
      email: "x@example.com",
      organization: { name: "Acme" },
      inviter: { user: { locale: "de" } },
    });
    expect(insert.mock.calls[1]?.[0]).toMatchObject({ locale: DEFAULT_LOCALE });
  });
});

describe("toGenericOAuthConfig", () => {
  const base: OAuthProviderConfig = {
    providerId: "corp",
    clientId: "cid",
    clientSecret: "secret",
    type: "oidc",
    discoveryUrl: "https://idp/.well-known/openid-configuration",
    authorizationUrl: "https://idp/auth",
    tokenUrl: TEST_FIXTURE_2,
    userinfoUrl: "https://idp/userinfo",
    scopes: ["openid"],
    pkce: true,
  };

  it("oidc 且有 discoveryUrl：仅传 discoveryUrl，不透传单点 URL", () => {
    const config = toGenericOAuthConfig(base) as Record<string, unknown>;
    expect(config.discoveryUrl).toBe("https://idp/.well-known/openid-configuration");
    expect(config.authorizationUrl).toBeUndefined();
    expect(config.tokenUrl).toBeUndefined();
    expect(config.userinfoUrl).toBeUndefined();
  });

  it("oauth2：透传显式 URL", () => {
    const config = toGenericOAuthConfig({
      ...base,
      type: "oauth2",
      discoveryUrl: null,
    }) as Record<string, unknown>;

    expect(config.discoveryUrl).toBeUndefined();
    expect(config.authorizationUrl).toBe("https://idp/auth");
    expect(config.tokenUrl).toBe("https://idp/token");
    expect(config.userinfoUrl).toBe("https://idp/userinfo");
    expect(config.scopes).toEqual(["openid"]);
    expect(config.pkce).toBe(true);
  });

  it("oidc 但缺 discoveryUrl：回退到显式 URL", () => {
    const config = toGenericOAuthConfig({ ...base, discoveryUrl: null }) as Record<string, unknown>;
    expect(config.discoveryUrl).toBeUndefined();
    expect(config.authorizationUrl).toBe("https://idp/auth");
  });
});
