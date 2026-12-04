// oxlint-disable max-lines -- 插件装配单一入口；拆分文件会重复 BetterAuthOptions 契约与共享策略解析
import type { BetterAuthOptions } from "better-auth";
import { nextCookies } from "better-auth/next-js";
import { createAccessControl, haveIBeenPwned, jwt, lastLoginMethod } from "better-auth/plugins";

import { oauthProvider } from "@better-auth/oauth-provider";
import { passkey } from "@better-auth/passkey";
import { admin } from "better-auth/plugins/admin";
import { captcha } from "better-auth/plugins/captcha";
import { deviceAuthorization } from "better-auth/plugins/device-authorization";
import { emailOTP } from "better-auth/plugins/email-otp";
import { genericOAuth, type GenericOAuthConfig } from "better-auth/plugins/generic-oauth";
import { magicLink } from "better-auth/plugins/magic-link";
import { multiSession } from "better-auth/plugins/multi-session";
import { organization } from "better-auth/plugins/organization";
import { phoneNumber } from "better-auth/plugins/phone-number";
import type { PhoneNumberOptions } from "better-auth/plugins/phone-number";
import { username } from "better-auth/plugins/username";

import { getEnabledEmailScenario, type AuthEmailEventWriter } from "@/data/email";
import type { ActiveOAuthProviderDTO } from "@/data/oauth-providers";
import {
  ADMIN_DEFAULT_BAN_EXPIRES_IN,
  ADMIN_DEFAULT_BAN_REASON,
  ADMIN_IMPERSONATION_SESSION_DURATION,
  resolveBannedUserMessage,
} from "@/lib/auth/admin-constants";
import { ADMIN_SESSION_STATEMENTS, ADMIN_USER_STATEMENTS } from "@/lib/auth/admin-statements";
import { buildApiKeyServerPlugin } from "@/lib/auth/api-key-server-plugin";
import type { CaptchaSettings } from "@/lib/auth/captcha-settings";
import { buildDeviceAuthorizationOptions } from "@/lib/auth/device-authorization-config";
import { buildEmailOtpOptions } from "@/lib/auth/email-otp-config";
import { buildEnvQQOAuthConfigs } from "@/lib/auth/env-social-providers";
import { buildOAuthProfileCapture } from "@/lib/auth/oauth-hooks";
import { organizationAc, organizationRoles } from "@/lib/auth/organization-access";
import {
  buildOrganizationSessionPlugin,
  mergeOrganizationHooks,
} from "@/lib/auth/organization-session-hooks";
import { buildOrganizationAuditHooks } from "@/lib/auth/plugin-model-audit";
import { DEFAULT_AUTH_POLICY, type AuthPolicy } from "@/lib/auth/policy";
import { getUserRole } from "@/lib/auth/session-user";
import { buildSsoPlugins } from "@/lib/auth/sso-config";
import { AUTH_TOKEN_TTL_MINUTES } from "@/lib/auth/token-ttl";
import { buildTwoFactorPlugin } from "@/lib/auth/two-factor-server-options";
import { buildUsernameServerOptions } from "@/lib/auth/username-policy";
import { contractInput } from "@/lib/contract/input";
import { DEFAULT_LOCALE, isValidLocale } from "@/lib/i18n/locales";

/** 单个 OAuth 提供方配置（与 better-auth genericOAuth config 项对应） */
export interface OAuthProviderConfig {
  providerId: string;
  clientId: string;
  clientSecret: string;
  type: "oidc" | "oauth2";
  discoveryUrl: string | null;
  authorizationUrl: string | null;
  tokenUrl: string | null;
  userinfoUrl: string | null;
  scopes: string[];
  pkce: boolean;
}

