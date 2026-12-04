import { asRecord } from "@/lib/json";

/**
 * 服务端能力单一事实源（契约 3：W2/W7 消费；A-41 同源性修复）。
 *
 * 由 config.ts 拆出（单文件 ≤500 行门），经 config.ts re-export——消费路径
 * 保持 `@/lib/auth/config`。纯探测逻辑：至多一次 DB 查询 + 60s TTL 缓存，
 * **永不抛错**（探测失败保守=未就绪）。
 */
import { loadCaptchaSettings } from "./captcha-settings";
import {
  DEFAULT_LOGIN_METHODS,
  LOGIN_METHODS_SETTING_KEY,
  parseLoginMethods,
  type LoginMethod,
} from "./login-methods";
import { loadAuthPolicy, type AuthPolicy } from "./policy";
import { isTwoFactorRequired } from "./two-factor-policy";

/**
 * 认证能力标志——**服务端**装配/投递面的唯一事实源（契约 3 扩展版，
 * W2 镜像原则：UI 镜像服务端同名字段真值，不由投递能力推导）。
 *
 * @remarks
 * - `emailDeliveryReady`：邮件密钥（EMAIL_CREDENTIALS_KEY，outbox 加解密硬前提）
 *   **且** DB 存在启用中的 `better_auth` 源 SMTP。「outbox 对象存在 ≠ 能投递」
 *   （F-2/C-08），本字段=真实投递链路前提。
 * - `emailVerificationRequired`／`deleteVerificationEnabled`／`changeEmailEnabled`：
 *   **逐字镜像** cfg 服务端装配真值（`requireEmailVerification`／
 *   `sendDeleteAccountVerification` 门／`changeEmail.enabled` = 均 `Boolean(emailOutbox)`）。
 *   W2 必须镜像本组字段而非 emailDeliveryReady 推导——否则无 SMTP 环境出现
 *   「服务端要求验证、客户端以为不用」或「UI 要求密码直删、服务端等邮件」
 *   的双向错位（A-01 F-1/F-3 根因收口）。
 * - `magicLinkEnabled`：服务端注册门（emailOutbox 装配）**且** 真实可投递
 *   **且** 管理端启用了 `magic_link` 登录方式——死通道/停用方式不暴露入口
 *   （A-41；隐藏方向=安全）。
 * - `emailOtpEnabled`：同 magicLink 口径——emailOTP 插件仅在 outbox 装配时注册，
 *   再叠加真实可投递**与管理端 `email_otp` 开关**（验证码投不出去时不得暴露登录/验证入口）。
 * - `passwordLoginEnabled`/`loginMethods`：管理端 `auth.login_methods` 镜像；
 *   登录页与 `hooks.before` 守卫共用同一设置（至少一种）。
 * - `twoFactorMethods`：邮件可投递时 TOTP + 邮件 OTP + 备份码。
 * - `captchaReady`/`captchaSiteKey`：管理端启用的 Turnstile 配置（与官方 captcha
 *   插件注册门同源：enabled + siteKey + 可解密 secret）。
 * - `rememberMe`：A-66 未启用差异化（恒 false）。
 */
