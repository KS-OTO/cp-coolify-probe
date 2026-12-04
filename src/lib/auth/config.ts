import type { BetterAuthOptions } from "better-auth";

/**
 * better-auth 配置工厂（纯函数，可测试）
 *
 * 将 better-auth 的 options 构建逻辑从模块副作用中分离，
 * 使配置测试不依赖模块加载时序。
 *
 * @remarks
 * - 本模块不 import "@/data/*"（避免与 DB 链耦合）
 * - OAuth 提供方由调用方（auth/index.ts）预先加载后传入
 */
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import type { PhoneNumberOptions } from "better-auth/plugins/phone-number";

import type { AuthEmailEventWriter } from "@/data/email";
import type { ActiveOAuthProviderDTO } from "@/data/oauth-providers";
import { db, withCurrentAuthTransaction } from "@/db";
import { authAdapterSchema } from "@/lib/auth/adapter-schema";
import { buildAdditionalFields } from "@/lib/auth/additional-fields";
import {
  buildLoginAuditHook,
  buildSignInFailureHandler,
  buildUserUpdateAuditHook,
} from "@/lib/auth/audit-hooks";
import type { CaptchaSettings } from "@/lib/auth/captcha-settings";
import { buildEnvAppleSocialProvider } from "@/lib/auth/env-social-providers";
import { oauthSessionCreateBefore, oauthUserCreateBefore } from "@/lib/auth/oauth-hooks";
import { oauthUserUpdateBefore } from "@/lib/auth/oauth-user-fields";
import { buildAuthPlugins } from "@/lib/auth/plugins";
import { DEFAULT_AUTH_POLICY, type AuthPolicy } from "@/lib/auth/policy";
import { buildRateLimit } from "@/lib/auth/rate-limit";
import {
  buildDeleteUserGuard,
  buildSignInRoleGuard,
  buildTwoFactorChannelGuardBefore,
  signUpGuardUserCreateBefore,
} from "@/lib/auth/role-login-guard";
import { buildSessionConfig } from "@/lib/auth/session-options";
import { AUTH_TOKEN_TTL_MINUTES } from "@/lib/auth/token-ttl";
import { contractInput } from "@/lib/contract/input";

export { toGenericOAuthConfig } from "@/lib/auth/plugins";
// 契约 3 消费路径锁定在本模块（实现拆至 capabilities.ts，≤500 行门）
export { getAuthCapabilities, type AuthCapabilities } from "@/lib/auth/capabilities";

/** 认证邮件事件写入器；由 Better Auth adapter 事务注入。 */
export type AuthEmailOutbox = AuthEmailEventWriter;

function createDrizzleAuthAdapter(client: typeof db) {
  return drizzleAdapter(client, {
    provider: "pg",
    schema: authAdapterSchema,
    transaction: false,
  });
}

export function createTransactionalAuthAdapter() {
  const createAdapter = createDrizzleAuthAdapter(db);
  return (options: BetterAuthOptions) => {
    const adapter = createAdapter(options);
    adapter.transaction = <T>(operation: Parameters<typeof adapter.transaction<T>>[0]) =>
      db.transaction((tx) =>
        withCurrentAuthTransaction(tx, () =>
          operation(createDrizzleAuthAdapter(contractInput<typeof db>(tx))(options)),
        ),
      );
    return adapter;
  };
}
/** 从用户对象读取 locale（缺失/非法返回 undefined，由邮件模板回落默认语言） */
function getUserLocale(user: unknown): string | undefined {
  if (!user || typeof user !== "object" || !("locale" in user)) return undefined;
  const locale = user.locale;
  return typeof locale === "string" && locale.length > 0 ? locale : undefined;
}

/** 构建 better-auth options 的入参 */
export interface BuildAuthOptionsInput {
  secret: string;
  url: string;
  oauthProviders: ActiveOAuthProviderDTO[];
  emailOutbox?: AuthEmailOutbox;
  /** 人机验证配置（管理端可配；undefined = 未启用） */
  captcha?: CaptchaSettings | undefined;
  /** 官方 phoneNumber 选项（index.ts 异步装配） */
  phoneNumberOptions?: PhoneNumberOptions | undefined;
  /** 邮件可投递（2FA email OTP 注册门；与 capabilities 同源） */
  twoFactorOtpEnabled?: boolean | undefined;
  /** 认证策略（系统设置；未传时用默认值，保持既有测试/调用方行为） */
  policy?: AuthPolicy | undefined;
  /** 邮件是否真实可投递（驱动验证/改邮箱/注销/OTP 能力门） */
  emailDeliveryReady?: boolean | undefined;
  /** 站点名称（better-auth appName + TOTP issuer） */
  appName?: string | undefined;
}