/** 将 OAuth 提供方映射为 genericOAuth config */
export function toGenericOAuthConfig(provider: OAuthProviderConfig): GenericOAuthConfig {
  return {
    providerId: provider.providerId,
    clientId: provider.clientId,
    clientSecret: provider.clientSecret,
    ...(provider.type === "oidc" && provider.discoveryUrl
      ? { discoveryUrl: provider.discoveryUrl }
      : {
          authorizationUrl: provider.authorizationUrl ?? undefined,
          tokenUrl: provider.tokenUrl ?? undefined,
          userinfoUrl: provider.userinfoUrl ?? undefined,
        }),
    scopes: provider.scopes,
    pkce: provider.pkce,
    // OIDC（discovery 模式）强制 id_token 验签：官方在 discovery 缺 jwks_uri 时
    // 静默降级为「不验签」，恶意/残缺 IdP 可让 sub/email/roles 来自未验签 JWT。
    // 显式端点模式（无 discovery）不设此开关——官方此时无 idTokenConfig，
    // 设置会令该 provider 完全不可用（管理端应优先配置 discovery）。
    ...(provider.type === "oidc" && provider.discoveryUrl
      ? { requireIdTokenVerification: true }
      : {}),
  };
}

// 1.7.14 `AdminOptions.roles` 要求 `Role`（createAccessControl().newRole() 产物），
// 不接受 { permissions } 字面量（access/types.d.mts:18——{authorize, statements}）。
// 语句全集 = 官方 defaultStatements（access/statement.mjs 逐字对齐），
// 常量与只读权限矩阵共用 ./admin-statements 单一事实源；
// 封禁/代登录默认值见 ./admin-constants（客户端封禁弹窗同源导入）。

/**
 * passkey 插件（rpID/origin 从 BETTER_AUTH_URL 派生）。
 *
 * @returns 插件数组（URL 非法时不注册，避免启动失败）
 */
function buildPasskeyPlugins(baseUrl: string): NonNullable<BetterAuthOptions["plugins"]> {
  try {
    const url = new URL(baseUrl);
    return [
      passkey({
        rpID: url.hostname,
        rpName: "Open Template",
        origin: url.origin,
        authenticatorSelection: { userVerification: "required", residentKey: "preferred" },
      }),
    ];
  } catch {
    return [];
  }
}