export interface AuthCapabilities {
  emailDeliveryReady: boolean;
  /** 镜像服务端 emailAndPassword.requireEmailVerification（勿由 delivery 推导） */
  emailVerificationRequired: boolean;
  /** 管理端已启用的登录方式（system_settings `auth.login_methods` 镜像） */
  loginMethods: LoginMethod[];
  /** 邮箱 + 密码登录是否启用（`loginMethods` 含 password） */
  passwordLoginEnabled: boolean;
  magicLinkEnabled: boolean;
  /** 镜像服务端 emailOTP 插件注册门（outbox 装配）且邮件可投递 */
  emailOtpEnabled: boolean;
  /** 镜像服务端 user.deleteUser.sendDeleteAccountVerification 装配门 */
  deleteVerificationEnabled: boolean;
  /** 镜像服务端 user.changeEmail.enabled */
  changeEmailEnabled: boolean;
  twoFactorMethods: Array<"totp" | "otp">;
  /** 2FA 可信设备保留天数（0 = 不提供信任选项） */
  twoFactorTrustDeviceDays: number;
  /** 密码最小/最大长度（服务端策略镜像，客户端表单同源） */
  passwordMinLength: number;
  passwordMaxLength: number;
  captchaReady: boolean;
  /** Turnstile site key（公开；未启用为空串） */
  captchaSiteKey: string;
  /** 注册标识方式（服务端 system_settings 镜像） */
  registrationIdentifier?: "email" | "username";
  /** 是否允许自助注册（system_settings `allow_registration` 镜像） */
  allowRegistration: boolean;
  /** 管理端是否要求所有用户绑定 2FA（security.2fa_required） */
  twoFactorRequired: boolean;
  rememberMe?: boolean;
}

/** getAuthCapabilities 入参（装配面镜像；默认=现网 index.ts 恒装配 outbox） */
export interface AuthCapabilitiesInput {
  emailOutboxConfigured?: boolean;
}

/** emailDeliveryReady 探测缓存 TTL（ms）——公开页 SSR 高频消费，DB 查询节流 */
const DELIVERY_PROBE_TTL_MS = 60_000;

/** 探测缓存槽（{ value, expiresAt }；globalThis 挂载跨 dev realm 复用） */
interface DeliveryProbeSlot {
  value: boolean;
  expiresAt: number;
}

/**
 * 解析 captcha 能力：以设置面为**唯一**事实源，与服务端插件注册门同谓词
 * （enabled + siteKey + 可解密 secret）。
 *
 * @remarks 审计 F1：不得用「本进程实例已装配」快照做门。多副本/多进程部署下，
 * 管理端保存只让处理该请求的进程重建 auth 实例，其余进程的装配快照永久陈旧——
 * 控件不渲染、服务端却仍强制校验，用户只会收到 400 `Missing CAPTCHA response`。
 * 代价是可能多下发一个 token：端点未强制校验时 better-auth 直接忽略该头。
 */
async function resolveCaptchaCapability(): Promise<{
  captchaReady: boolean;
  captchaSiteKey: string;
}> {
  try {
    const captcha = await loadCaptchaSettings();
    const ready = captcha.enabled && Boolean(captcha.siteKey) && Boolean(captcha.secretKey);
    return { captchaReady: ready, captchaSiteKey: ready ? captcha.siteKey : "" };
  } catch {
    return { captchaReady: false, captchaSiteKey: "" };
  }
}

/** emailDeliveryReady 探测：密钥存在 + DB 启用中的 better_auth 源 SMTP（60s TTL） */
export async function isEmailDeliveryReady(): Promise<boolean> {
  if (!process.env.EMAIL_CREDENTIALS_KEY) return false;
  const slot = asRecord<Record<string, DeliveryProbeSlot | undefined>>(globalThis);
  const cached = slot.__authEmailDeliveryReady;
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.value;
  let ready = false;
  try {
    const { hasGatewayRouteForSource } = await import("@/data/email-gateway");
    // 能力面只看「网关是否勾选了 better_auth 账号」，不再读单账号 enabled
    ready = await hasGatewayRouteForSource("better_auth");
  } catch {
    ready = false; // DB 不可达/未迁移：保守未就绪（永不抛）
  }
  slot.__authEmailDeliveryReady = { value: ready, expiresAt: now + DELIVERY_PROBE_TTL_MS };
  return ready;
}

/** 清除投递能力探测缓存（网关勾选变更后立即生效）。 */
export function invalidateEmailDeliveryReadyCache(): void {
  (globalThis as unknown as Record<string, unknown>).__authEmailDeliveryReady = undefined;
}