/** 默认的提供方获取函数（动态 import，避免模块加载时序副作用） */
async function defaultFetchProviders(): Promise<ActiveOAuthProviderDTO[]> {
  const { getActiveOAuthProviders } = await import("@/data/oauth-providers");
  return getActiveOAuthProviders();
}

/**
 * 加载 OAuth 提供方（唯一来源：`oauth_providers` 表）。
 *
 * @remarks
 * fetchProviders 参数为依赖注入点（测试可注入 stub），默认走 DB DAL。
 *
 * @param fetchProviders - 获取 DB 提供方的函数（默认从 oauth_providers 表读取）
 * @returns 提供方 DTO 数组（空数组表示未配置任何 OAuth 提供方）
 */
export async function loadOAuthProviders(
  fetchProviders: () => Promise<ActiveOAuthProviderDTO[]> = defaultFetchProviders,
): Promise<ActiveOAuthProviderDTO[]> {
  return fetchProviders();
}

/**
 * 解析受信反向代理网段（`TRUSTED_PROXIES` 环境变量，逗号分隔 CIDR）。
 *
 * 生产部署示例：`TRUSTED_PROXIES=100.64.0.0/10,10.0.0.0/8`（云负载均衡回源网段）。
 * 未配置时返回空数组（better-auth 默认行为：x-forwarded-for 仅接受单段，
 * 本地/直连部署不受影响）。**生产为空 = 启动 fail-fast**（A-04，见 index.ts，
 * 本函数同口径导出供其消费）。
 */
export function parseTrustedProxies(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((cidr) => cidr.trim())
    .filter(Boolean);
}

/**
 * 客户端 IP 采集配置（A-04/P0）：多代理部署（CDN + 反向代理）时
 * x-forwarded-for 为多段链。1.7.14 core `getIP`（@better-auth/core/utils/ip.mjs
 * FACTS）在配置 trustedProxies 后**从右向左剥离受信网段取首个不可信跳**——
 * 与 W3 `resolveClientIp`（src/lib/net/client-ip.ts，契约 1）同一算法口径；
 * 应用侧审计/限流兜底一律消费契约 1，本处只配置官方解析参数。
 * 生产 `TRUSTED_PROXIES` 为空 = 启动 fail-fast（index.ts；杜绝
 * `no-trusted-ip` 全站共享桶，05-security §8.1 P0-1）。
 */
function buildIpAddressAdvanced(): BetterAuthOptions["advanced"] {
  return {
    ipAddress: {
      ipAddressHeaders: ["x-forwarded-for", "x-real-ip"],
      trustedProxies: parseTrustedProxies(process.env.TRUSTED_PROXIES),
    },
    // W6/原则六：显式安全标志（defaultCookieAttributes 作用于全部 better-auth cookie）。
    // - sameSite 显式 "lax"：跨站 POST 不携带会话 cookie（写通道 CSRF 防线），
    //   GET 顶层导航残余风险由 GetMethodCsrfProtectionHandlerPlugin 纵深（route.ts）
    // - secure 仅在 HTTPS 部署启用（本地 http dev 强制 secure 会致浏览器拒收 cookie）
    // - httpOnly 显式 true：会话 cookie 不可被 JS 读取
    // 官方开关决定 cookie 名（https → __Secure- 前缀）与 Secure 属性；
    // 不在此重复 sameSite/httpOnly（官方默认即 lax/true），避免两处漂移。
    // useSecureCookies 在 buildAuthOptions 内由入参 url（= better-auth baseURL）
    // 推导——不读 process.env，避免测试/CLI 注入不同 URL 时二者漂移。
    defaultCookieAttributes: { sameSite: "lax", httpOnly: true },
  };
}

/** 生产运行时判定（构建/启动期常量；测试可覆写 NODE_ENV） */
function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === "production";
}