function buildCorePlugins(
  emailOutbox: AuthEmailEventWriter | undefined,
  baseUrl: string,
  twoFactorOtpEnabled: boolean,
  issuer: string,
  policy: AuthPolicy,
): NonNullable<BetterAuthOptions["plugins"]> {
  // 函数内构造：避免模块求值期副作用（config.test/plugins.test mock
  // "better-auth/plugins" 时 createAccessControl 替身仅在调用期可用）
  const adminAccess = createAccessControl({
    user: [...ADMIN_USER_STATEMENTS],
    session: [...ADMIN_SESSION_STATEMENTS],
  });
  return [
    admin({
      // A-62 / A-08（角色默认值单一事实源，2026-10-30 E2E 实证修正）：
      // admin 插件 schema 自带 role 字段且默认 "user"，先于 additionalFields 落值；
      // 不显式声明时注册用户角色会落为 "user"（v2.2 目录要求 normal-user）。
      // 故由插件 defaultRole 声明唯一有效默认；DDL/additionalFields 默认仅作
      // API/DB 兜底（三方同值 normal-user）。/admin/create-user 仍被端点白名单拒绝（A-17）。
      defaultRole: "normal-user",
      adminRoles: ["admin"],
      // Phase 3：官方 admin 选项补齐（封禁/代登录）。
      // - defaultBanReason/defaultBanExpiresIn：管理端省略原因/时长时的官方兜底，
      //   与封禁弹窗默认值同源常量；
      // - impersonationSessionDuration：代登录会话固定 1 小时（显式化官方默认）；
      // - bannedUserMessage：BANNED_USER 三语提示（按用户 locale 选择）。
      defaultBanReason: ADMIN_DEFAULT_BAN_REASON,
      defaultBanExpiresIn: ADMIN_DEFAULT_BAN_EXPIRES_IN,
      impersonationSessionDuration: ADMIN_IMPERSONATION_SESSION_DURATION,
      bannedUserMessage: resolveBannedUserMessage,
      // 裁决 §9.1-2（W5 跨租户组织写 = 官方 admin impersonation 一次性会话，
      // Main/W0 增补指令）：平台 admin 角色显式授予 impersonate + impersonate-admins
      // （组织 owner 常本身即平台 admin 角色，官方 defaultRoles.admin 不含
      // impersonate-admins，routes.mjs:588-595 对同类角色直接拒绝）+ session revoke/delete。
      // 其余语句与官方 defaultRoles.admin 全集逐字保持（仅追加 impersonate-admins）。
      // `user` 角色与官方 defaultRoles.user 同为空集，装配面显式化（不留隐式默认依赖）。
      roles: {
        admin: adminAccess.newRole({
          user: [...ADMIN_USER_STATEMENTS],
          session: [...ADMIN_SESSION_STATEMENTS],
        }),
        user: adminAccess.newRole({ user: [], session: [] }),
        // 1.7.16：admin set-role/create-user 只接受本 access control 中声明的角色；
        // 业务角色目录的 normal-user / paid-user 必须同步声明，否则官方端点拒绝。
        "normal-user": adminAccess.newRole({ user: [], session: [] }),
        "paid-user": adminAccess.newRole({ user: [], session: [] }),
      },
    }),
    lastLoginMethod({ storeInDatabase: true }),
    // #135/#136：API Key 生成/生命周期/验证统交 better-auth api-key 插件
    // （档位 90/180/365 天 + 永不过期，配置见 api-key-server-plugin.ts）
    buildApiKeyServerPlugin(),
    // WebAuthn 通行密钥（无密码强认证）；rpID/origin 必须与部署域名一致
    ...buildPasskeyPlugins(baseUrl),
    buildTwoFactorPlugin(emailOutbox, twoFactorOtpEnabled, issuer, policy),
    // 用户名登录：与 email 并存（username 可空，注册页可选填写）
    username(buildUsernameServerOptions()),
    // 多账号并存：同浏览器切换多个账户（better-auth-ui multiSessionPlugin 对应）
    multiSession({ maximumSessions: 5 }),
  ];
}

/**
 * OAuth 提供方插件（DB/环境变量驱动的 genericOAuth）。
 *
 * @param oauthProviders - 已启用的提供方
 * @returns 插件实例数组（无提供方时为空）
 */
function buildOAuthPlugins(
  oauthProviders: ActiveOAuthProviderDTO[],
): NonNullable<BetterAuthOptions["plugins"]> {
  const dbConfigs = oauthProviders.map((p) => ({
    ...toGenericOAuthConfig(p),
    // v2.2.5：mapProfileToUser 提取外部角色（按 role_claim）→
    // 新用户签名载荷 / 已绑定 attempts 记录（判定在 databaseHooks）
    mapProfileToUser: buildOAuthProfileCapture(
      p.providerId,
      p.roleClaim === "type" || p.roleClaim === "none" ? p.roleClaim : "roles",
    ),
  }));
  const config = [...dbConfigs, ...buildEnvQQOAuthConfigs()];
  if (config.length === 0) return [];
  return [genericOAuth({ config })];
}

/** APP JWT 目标有效期（产品裁定 2026-11-30；与 `app-auth` 的 aud 校验同源） */
const APP_ACCESS_JWT_EXPIRATION = "60m";

/** `APP_JWT_AUDIENCE` 归一：去尾斜杠；未配置时使用 better-auth baseURL 默认 aud */
function appJwtAudience(): string | undefined {
  const raw = process.env.APP_JWT_AUDIENCE?.trim();
  return raw ? raw.replace(/\/+$/, "") : undefined;
}

