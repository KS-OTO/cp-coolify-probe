/**
 * auth UI 能力面（服务端 `AuthCapabilities` 的**镜像**，不是第二次判定）。
 *
 * 背景（00-summary §0.3 第 1 类根因 / A-01 / A-33 / A-41）：服务端能力与客户端
 * UI 此前各写各的——`cfg` 要求邮箱验证而 `prov` 未下发该标志，注册成功后客户端跳
 * `/dashboard` 被 302 弹回登录页；`delete-user-plugin` 又硬编码
 * `sendDeleteAccountVerification: true`，形成「UI 说已发信 / 服务端直接删号」的
 * 双向不一致。本模块把「服务端能力 → 客户端配置」收敛为唯一纯函数，
 * 客户端一律不读 `process.env`。
 *
 * 装配链路：
 * `getAuthCapabilities()`（server，`@/lib/auth/config`）
 *   → `[locale]/layout.tsx`（server）以 prop 注入 `AuthDataProvider`
 *   → `resolveUiAuthCapabilities()`（此处归一化 + 保守缺省）
 *   → 官方 `AuthProvider` 配置 / 插件工厂参数 / `useAuth().capabilities`。
 *
 * @remarks 缺省语义 = **未就绪**：能力缺失时宁可少给入口（安全方向），
 * 也绝不给出「点了必失败」的假能力（A-41）。
 */
import type { AuthCapabilities } from "@/lib/auth/config";
import { DEFAULT_LOGIN_METHODS, type LoginMethod } from "@/lib/auth/login-methods";

/** 服务端下发能力 + W1 尚未定稿的权威字段（缺失时保持现网等价行为） */
export type ServerAuthCapabilities = AuthCapabilities & {
  /**
   * 服务端 `emailAndPassword.requireEmailVerification` 的同一真值。
   *
   * @remarks 客户端注册落点必须镜像**服务端**该字段，不能由 `emailDeliveryReady`
   * 推导：`src/lib/auth/index.ts:57-68` 恒传 outbox 对象（F-2），导致
   * 「要求验证但邮件不可投递」的环境里两者不同——推导会让客户端误判
   * 「已有会话」而跳 `/dashboard`（A-01 原样复发）。缺失时回退
   * `emailDeliveryReady`（与 `cfg:220` 的 `Boolean(emailOutbox)` 现网语义等价）。
   */
  emailVerificationRequired?: boolean;
};

/** 归一化后的客户端能力面（全部为确定字面量，不含 undefined） */
export type UiAuthCapabilities = {
  /** 邮件是否真的可投递（密钥 + 启用中的 SMTP），驱动 verify-email 诚实文案 */
  emailDeliveryReady: boolean;
  /** 服务端是否要求邮箱验证（注册落点与 verify-email 的唯一依据） */
  emailVerificationRequired: boolean;
  /** 管理端启用的登录方式（服务端设置镜像） */
  loginMethods: LoginMethod[];
  /** 是否提供邮箱 + 密码登录（关时登录页不渲染密码表单） */
  passwordLoginEnabled: boolean;
  /** 服务端是否注册了 magic-link 端点且管理端启用该登录方式 */
  magicLinkEnabled: boolean;
  /** 服务端是否注册了 email-otp 端点（outbox 装配 + 可投递）且管理端启用 */
  emailOtpEnabled: boolean;
  /** 服务端删除账号是否走邮件确认 */
  deleteVerificationEnabled: boolean;
  /** 服务端是否开启改邮箱（双邮箱确认） */
  changeEmailEnabled: boolean;
  /** 服务端启用的第二因子（本轮恒为 `["totp"]`；备份码不受影响） */
  twoFactorMethods: Array<"totp" | "otp">;
  /** 2FA 可信设备保留天数（0 = 不提供信任选项） */
  twoFactorTrustDeviceDays: number;
  /** 密码最小/最大长度（服务端策略镜像） */
  passwordMinLength: number;
  passwordMaxLength: number;
  /** 服务端是否启用「记住我」差异化会话寿命（A-66：本轮未启用 → 不渲染勾选框） */
  rememberMe: boolean;
  /** 服务端是否启用 captcha（enabled + siteKey + 可解密 secret；与插件注册门同源） */
  captchaReady: boolean;
  /** Turnstile site key（公开；未启用为空串） */
  captchaSiteKey: string;
  /** 注册标识方式（服务端 system_settings 镜像） */
  registrationIdentifier: "email" | "username";
  /** 是否允许自助注册（关时登录页隐藏注册入口） */
  allowRegistration: boolean;
  /** 管理端是否要求所有用户绑定 2FA（服务端策略镜像） */
  twoFactorRequired: boolean;
};