/** 读取注册唯一标识（历史 phone 值回落 email） */
async function resolveRegistrationIdentifier(): Promise<"email" | "username"> {
  try {
    const { getSetting } = await import("@/data/system-settings");
    return (await getSetting("registration_identifier")) === "username" ? "username" : "email";
  } catch {
    return "email";
  }
}

/** 读取登录方式与注册开关（同一设置面；非法值回落默认） */
async function resolveLoginPolicy(): Promise<{
  loginMethods: LoginMethod[];
  allowRegistration: boolean;
}> {
  try {
    const { getSetting } = await import("@/data/system-settings");
    const [rawMethods, rawRegistration] = await Promise.all([
      getSetting(LOGIN_METHODS_SETTING_KEY),
      getSetting("allow_registration"),
    ]);
    return {
      loginMethods: parseLoginMethods(rawMethods),
      allowRegistration: rawRegistration !== "false",
    };
  } catch {
    return { loginMethods: [...DEFAULT_LOGIN_METHODS], allowRegistration: true };
  }
}

/** 能力面组装（把分支从 I/O 函数拆出，控制复杂度） */
function buildAuthCapabilities(input: {
  emailReady: boolean;
  deliveryReady: boolean;
  policy: AuthPolicy;
  captcha: { captchaReady: boolean; captchaSiteKey: string };
  registrationIdentifier: "email" | "username";
  loginMethods: LoginMethod[];
  allowRegistration: boolean;
  twoFactorRequired: boolean;
}): AuthCapabilities {
  const hasMethod = (method: LoginMethod) => input.loginMethods.includes(method);
  return {
    emailDeliveryReady: input.deliveryReady,
    emailVerificationRequired: input.emailReady && input.policy.requireEmailVerification,
    loginMethods: input.loginMethods,
    passwordLoginEnabled: hasMethod("password"),
    // 端点装配门（outbox）与「管理端启用的登录方式」双门：未启用即不暴露入口
    magicLinkEnabled: input.emailReady && hasMethod("magic_link"),
    emailOtpEnabled: input.emailReady && hasMethod("email_otp"),
    deleteVerificationEnabled: input.emailReady && input.policy.allowDeleteAccount,
    changeEmailEnabled: input.emailReady && input.policy.allowChangeEmail,
    twoFactorMethods:
      input.emailReady && input.policy.twoFactorEmailOtp ? ["totp", "otp"] : ["totp"],
    twoFactorTrustDeviceDays: input.policy.twoFactorTrustedDeviceDays,
    passwordMinLength: input.policy.passwordMinLength,
    passwordMaxLength: input.policy.passwordMaxLength,
    captchaReady: input.captcha.captchaReady,
    captchaSiteKey: input.captcha.captchaSiteKey,
    registrationIdentifier: input.registrationIdentifier,
    allowRegistration: input.allowRegistration,
    twoFactorRequired: input.twoFactorRequired,
    rememberMe: false, // A-66：未启用差异化（会话恒 7d）
  };
}

/** 计算认证能力（W2/W7 消费入口；见 AuthCapabilities 语义注释） */
export async function getAuthCapabilities(
  input: AuthCapabilitiesInput = {},
): Promise<AuthCapabilities> {
  const outbox = input.emailOutboxConfigured ?? true; // index.ts 恒装配（F-2 事实）
  const [deliveryReady, policy, captcha, registrationIdentifier, loginPolicy, twoFactorRequired] =
    await Promise.all([
      isEmailDeliveryReady(),
      loadAuthPolicy(),
      resolveCaptchaCapability(),
      resolveRegistrationIdentifier(),
      resolveLoginPolicy(),
      isTwoFactorRequired(),
    ]);
  return buildAuthCapabilities({
    emailReady: outbox && deliveryReady,
    deliveryReady,
    policy,
    captcha,
    registrationIdentifier,
    loginMethods: loginPolicy.loginMethods,
    allowRegistration: loginPolicy.allowRegistration,
    twoFactorRequired,
  });
}