/**
 * 本系统作为 OAuth 2.1 / OIDC Provider（IdP）的服务端插件。
 *
 * - 依赖官方 `jwt()` 插件签发 ID Token / JWT 访问令牌（`/jwks` 公钥集）；
 * - `loginPage` / `consentPage` 使用**无 locale 前缀**路径，由 `proxy.ts` 的
 *   intlayer 协商补 `/{locale}`（与站内 navigate 约定一致），query 原样保留；
 * - 默认 scope 取官方最小集（openid/profile/email/offline_access）；
 * - 不开启动态客户端注册（RFC 7591）：客户端由管理端/内部业务系统通过受保护
 *   的服务端接口登记，个人开发者设置页（better-auth-ui `oauth-clients`）不启用；
 * - 资源管理端点仅 admin 可用（官方默认任何登录用户可管理资源）。
 *
 * @returns 插件数组（jwt + oauthProvider）
 */
function buildOAuthProviderPlugins(): NonNullable<BetterAuthOptions["plugins"]> {
  const audience = appJwtAudience();
  return [
    jwt({
      jwt: {
        expirationTime: APP_ACCESS_JWT_EXPIRATION,
        ...(audience ? { audience } : {}),
      },
      jwks: { keyPairConfig: { alg: "EdDSA" } },
    }),
    oauthProvider({
      loginPage: "/auth/sign-in",
      consentPage: "/auth/oauth-consent",
      signup: { page: "/auth/oauth-sign-up" },
      selectAccount: {
        page: "/auth/select-account",
        // prompt=select_account 由插件直接重定向；无显式 prompt 时不主动打断
        shouldRedirect: async () => false,
      },
      scopes: ["openid", "profile", "email", "offline_access"],
      allowDynamicClientRegistration: false,
      // BAUI consent 视图必须校验签名授权查询；官方 Setup 要求开启该端点。
      allowPublicClientPrelogin: true,
      // 客户端 CRUD 仅平台 admin（多角色逗号分隔也必须识别）；普通用户不得
      // 通过 /oauth2/create-client 注册任意 redirect_uri 的钓鱼客户端。
      clientPrivileges: async ({ user }) =>
        (getUserRole(user) ?? "")
          .split(",")
          .map((role) => role.trim())
          .includes("admin"),
      resourcePrivileges: async ({ user }) =>
        (getUserRole(user) ?? "")
          .split(",")
          .map((role) => role.trim())
          .includes("admin"),
    }),
  ];
}

/**
 * 邮箱魔法链接（无密码登录）：仅在邮件通道可用时注册，避免无投递能力时暴露端点。
 *
 * @param emailOutbox - 认证邮件 outbox（可选）
 * @returns 插件实例数组
 */
function buildMagicLinkPlugins(
  emailOutbox: AuthEmailEventWriter | undefined,
): NonNullable<BetterAuthOptions["plugins"]> {
  if (!emailOutbox) return [];
  return [
    magicLink({
      // 官方默认 "plain"：一次性登录令牌明文落 verification 表，DB 读权限/备份
      // 泄露即可直接登入；与 reset/verify 令牌同口径改为哈希存储。
      storeToken: "hashed",
      // A-03（P0，ARCH-P0-1）：magic-link 收紧为「仅存量用户无密码登录」——
      // 邮箱不存在时官方直接 createUser（magic-link/index.mjs:173-182），
      // 会旁路 allow_registration 注册熔断与 registration_identifier 策略。
      // disableSignUp 为构造期常量，无法感知 DB 动态注册开关；因此
      // user.create.before 汇合点仍有 assertSignUpAllowedForCreate 动态兜底
      // （role-login-guard），双层防线：本开关关建号，钩子拦开关翻转窗口。
      disableSignUp: true,
      expiresIn: AUTH_TOKEN_TTL_MINUTES.magicLink * 60,
      sendMagicLink: async ({ email, url }) => {
        // 场景关闭时不得静默入队：否则接口仍返回“已发送”，邮件却永远发不出。
        if (!(await getEnabledEmailScenario("magic_link"))) {
          throw new Error("MAGIC_LINK_DISABLED");
        }
        await emailOutbox.insert({
          source: "better_auth",
          scenario: "magic_link",
          recipient: email,
          variables: { url },
        });
      },
    }),
  ];
}

