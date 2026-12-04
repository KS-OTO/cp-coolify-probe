"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import type { ReactNode } from "react";

/**
 * Auth 数据层装配 Provider（@better-auth-ui/react）。
 *
 * - QueryClientProvider（SSR：server 每请求新建 / browser 单例）
 * - AuthProvider（注入 authClient；navigate 走 Next.js router，
 *   目标路径沿用未加前缀约定，由 intlayerProxy 兜底 locale 重定向）
 * - ErrorToaster：auth 查询/变更错误全局监听 → sonner toast（挂在官方
 *   AuthProvider 旁即可，不依赖其上下文——避免为单个组件引入包装层）
 *
 * 挂载于 `[locale]` 根布局（IntlayerClientProvider 内）。
 * 消费规则：业务组件一律经 @better-auth-ui/react hooks 取数，
 * 禁止直调 authClient 端点（见项目规则「auth 数据层」条款）。
 *
 * v2.2 全量接入（docs/requirements/better-auth-ui-full-migration.md）：
 * - socialProviders：由根布局（server）从 DB oauth_providers 读取后注入，
 *   社交登录按钮（ProviderButtons）据此渲染
 * - redirectTo：登录成功默认跳转 /dashboard
 * - basePaths.settings：指向 /dashboard/settings（UserButton/Settings 内部链接）
 * - plugins：twoFactorPlugin（2FA 挑战页 + 安全设置卡片）
 * - additionalFields：bio 在 UserProfile 中渲染（timezone/locale 由偏好页管理）
 * - localization：按当前 locale 注入三语文案（en 回退官方默认）
 */
import { QueryClientProvider } from "@tanstack/react-query";

import { type AuthSocialProvider } from "@better-auth-ui/core";
import { useIntlayer, useLocale } from "next-intlayer";

import {
  type ServerAuthCapabilities,
  resolveUiAuthCapabilities,
} from "@/components/auth/auth-capabilities";
import {
  LocaleLink,
  ORGANIZATION_BASE_PATH,
  buildCaptchaPlugins,
  buildProfileAdditionalFields,
  buildTwoFactorLocalization,
  useOrganizationSlug,
  type ProfileCopy,
} from "@/components/auth/auth-data-provider-parts";
import { AuthProvider } from "@/components/auth/auth-provider";
import { buildAvatarHandlers } from "@/components/auth/avatar-actions";
import { RumSessionBinding } from "@/components/auth/rum-session-binding";
import { useTheme } from "@/components/theme-provider";
import { adminUiPlugin } from "@/lib/auth/admin-plugin";
import { apiKeyPlugin } from "@/lib/auth/api-key-plugin";
import { authClient } from "@/lib/auth/client";
import { deleteUserPlugin } from "@/lib/auth/delete-user-plugin";
import {
  deviceAuthorizationPlugin,
  getDeviceAuthorizationLocalization,
} from "@/lib/auth/device-authorization-plugin";
import { emailOtpPlugin } from "@/lib/auth/email-otp-plugin";
import { lastLoginMethodPlugin } from "@/lib/auth/last-login-method-plugin";
import { getAuthLocalization } from "@/lib/auth/localization";
import { magicLinkPlugin } from "@/lib/auth/magic-link-plugin";
import { multiSessionPlugin } from "@/lib/auth/multi-session-plugin";
import { getOAuthProviderLocalization } from "@/lib/auth/oauth-provider-localization";
import { oauthProviderPlugin } from "@/lib/auth/oauth-provider-plugin";
import { organizationPlugin } from "@/lib/auth/organization-plugin";
import { passkeyPlugin } from "@/lib/auth/passkey-plugin";
import { phoneNumberPlugin } from "@/lib/auth/phone-number-plugin";
import { getPluginLocalization } from "@/lib/auth/plugin-localization";
import { getQueryClient } from "@/lib/auth/query-client";
import { ssoPlugin } from "@/lib/auth/sso-plugin";
import { themePlugin } from "@/lib/auth/theme-plugin";
import { twoFactorPlugin } from "@/lib/auth/two-factor-plugin";
import { usernamePlugin } from "@/lib/auth/username-plugin";