function buildEmailVerification(
  emailOutbox: AuthEmailOutbox | undefined,
  policy: AuthPolicy,
  emailDeliveryReady: boolean,
): BetterAuthOptions["emailVerification"] {
  if (!emailOutbox) return undefined;
  return {
    sendVerificationEmail: async ({ user, url: verificationUrl }) => {
      const locale = getUserLocale(user);
      await emailOutbox.insert({
        source: "better_auth",
        scenario: "email_verification",
        recipient: user.email,
        ...(locale ? { locale } : {}),
        variables: { url: verificationUrl },
      });
    },
    sendOnSignUp: policy.requireEmailVerification && emailDeliveryReady,
    // A-86（邮件滥用面）：登录不再自动重发验证邮件——未验证账号可被反复
    // 触发发信（炸弹/配额成本）；重发入口收敛到 verify-email 页（W2/A-38，
    // 60s 冷却 + 补录邮箱），能力位 sendVerificationEmail 端点仍可用。
    sendOnSignIn: false,
    autoSignInAfterVerification: true,
    // A-27/P1-9：验证令牌进 URL（边缘/反代 access log、浏览器历史）——有效期
    // 1h → **30min** 压缩重放窗口（重置 15min、magic-link 5min 已达标）；
    // 边缘 `token=` 脱敏归 W3、前端换取后清 query 归 W2。
    expiresIn: AUTH_TOKEN_TTL_MINUTES.emailVerification * 60,
  };
}

function buildEmailAndPassword(
  emailOutbox: AuthEmailOutbox | undefined,
  policy: AuthPolicy,
  emailDeliveryReady: boolean,
): NonNullable<BetterAuthOptions["emailAndPassword"]> {
  const requireEmailVerification =
    Boolean(emailOutbox) && emailDeliveryReady && policy.requireEmailVerification;
  return {
    enabled: true,
    autoSignIn: !requireEmailVerification,
    requireEmailVerification,
    // 要求验证但邮件投递不可用：阻断密码注册，避免用户建号后收不到验证信而无法登录
    disableSignUp: Boolean(emailOutbox) && !emailDeliveryReady && policy.requireEmailVerification,
    minPasswordLength: policy.passwordMinLength,
    maxPasswordLength: policy.passwordMaxLength,
    resetPasswordTokenExpiresIn: AUTH_TOKEN_TTL_MINUTES.passwordReset * 60,
    // OWASP ASVS / 官方 1.6+：邮件重置成功后吊销全部既有会话（防已窃取会话续用）
    revokeSessionsOnPasswordReset: true,
    ...(emailOutbox
      ? {
          sendResetPassword: async ({ user, url: resetUrl }) => {
            const locale = getUserLocale(user);
            await emailOutbox.insert({
              source: "better_auth",
              scenario: "password_reset",
              recipient: user.email,
              ...(locale ? { locale } : {}),
              variables: { url: resetUrl },
            });
          },
          onPasswordReset: async ({ user }) => {
            const locale = getUserLocale(user);
            await emailOutbox.insert({
              source: "better_auth",
              scenario: "password_changed",
              recipient: user.email,
              ...(locale ? { locale } : {}),
              variables: { timestamp: new Date().toISOString() },
            });
          },
        }
      : {}),
  };
}