/** 邀请邮件 outbox 入参构造（A-30；从 sendInvitationEmail 回调拆出，行为不变） */
interface InvitationEmailArgs {
  id: string;
  email: string;
  organization: { name: string };
  inviter?: { user?: { name?: string | null; email?: string | null; locale?: unknown } };
}

/** 解析邀请人 locale（受邀者可能未注册、无库内 locale；邀请人是唯一可靠 locale 源；非法/缺失回退默认） */
function invitationLocale(inviter: InvitationEmailArgs["inviter"]): string {
  const raw = inviter?.user?.locale;
  return typeof raw === "string" && isValidLocale(raw) ? raw : DEFAULT_LOCALE;
}

function buildInvitationEmailInput(
  args: InvitationEmailArgs,
  url: string,
): Parameters<AuthEmailEventWriter["insert"]>[0] {
  // A-30：邀请邮件语言与链接 locale 跟随邀请人偏好，不再硬编码 DEFAULT_LOCALE
  const locale = invitationLocale(args.inviter);
  const variables: Record<string, string> = {
    url: `${url}/${locale}/auth/accept-invitation?invitationId=${args.id}`,
    organizationName: args.organization.name,
  };
  if (args.inviter?.user?.name) variables.inviterName = args.inviter.user.name;
  if (args.inviter?.user?.email) variables.inviterEmail = args.inviter.user.email;
  return {
    source: "better_auth",
    scenario: "organization_invitation",
    recipient: args.email,
    locale,
    variables,
  };
}

/**
 * 组织（多租户）插件：parentId 树形经 additionalFields；邀请邮件经 outbox 投递。
 *
 * @param emailOutbox - 认证邮件 outbox（可选）
 * @param url - 站点 baseURL（邀请链接前缀）
 * @returns 插件实例数组
 */
function buildOrganizationPlugins(
  emailOutbox: AuthEmailEventWriter | undefined,
  url: string,
): NonNullable<BetterAuthOptions["plugins"]> {
  return [
    organization({
      // 插件写库不经过 internalAdapter → databaseHooks 不触发；审计与会话清理
      // 都走官方 organizationHooks（同名 afterRemoveMember 在 mergeOrganizationHooks 内串联）。
      organizationHooks: contractInput<
        NonNullable<Parameters<typeof organization>[0]>["organizationHooks"]
      >(mergeOrganizationHooks(buildOrganizationAuditHooks())),
      // 组织级动态角色 + 团队（官方 access control，禁止自造权限名）
      ac: organizationAc,
      // 官方默认 admin 角色不含 apiKey 资源；不使用本表则组织 Key 只有 owner 可见。
      roles: organizationRoles,
      teams: { enabled: true },
      dynamicAccessControl: { enabled: true },
      // 内部租户后台：组织由管理后台创建，禁止任意登录用户自助建组织
      allowUserToCreateOrganization: false,
      schema: {
        organization: {
          additionalFields: {
            // A-16/C-03（W6 契约测试同步）：**禁止**声明 `fieldName:"parent_id"`——
            // drizzle adapter 用 getFieldName() 返回值直接索引表对象（属性键），
            // `表对象["parent_id"]` 不存在 → 任何经 adapter 携带 parentId 的
            // create/where/select 抛「field does not exist」。drizzle 列对象的
            // 物理 SQL 名 parent_id 由 schema 自动映射，无需 fieldName 重定向。
            parentId: {
              type: "string",
              required: false,
            },
          },
        },
      },
      ...(emailOutbox
        ? {
            sendInvitationEmail: async (args: {
              id: string;
              email: string;
              organization: { name: string };
              inviter?: {
                user?: { name?: string | null; email?: string | null; locale?: unknown };
              };
            }) => {
              await emailOutbox.insert(buildInvitationEmailInput(args, url));
            },
          }
        : {}),
    }),
  ];
}