/** 保守缺省：邮件相关能力全关，2FA 仅服务端事实声明的 totp */
const UNREADY_CAPABILITIES: UiAuthCapabilities = {
  emailDeliveryReady: false,
  emailVerificationRequired: false,
  // 登录方式缺失时回退默认（邮箱 + 密码）；服务端守卫仍是最终裁决
  loginMethods: [...DEFAULT_LOGIN_METHODS],
  passwordLoginEnabled: true,
  magicLinkEnabled: false,
  emailOtpEnabled: false,
  deleteVerificationEnabled: false,
  changeEmailEnabled: false,
  twoFactorMethods: ["totp"],
  twoFactorTrustDeviceDays: 30,
  passwordMinLength: 8,
  passwordMaxLength: 128,
  rememberMe: false,
  captchaReady: false,
  captchaSiteKey: "",
  registrationIdentifier: "email",
  // 能力未注入时不隐藏注册入口（注册页由服务端二次门禁判定）
  allowRegistration: true,
  twoFactorRequired: false,
};

/**
 * 把服务端能力标志归一化为客户端能力面。
 *
 * @param capabilities - `getAuthCapabilities()` 的结果；未注入（undefined）时按未就绪处理
 * @returns 不含 undefined 的客户端能力面（引用稳定性由调用方 `useMemo` 保证）
 */
export function resolveUiAuthCapabilities(
  capabilities?: ServerAuthCapabilities | undefined,
): UiAuthCapabilities {
  if (!capabilities) return UNREADY_CAPABILITIES;

  const emailDeliveryReady = capabilities.emailDeliveryReady === true;
  const loginMethods = (capabilities.loginMethods ?? []).filter(
    (method): method is LoginMethod =>
      method === "password" || method === "magic_link" || method === "email_otp",
  );

  return {
    emailDeliveryReady,
    // 权威真值优先；W1 未下发该字段时回退投递能力（与 cfg 现网语义一致）
    emailVerificationRequired: capabilities.emailVerificationRequired ?? emailDeliveryReady,
    loginMethods: loginMethods.length ? loginMethods : UNREADY_CAPABILITIES.loginMethods,
    passwordLoginEnabled: capabilities.passwordLoginEnabled !== false,
    magicLinkEnabled: capabilities.magicLinkEnabled === true,
    emailOtpEnabled: capabilities.emailOtpEnabled === true,
    deleteVerificationEnabled: capabilities.deleteVerificationEnabled === true,
    changeEmailEnabled: capabilities.changeEmailEnabled === true,
    // 挑战页需要服务端真实方法集；注册入口由 provider 另行收敛为 TOTP-only。
    twoFactorMethods: (() => {
      const methods = (capabilities.twoFactorMethods ?? []).filter(
        (method): method is "totp" | "otp" => method === "totp" || method === "otp",
      );
      return methods.length ? methods : UNREADY_CAPABILITIES.twoFactorMethods;
    })(),
    twoFactorTrustDeviceDays:
      typeof capabilities.twoFactorTrustDeviceDays === "number"
        ? capabilities.twoFactorTrustDeviceDays
        : 30,
    passwordMinLength:
      typeof capabilities.passwordMinLength === "number" ? capabilities.passwordMinLength : 8,
    passwordMaxLength:
      typeof capabilities.passwordMaxLength === "number" ? capabilities.passwordMaxLength : 128,
    rememberMe: capabilities.rememberMe === true,
    captchaReady: capabilities.captchaReady === true,
    captchaSiteKey: capabilities.captchaSiteKey ?? "",
    registrationIdentifier: capabilities.registrationIdentifier ?? "email",
    allowRegistration: capabilities.allowRegistration !== false,
    twoFactorRequired: capabilities.twoFactorRequired === true,
  };
}

/** 邮件确已投递时的注册结果落点段（业务页 `src/app/[locale]/auth/register-result`） */
export const REGISTER_RESULT_VIEW_SEGMENT = "register-result";

/**
 * 需要邮箱验证时，注册成功的落点段（A-01 跳转矩阵的唯一决策点）。
 *
 * 服务端要求邮箱验证时，sign-up 响应**没有会话**，客户端绝不能跳 `redirectTo`
 * （`/dashboard` → 302 回登录页 = 用户以为注册失败）。落点再按投递能力分流：
 * - 邮件**已**投递 → 业务 `register-result` 结果页（P11「注册成功 + 请查收邮件」，
 *   内嵌官方 `VerifyEmail` 卡片，因此同样可显示目标邮箱 / 60s 冷却重发 / 自助补录）；
 * - 邮件**未**投递（能力未就绪）或能力未注入 → 官方 `verify-email` 视图，
 *   由卡片显示诚实的「通道不可用」说明，避免结果页宣称「邮件已发送」。
 *
 * @param capabilities - 归一化后的客户端能力面；`undefined` = 未注入（走官方视图）
 * @param verifyEmailPath - 官方 `viewPaths.auth.verifyEmail` 段（尊重接入方自定义）
 * @returns 应导航到的视图段
 */
export function signUpVerificationSegment(
  capabilities: UiAuthCapabilities | undefined,
  verifyEmailPath: string,
): string {
  return capabilities?.emailDeliveryReady ? REGISTER_RESULT_VIEW_SEGMENT : verifyEmailPath;
}