function buildEmailUserOptions(
  emailOutbox: AuthEmailOutbox | undefined,
  policy: AuthPolicy,
  emailDeliveryReady: boolean,
): NonNullable<BetterAuthOptions["user"]> {
  const emailConfirmationEnabled = Boolean(emailOutbox) && emailDeliveryReady;
  const send = async (
    scenario: "change_email_confirmation" | "delete_account_verification",
    user: { email: string },
    url: string,
    newEmail?: string,
  ) => {
    if (!emailOutbox) return;
    const locale = getUserLocale(user);
    await emailOutbox.insert({
      source: "better_auth",
      scenario,
      recipient: user.email,
      ...(locale ? { locale } : {}),
      variables: { url, ...(newEmail ? { newEmail } : {}) },
    });
  };
  return {
    changeEmail: {
      enabled: emailConfirmationEnabled && policy.allowChangeEmail,
      ...(emailConfirmationEnabled && policy.allowChangeEmail
        ? {
            sendChangeEmailConfirmation: ({ user, newEmail, url }) =>
              send("change_email_confirmation", user, url, newEmail),
          }
        : {}),
    },
    deleteUser: {
      // 有 outbox 但投递不可用时仍开放端点：beforeDelete 对 OAuth-only 用户
      // 拒绝（DELETION_NOT_AVAILABLE），凭据用户保留密码二次确认删除能力。
      enabled: policy.allowDeleteAccount,
      // A-27 同口径：删号是不可逆高危动作，令牌窗口从默认 24h 收紧到 1h
      deleteTokenExpiresIn: AUTH_TOKEN_TTL_MINUTES.deleteAccount * 60,
      beforeDelete: buildDeleteUserGuard({ emailConfirmationEnabled }),
      ...(emailConfirmationEnabled
        ? {
            sendDeleteAccountVerification: ({ user, url }) =>
              send("delete_account_verification", user, url),
          }
        : {}),
      // A-48：删号后清空 API Key 行（插件表不级联；失败仅观测，不改删除终态）
      afterDelete: async (user: { id: string }) => {
        try {
          const { deleteApiKeysByUser } = await import("@/data/api-keys");
          await deleteApiKeysByUser(user.id);
        } catch (error) {
          const { observeAuditWriteFailure } = await import("@/data/audit-logs");
          observeAuditWriteFailure("apikey:user-deleted-cascade", error);
        }
        // 账号删除必须清空对象存储（avatars/orgs/docs 目录）；失败仅观测。
        try {
          const { purgeUserStorageObjects } = await import("@/lib/storage/purge");
          await purgeUserStorageObjects(user.id);
        } catch (error) {
          const { observeAuditWriteFailure } = await import("@/data/audit-logs");
          observeAuditWriteFailure("storage:user-deleted-cascade", error);
        }
      },
    },
    additionalFields: buildAdditionalFields(),
  };
}

/** v2.2 C5/P0-3：关闭隐式账号关联（reject 策略唯一防线闭环） */
function buildAccountOptions(): BetterAuthOptions["account"] {
  return {
    accountLinking: {
      disableImplicitLinking: true,
    },
  };
}

/** v2.2 C9：OAuth 拒绝 302 登录页（模糊呈现） */
function buildOnAPIError(): NonNullable<BetterAuthOptions["onAPIError"]> {
  return { errorURL: "/auth/sign-in" };
}

// ─── 服务端能力单一事实源见 ./capabilities.ts（契约 3；经本模块 re-export） ───

/**
 * databaseHooks 链式装配（A-03/A-05/A-20/A-21，与审计钩子合并）：
 * - user.create.before：注册熔断动态判定（disableSignUp 构造期常量兜不了
 *   「先开后关」翻转窗口与 OAuth/magic-link 通道；system/无端点上下文不受限）
 *   → OAuth 判定注入角色（A-21 策略感知；钩子原地变异 data，`as never` 桥接）。
 * - session.create.before：2FA 通道阻断（A-05，裁决 §9.1-1 方案 A——
 *   magic-link/OAuth 对 twoFactorEnabled=true 拒绝 TWO_FACTOR_REQUIRED + 审计，
 *   密码+2FA 通道不受影响）→ OAuth attempts 判定/消费/写回。
 * - 插件模型审计改由官方 `organizationHooks` 承担（见 plugins.ts）——插件写库
 *   不经过 `internalAdapter`，`databaseHooks` 对 organization/member/invitation
 *   永不触发（1.7.14 实证），故此处不再挂载模型级 after 钩子。
 */
function buildChainedDatabaseHooks(
  loginHooks: NonNullable<BetterAuthOptions["databaseHooks"]>,
  updateHooks: NonNullable<BetterAuthOptions["databaseHooks"]>,
): NonNullable<BetterAuthOptions["databaseHooks"]> {
  return {
    ...loginHooks,
    ...updateHooks,
    user: {
      ...updateHooks.user,
      create: {
        before: async (data, context) => {
          await signUpGuardUserCreateBefore(data, context);
          await oauthUserCreateBefore(data, context);
        },
      },
      update: {
        ...updateHooks.user?.update,
        before: async (data, context) => {
          // 签名载荷防伪：仅可验证值允许写入（字段 input:true 的必要代价）
          await oauthUserUpdateBefore(data, context);
          return updateHooks.user?.update?.before
            ? updateHooks.user.update.before(data, context)
            : true;
        },
      },
    },
    session: {
      create: {
        ...loginHooks.session?.create,
        before: async (session: { userId: string }, context: unknown): Promise<void> => {
          await buildTwoFactorChannelGuardBefore()(session, context);
          await oauthSessionCreateBefore(session, context);
        },
      },
    },
  };
}