/**
 * 泄露密码检测（A-36）：官方 `haveIBeenPwned` 插件（k-匿名 range 查询，
 * 仅上传 SHA-1 前 5 位）。生效面：/sign-up/email、/change-password、
 * /reset-password 等默认 paths 的 password.hash 前置校验。
 *
 * 降级语义（05-security/§3.2 要求「超时/离线不阻断注册」）：官方插件在上游
 * 不可达时抛 INTERNAL_SERVER_ERROR（fail-closed，会阻断注册），故提供运维
 * 开关 `HIBP_PASSWORD_CHECK=disabled` 显式降级（构造期生效，翻转需重启）；
 * 国内网络可达性存疑时部署文档指导置 disabled，错误码 PASSWORD_COMPROMISED
 * 的字段级三语呈现由前端 errors.ts 承接（W2/A-36 UI 行）。
 *
 * @returns 插件数组（默认启用；env 显式 disabled 时为空）
 */
export function buildPasswordBreachPlugins(
  policy: AuthPolicy = DEFAULT_AUTH_POLICY,
): NonNullable<BetterAuthOptions["plugins"]> {
  // 管理端开关默认开；env 显式 disabled 作为部署级强制降级，仍优先关闭。
  if (!policy.passwordBreachCheck || process.env.HIBP_PASSWORD_CHECK === "disabled") return [];
  return [haveIBeenPwned()];
}

/**
 * 人机验证（官方 captcha 插件；Cloudflare Turnstile）。
 *
 * 仅在「管理端启用 + site key + 可解密 secret」三项齐全时注册：
 * - 选项在实例创建时固化 → 管理端保存后需重建 auth 实例（见 index.ts）；
 * - 端点列表来自 `system_settings`（默认注册/登录/重置密码）；
 * - 失败 fail-closed（官方行为），与限流/审计互不替代。
 *
 * @param settings - 配置（undefined/未启用 → 不注册）
 * @returns 插件数组（0 或 1 项）
 */
function buildCaptchaPlugins(
  settings: CaptchaSettings | undefined,
): NonNullable<BetterAuthOptions["plugins"]> {
  if (!settings?.enabled || !settings.siteKey || !settings.secretKey) return [];
  return [
    captcha({
      provider: settings.provider,
      secretKey: settings.secretKey,
      endpoints: [...settings.endpoints],
      // 审计 F7 取舍：客户端 widget 带 `action=CAPTCHA_ACTION`（真实 token 会回传，
      // 便于 Cloudflare 侧区分流量），但服务端**不**设 `expectedAction` —— 实测官方
      // 「总是通过」测试键的 siteverify 响应不含 `action`（只有
      // `metadata.result_with_testing_key`），开启该校验会让测试键环境一律 403
      // `Captcha verification failed`。本控件单一用途，token 已由 sitekey+secret
      // 绑定站点，跨上下文重放价值不足以牺牲可回归的测试链路。
    }),
  ];
}

/** 插件装配策略（未传时使用默认值） */
function resolvePluginPolicy(policy: AuthPolicy | undefined): AuthPolicy {
  return policy ?? DEFAULT_AUTH_POLICY;
}

/** 邮件消息类插件是否可用（直接调用方未传投递面时保持兼容语义） */
function isEmailMessagingReady(input: {
  emailOutbox?: AuthEmailEventWriter | undefined;
  emailDeliveryReady?: boolean | undefined;
}): boolean {
  return input.emailOutbox !== undefined && (input.emailDeliveryReady ?? true);
}