/** 未配置社交提供方时的稳定默认值（避免每次渲染新建数组破坏引用相等性） */
const NO_SOCIAL_PROVIDERS: string[] = [];

/**
 * Auth 数据层装配组件。
 *
 * @param props - 组件属性
 * @param props.children - 子组件树
 * @param props.socialProviders - 已启用的 OAuth 提供方 id 列表（server 注入）
 * @param props.capabilities - 服务端能力面（`getAuthCapabilities()` 结果，server 注入；
 *   **唯一**能力来源，客户端不得读 env——A-01/A-33/A-41）
 * @returns Provider 链包裹的子树
 */
export function AuthDataProvider({
  children,
  socialProviders = NO_SOCIAL_PROVIDERS,
  capabilities,
}: {
  children: ReactNode;
  socialProviders?: AuthSocialProvider[];
  capabilities?: ServerAuthCapabilities | undefined;
}) {
  const router = useRouter();
  const { locale } = useLocale();
  const { preference, setPreference } = useTheme();
  const queryClient = getQueryClient();
  const localization = getAuthLocalization(locale);
  const pluginLocalization = getPluginLocalization(locale);
  const organizationSlug = useOrganizationSlug();
  // intlayer 返回的字典对象带字面 key（"profile.bioLabel"），窄化到 ProfileCopy
  // 以满足 buildProfileAdditionalFields 的输入类型；缺失键会在运行时为 undefined，
  // 由 content 注册表测试（auth-flows.content.test.ts）锁死。
  const authFlowsCopy = useIntlayer("auth-flows") as unknown as ProfileCopy &
    Record<string, string>;
  // 引用稳定：AuthProvider 内部按 Object.is 逐项比较配置，新对象会导致全树重渲染
  const uiCapabilities = useMemo(() => resolveUiAuthCapabilities(capabilities), [capabilities]);
  const deviceLocalization = useMemo(() => getDeviceAuthorizationLocalization(locale), [locale]);
  const oauthProviderLocalization = useMemo(() => getOAuthProviderLocalization(locale), [locale]);
  // 可信设备文案随策略天数变化；0 天时挑战页不渲染信任勾选框
  const twoFactorLocalization = useMemo(
    () =>
      buildTwoFactorLocalization(
        pluginLocalization?.twoFactor,
        locale,
        uiCapabilities.twoFactorTrustDeviceDays,
      ),
    [locale, pluginLocalization?.twoFactor, uiCapabilities.twoFactorTrustDeviceDays],
  );
  const avatarHandlers = useMemo(() => buildAvatarHandlers(), []);

  const additionalFields = useMemo(
    () => buildProfileAdditionalFields(authFlowsCopy),
    [authFlowsCopy],
  );

  // 审计 F2：render 引用必须稳定（否则 Turnstile 被重建、token 丢失）；插件对象只在能力面变化时重建
  const captchaPlugins = useMemo(
    () => buildCaptchaPlugins(uiCapabilities.captchaReady, uiCapabilities.captchaSiteKey),
    [uiCapabilities.captchaReady, uiCapabilities.captchaSiteKey],
  );
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider
        authClient={authClient}
        additionalFields={additionalFields}
        basePaths={{
          settings: "/dashboard/settings",
          organization: ORGANIZATION_BASE_PATH,
        }}
        capabilities={uiCapabilities}
        emailAndPassword={{
          // 管理端未启用邮箱 + 密码登录时，绝不渲染密码表单（服务端 hooks.before 同步拒绝）
          enabled: uiCapabilities.passwordLoginEnabled,
          minPasswordLength: uiCapabilities.passwordMinLength,
          maxPasswordLength: uiCapabilities.passwordMaxLength,
          // A-01：注册闭环的**唯一**决策位。必须镜像服务端
          // `emailAndPassword.requireEmailVerification`，不能由 emailDeliveryReady 推导
          // （`src/lib/auth/index.ts:57-68` 恒传 outbox ⇒ 服务端恒要求验证，
          //  客户端若判 false 就会跳 `/dashboard` 被 302 弹回登录页）。
          requireEmailVerification: uiCapabilities.emailVerificationRequired,
          // A-66：会话固定 7 天（服务端未启用 remember-me 差异化寿命），
          // 故能力位为 false 时不渲染「记住我」勾选框——行为与文案一致，不留假承诺
          rememberMe: uiCapabilities.rememberMe,
        }}
        avatar={{
          enabled: true,
          size: 256,
          extension: "webp",
          // #90：上传/删除走 Server Actions（存储抽象 + SEC-9 + 审计全链生效），
          // dataURL 兜底通道随 #89 移除
          upload: avatarHandlers.upload,
          delete: avatarHandlers.delete,
        }}
        {...(localization ? { localization } : {})}
        plugins={[
          // Phase 3：官方 admin UI 插件（代登录跳转/角色/会话 IP 展示）
          adminUiPlugin({ locale }),
          // 组织级 SSO（邮箱优先登录；兼容用户名单输入）
          ssoPlugin({
            organization: true,
            ...(pluginLocalization?.sso ? { localization: pluginLocalization.sso } : {}),
          }),
          // 用户名登录/资料字段（视图由 SSO 邮箱优先登录承载用户名分支）
          usernamePlugin({
            locale,
            requireUsername: uiCapabilities.registrationIdentifier === "username",
          }),
          deviceAuthorizationPlugin(
            deviceLocalization ? { localization: deviceLocalization } : undefined,
          ),
          // 手机号绑定/换绑（官方 phoneNumber 数据层）
          passkeyPlugin(
            pluginLocalization?.passkey ? { localization: pluginLocalization.passkey } : {},
          ),
          phoneNumberPlugin({
            defaultCountry: "CN",
            signIn: true,
            passwordSignIn: true,
            passwordReset: true,
            changePhoneNumber: false,
            ...(pluginLocalization?.phoneNumber
              ? { localization: pluginLocalization.phoneNumber }
              : {}),
          }),
          // Q9：Cloudflare Turnstile（官方 captchaPlugin；token 由 fetchOptions 注入
          // x-captcha-response）。能力门与服务端插件注册门同源——未配置时零渲染。
          ...(uiCapabilities.emailOtpEnabled
            ? [
                emailOtpPlugin(
                  pluginLocalization?.emailOtp ? { localization: pluginLocalization.emailOtp } : {},
                ),
              ]
            : []),
          ...captchaPlugins,
          // 官方视图插件（与服务端插件一一对应；未注册的插件不渲染 UI）
          // A-60：lastLoginMethod 未注入 localization 时，中文界面会显示英文徽标
          lastLoginMethodPlugin(
            pluginLocalization?.lastLoginMethod
              ? { localization: pluginLocalization.lastLoginMethod }
              : undefined,
          ),
          // A-41：magic-link 端点在服务端仅于邮件可投递时注册（`plg:110-115`），
          // UI 必须同口径——否则无邮件环境下按钮可见、点击后端点 404（假能力）
          ...(uiCapabilities.magicLinkEnabled
            ? [
                magicLinkPlugin(
                  pluginLocalization?.magicLink
                    ? { localization: pluginLocalization.magicLink }
                    : undefined,
                ),
              ]
            : []),
          multiSessionPlugin(
            pluginLocalization?.multiSession
              ? { localization: pluginLocalization.multiSession }
              : undefined,
          ),
          twoFactorPlugin({
            // A-33：注册/启用与挑战页可选的第二因子一律取自服务端事实
            // （emailOTP 可用时为 totp + otp，否则仅 totp）
            // 注册入口只提供 TOTP；邮件 OTP 仅作为已注册用户的服务端挑战通道。
            enrollmentMethods: uiCapabilities.twoFactorMethods.filter(
              (method) => method === "totp",
            ),
            trustDevice: uiCapabilities.twoFactorTrustDeviceDays > 0,
            localization: twoFactorLocalization,
          }),
          deleteUserPlugin({
            // A-34/F-03：不再硬编码 true——UI 必须镜像服务端
            // `user.deleteUser.sendDeleteAccountVerification`，否则无邮件确认能力时
            // UI 声称「已发验证邮件」而服务端可能直接不可逆删除
            sendDeleteAccountVerification: uiCapabilities.deleteVerificationEnabled,
            ...(pluginLocalization?.deleteUser
              ? { localization: pluginLocalization.deleteUser }
              : {}),
          }),
          // #135/#136：API Key 安全卡片 + 组织维度卡片
          // 档位（owner 裁定）：90/180/365 天 + 可永不过期；默认 90 天
          apiKeyPlugin({
            // 组织维度 Key：管理面由官方 OrganizationApiKeys 卡片承载，
            // 消费面仅 organization-api（租户只读）接受，个人/管理契约拒绝。
            organization: true,
            ...(pluginLocalization?.apiKey ? { localization: pluginLocalization.apiKey } : {}),
            keyExpiration: {
              intervals: [90, 180, 365],
              defaultInterval: 90,
              // Phase 7：服务端默认 90 天；UI 不再提供「永不过期」假选项
              // （需要永久 Key 的 M2M 场景走 DAL 显式 expiresAt:null 入口）
              allowNever: false,
            },
            configurations: [
              { id: "default", label: "Default", organization: false },
              { id: "organization", label: "Organization", organization: true },
            ],
          }),
          // 多租户组织：session 不作为权限来源，slug 由路由显式提供
          // （三态：`@slug` → string；无 slug 的组织视图 → undefined（active org）；
          //  个人空间 → null，避免 session active organization 泄漏到个人页）
          organizationPlugin({
            // `exactOptionalPropertyTypes`：`undefined`（active-org 形态）必须以
            // 「不传该 key」表达，显式 `slug: undefined` 不满足官方 `string | null`
            ...(organizationSlug === undefined ? {} : { slug: organizationSlug }),
            slugPrefix: "@",
            allowOrganizationCreation: false,
            hideSlug: false,
            ...(pluginLocalization?.organization
              ? { localization: pluginLocalization.organization }
              : {}),
          }),
          // 官方主题插件（theme-library agnostic）：静态对传入项目自研 ThemeProvider
          // 状态——UserButton 下拉与 AccountSettings 自动出现主题选择（System/Light/Dark）
          themePlugin({
            theme: preference,
            setTheme: (theme) => setPreference(theme as Parameters<typeof setPreference>[0]),
            themes: ["system", "light", "dark"],
            ...(pluginLocalization?.theme ? { localization: pluginLocalization.theme } : {}),
          }),
          // OAuth 2.1 / OIDC Provider：同意页 + 账号选择 + OAuth 注册页 +
          // 安全设置「已授权应用」卡片 + admin OAuth 客户端管理页签
          oauthProviderPlugin({
            showConnectedApplications: true,
            clientManagement: true,
            ...(oauthProviderLocalization ? { localization: oauthProviderLocalization } : {}),
          }),
        ]}
        // A-74：登录/注册/OAuth 回跳默认落带 locale 前缀的控制台路径
        // （`navigate` 已具备「已前缀则不重复补」的幂等判断）；官方
        // `getAuthCallbackURL(baseURL, redirectTo)` 由此直接生成 `/{locale}/dashboard`，
        // 少一次 intlayerProxy 的语言重定向与按浏览器语言串味
        redirectTo={`/${locale}/dashboard`}
        socialProviders={socialProviders}
        Link={LocaleLink}
        navigate={({ to, replace }) => {
          // 防御纵深：仅允许站内相对路径（防上游 redirectTo 参数拼入外域 URL）
          if (!to.startsWith("/") || to.startsWith("//")) return;
          // intlayer prefix-all：补当前 locale 前缀，避免官方组件无前缀导航
          // 被 intlayerProxy 按 cookie/浏览器语言重定向导致语言跳变
          const localizedTo = to.startsWith(`/${locale}`) ? to : `/${locale}${to}`;
          if (replace) router.replace(localizedTo);
          else router.push(localizedTo);
        }}
      >
        {/* #91：RUM uid 跟随会话（登录绑定用户 ID / 登出解绑），置于 AuthProvider
            内部以消费 useAuth/useSession 上下文 */}
        <RumSessionBinding />
        {children}
      </AuthProvider>
    </QueryClientProvider>
  );
}