// oxlint-disable-next-line max-lines-per-function -- 声明式 options 平铺；拆分反而遮蔽字段归属
export function buildAuthOptions(input: BuildAuthOptionsInput): BetterAuthOptions {
  const {
    secret,
    url,
    oauthProviders,
    emailOutbox,
    captcha,
    phoneNumberOptions,
    twoFactorOtpEnabled,
    policy = DEFAULT_AUTH_POLICY,
    emailDeliveryReady = Boolean(emailOutbox),
    appName = "Open Template Base",
  } = input;
  const production = isProductionRuntime();
  const loginHooks = buildLoginAuditHook();
  const updateHooks = buildUserUpdateAuditHook(emailOutbox);

  return {
    secret,
    baseURL: url,
    // TOTP 发行方（Google Authenticator 显示名）；默认值 "Better Auth" 无法归属站点
    appName,
    // A-85（P2 纵深，05-security §5#1）：生产 Origin 白名单**剔除明文 localhost**。
    // 例外自洽：baseURL 本身即 loopback（本地 production 构建/E2E webServer :3100）
    // 时保留放行——Origin 与部署同源，无跨源 CSRF 面；真实域名部署下
    // http://localhost:3100 不再出现于白名单。
    trustedOrigins:
      production && !/^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(url)
        ? [url]
        : [url, "http://localhost:3100"],

    advanced: {
      ...buildIpAddressAdvanced(),
      // 与 baseURL 同源（官方据此签发 __Secure- 前缀并置 Secure）
      useSecureCookies: url.startsWith("https://"),
      database: {
        // A-16/B 方案（W0 裁决 2026-10-30）：恢复启动 schema 校验。旧关闭理由
        // （parent_id introspection「误报」）实为真实映射缺陷，已随删除
        // additionalFields.parentId.fieldName 消亡（C-03 裁决，W6 契约测试转绿）。
        // CI 权威门禁=W6 `scripts/auth-schema-check.ts`（KNOWN_DEVIATIONS 为唯一
        // waiver 源，本模块不维护第二份白名单）；如出现 email 相关运行时
        // finding，原文登记转 W6 扩 waiver。
        validateSchema: true,
      },
    },

    onAPIError: buildOnAPIError(), // v2.2 C9：OAuth 拒绝统一 302 登录页（模糊呈现）

    // OAuth Provider：JWT 插件的 /token 与 oauth-provider 的 /oauth2/token 冲突，
    // 官方要求禁用 JWT 插件的令牌端点（客户端走 /api/auth/oauth2/token）。
    disabledPaths: ["/token"],

    // 上游社交登录（RP 侧）：仅注册已配置环境变量的提供方（QQ 走 genericOAuth，
    // Apple 走内建 socialProviders；未配置时零注册，不暴露半可用按钮）。
    socialProviders: buildEnvAppleSocialProvider(),

    account: buildAccountOptions(),

    database: createTransactionalAuthAdapter(),

    emailVerification: buildEmailVerification(emailOutbox, policy, emailDeliveryReady),
    emailAndPassword: buildEmailAndPassword(emailOutbox, policy, emailDeliveryReady),
    user: buildEmailUserOptions(emailOutbox, policy, emailDeliveryReady),

    session: buildSessionConfig(policy),

    rateLimit: buildRateLimit(policy),

    databaseHooks: buildChainedDatabaseHooks(loginHooks, updateHooks),

    hooks: {
      before: buildSignInRoleGuard({
        emailConfirmationEnabled: Boolean(emailOutbox) && emailDeliveryReady,
      }),
      after: buildSignInFailureHandler(),
    },

    plugins: buildAuthPlugins({
      oauthProviders,
      emailOutbox,
      url,
      captcha,
      phoneNumberOptions,
      twoFactorOtpEnabled,
      emailDeliveryReady,
      appName,
      policy,
    }),
  };
}