/** 2FA 邮件 OTP 因子是否可用 */
function isTwoFactorOtpEnabled(
  input: {
    twoFactorOtpEnabled?: boolean | undefined;
    emailDeliveryReady?: boolean | undefined;
  },
  policy: AuthPolicy,
): boolean {
  return (
    input.twoFactorOtpEnabled === true &&
    policy.twoFactorEmailOtp &&
    (input.emailDeliveryReady ?? true)
  );
}

/**
 * 构建 better-auth 插件数组。
 *
 * 与服务端能力对应（客户端于 src/lib/auth/client.ts 注册同名 client 插件；
 * 例外：genericOAuth 在 1.7 走 social-provider 通道，官方要求**移除**
 * genericOAuthClient()（1-7-upgrade-guide，C-02），haveIBeenPwned 纯服务端）。
 *
 * @param input - OAuth 提供方、邮件 outbox（邀请/魔法链接投递）与站点 URL
 * @returns 插件实例数组
 */
export function buildAuthPlugins(input: {
  oauthProviders: ActiveOAuthProviderDTO[];
  emailOutbox?: AuthEmailEventWriter | undefined;
  url: string;
  captcha?: CaptchaSettings | undefined;
  /** 官方 phoneNumber 选项（index.ts 异步装配；未提供则不注册手机号能力） */
  phoneNumberOptions?: PhoneNumberOptions | undefined;
  /** 邮件可投递：2FA email OTP 注册门（与 capabilities 同源） */
  twoFactorOtpEnabled?: boolean | undefined;
  /** 邮件是否真实可投递（magic-link/emailOTP 注册门） */
  emailDeliveryReady?: boolean | undefined;
  /** 站点名称（TOTP issuer） */
  appName?: string | undefined;
  /** 认证策略（2FA/HIBP 等运行时选项） */
  policy?: AuthPolicy | undefined;
}): NonNullable<BetterAuthOptions["plugins"]> {
  // 直接调用方（测试/旧装配）未传投递面时保持「有 outbox 即注册」的兼容语义；
  // 正式实例由 config.ts 显式传入真实投递就绪值，按投递门控。
  const emailReady = isEmailMessagingReady(input);
  const policy = resolvePluginPolicy(input.policy);
  const otpEnabled = isTwoFactorOtpEnabled(input, policy);
  return [
    ...buildCorePlugins(
      input.emailOutbox,
      input.url,
      otpEnabled,
      input.appName ?? "Open Template Base",
      policy,
    ),
    ...buildPasswordBreachPlugins(policy),
    ...buildOAuthPlugins(input.oauthProviders),
    // OAuth 2.1 / OIDC Provider：jwt() + oauthProvider()（对外签发令牌）
    ...buildOAuthProviderPlugins(),
    ...(emailReady ? buildMagicLinkPlugins(input.emailOutbox) : []),
    ...(emailReady && input.emailOutbox ? [emailOTP(buildEmailOtpOptions(input.emailOutbox))] : []),
    ...buildOrganizationPlugins(input.emailOutbox, input.url),
    // 用户自行退出（/organization/leave）不触发 organizationHooks → 独立 after 钩子
    buildOrganizationSessionPlugin(),
    // 组织级 SSO（provider 按 organizationId 隔离；DNS 域名验证 + 自动入组）
    ...buildSsoPlugins(),
    ...buildCaptchaPlugins(input.captcha),
    // RFC 8628：设备授权（verification_uri 指向站内审批页）
    deviceAuthorization(buildDeviceAuthorizationOptions(input.url)),
    // 手机号绑定/短信验证码（sendOTP 每次调用读启用中的短信通道）
    ...(input.phoneNumberOptions ? [phoneNumber(input.phoneNumberOptions)] : []),
    // nextCookies 必须最后：其 hooks.after 需要最后运行以确保 Set-Cookie 写入框架 cookie store
    nextCookies(),
  ];
}
