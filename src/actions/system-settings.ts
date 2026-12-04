/**
 * 管理员系统设置 Server Actions（A09 系统设置页）— 按组独立薄壳（W13-c B1）。
 *
 * 业务逻辑单源于 src/server/procedures/system.ts：鉴权（authMiddleware）、
 * 权限（settings.get 需 system.view / settings.update 需 system.edit）、
 * system_settings 键值表读写（getAllSettings / updateSettings）与写审计
 * （auditWriteMiddleware，PATCH → UPDATE，含操作人 ID）全部由 procedure
 * 接管，本文件只做：
 *
 * - 表单形状映射（结构化表单 ↔ 存储键值表，页面无需感知存储键）
 * - 表单级 zod 校验（契约入参为任意键值表，UI 字段规则在本壳校验）
 * - 分组写入（站点 / 安全 / 邮件各自校验、各自只写本组键；一组失败不牵连其它组）
 * - 分组审计元数据（procedure 审计中间件不感知分组，本壳补一条带 `group` 的行）
 * - ORPCError → ActionResult 错误码映射（toActionResult 单点收敛）
 */
"use server";

import { z } from "zod";

import { getSetting } from "@/data/system-settings";
import { serverClient } from "@/lib/api/orpc.server";
import { CAPTCHA_ENDPOINT_OPTIONS, CAPTCHA_SETTING_KEYS } from "@/lib/auth/captcha-config";
import { LOGIN_METHOD_VALUES } from "@/lib/auth/login-methods";

import { toActionResult, type ActionResult } from "./action-result";
import { persistGroup, type SystemSettingsGroup } from "./system-settings-persist";
import { toSecurityForm, toSecurityRecord } from "./system-settings-security-mapping";

/** 可选 URL：先 trim，空串或合法 http(s) URL 通过（协议白名单，防存储型 XSS 面） */
const OptionalUrlSchema = z.preprocess(
  (value) => (typeof value === "string" ? value.trim() : value),
  z.union([
    z.string().refine((value) => {
      try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
      } catch {
        return false;
      }
    }, "站点地址必须是合法的 http(s) URL"),
    z.literal(""),
  ]),
);

/** 站点信息组校验（名称必填，URL 可选且限 http(s)） */
const SiteSettingsFormSchema = z.object({
  siteName: z.string().trim().min(1, "站点名称不能为空").max(100),
  siteDescription: z.string().trim().max(500).default(""),
  siteUrl: OptionalUrlSchema.default(""),
  /** 由 logo 上传 Action 写入；表单只读携带，不允许手填外部 URL */
  siteLogo: z.string().trim().max(2048).default(""),
});

/** 安全策略组校验（2FA / 会话超时 / 登录尝试 / 注册 / 人机验证） */
const SecuritySettingsFormSchema = z
  .object({
    securityTwoFactorRequired: z.boolean(),
    securitySessionTimeoutMinutes: z.coerce.number().int().min(5).max(43_200),
    securitySessionUpdateAgeMinutes: z.coerce.number().int().min(0).max(43_200).default(1440),
    securitySessionFreshMinutes: z.coerce.number().int().min(5).max(240).default(15),
    securityMaxLoginAttempts: z.coerce.number().int().min(5).max(100),
    securityLoginWindowMinutes: z.coerce.number().int().min(5).max(60).default(15),
    securityPasswordMinLength: z.coerce.number().int().min(8).max(64).default(8),
    securityPasswordMaxLength: z.coerce.number().int().min(64).max(128).default(128),
    securityPasswordBreachCheck: z.boolean().default(true),
    securityRequireEmailVerification: z.boolean().default(true),
    securityAllowChangeEmail: z.boolean().default(true),
    securityAllowDeleteAccount: z.boolean().default(true),
    securityTwoFactorEmailOtpEnabled: z.boolean().default(true),
    securityTwoFactorTrustedDeviceDays: z.coerce.number().int().min(0).max(365).default(30),
    securityTwoFactorLockoutAttempts: z.coerce.number().int().min(5).max(20).default(10),
    securityTwoFactorLockoutMinutes: z.coerce.number().int().min(5).max(60).default(15),
    securityTwoFactorBackupCodes: z.coerce.number().int().min(5).max(20).default(10),
    securityTwoFactorAllowPasswordless: z.boolean().default(true),
    allowRegistration: z.boolean(),
    registrationIdentifier: z.enum(["email", "username"]),
    /** 启用的登录方式（多选，至少一种） */
    loginMethods: z.array(z.enum(LOGIN_METHOD_VALUES)).min(1, "至少启用一种登录方式"),
    securityCaptchaEnabled: z.boolean(),
    securityCaptchaProvider: z.enum(["cloudflare-turnstile"]),
    securityCaptchaSiteKey: z.string().trim().max(200).default(""),
    /** 只写字段：留空表示保持现有密钥不变（永不回传明文/密文） */
    securityCaptchaSecret: z.string().trim().max(500).default(""),
    securityCaptchaSecretConfigured: z.boolean().optional(),
    securityCaptchaEndpoints: z.array(z.enum(CAPTCHA_ENDPOINT_OPTIONS)).min(1),
  })
  .superRefine((value, ctx) => {
    if (value.securityPasswordMaxLength < value.securityPasswordMinLength) {
      ctx.addIssue({
        code: "custom",
        path: ["securityPasswordMaxLength"],
        message: "密码最大长度不能小于最小长度",
      });
    }
    if (value.securitySessionFreshMinutes > value.securitySessionTimeoutMinutes) {
      ctx.addIssue({
        code: "custom",
        path: ["securitySessionFreshMinutes"],
        message: "敏感操作新鲜度不能超过会话有效期",
      });
    }
    if (!value.securityCaptchaEnabled) return;
    const hasSecret =
      value.securityCaptchaSecret.length > 0 || value.securityCaptchaSecretConfigured === true;
    if (!value.securityCaptchaSiteKey || !hasSecret) {
      ctx.addIssue({
        code: "custom",
        path: ["securityCaptchaEnabled"],
        message: "启用前必须配置 site key 与 secret",
      });
    }
  });

/** 站点信息组表单 */
export type SiteSettingsForm = z.infer<typeof SiteSettingsFormSchema>;
/** 安全策略组表单（含注册设置与人机验证） */
export type SecuritySettingsForm = z.infer<typeof SecuritySettingsFormSchema>;
/** 系统设置全量表单（页面表单状态与 Server Action 间传递的结构化形状） */
export type SystemSettingsForm = SiteSettingsForm & SecuritySettingsForm;

/** 设置分组标识（与页面三组表单一一对应；同时作为审计 metadata.group） */
export type { SystemSettingsGroup };

/** 表单字段 → 存储键映射（站点信息组） */
const SITE_KEYS = {
  siteName: "site.name",
  siteDescription: "site.description",
  siteUrl: "site.url",
  siteLogo: "site.logo",
} as const;

/** 参数校验失败（分组 schema 共用；data 恒缺省，可赋给任意分组的返回类型） */
const INVALID_INPUT: ActionResult<never> = {
  ok: false,
  error: { code: "VALIDATION_ERROR", message: "参数无效" },
};

/** 键值表 → 站点组表单 */
function toSiteForm(record: Record<string, string>): SiteSettingsForm {
  return {
    siteName: record[SITE_KEYS.siteName] ?? "",
    siteDescription: record[SITE_KEYS.siteDescription] ?? "",
    siteUrl: record[SITE_KEYS.siteUrl] ?? "",
    siteLogo: record[SITE_KEYS.siteLogo] ?? "",
  };
}

/** 键值表 → 结构化表单（缺失键回退默认值） */
function toForm(record: Record<string, string>): SystemSettingsForm {
  return {
    ...toSiteForm(record),
    ...toSecurityForm(record),
  };
}

/** 站点信息组表单 → 键值表（只含本组键） */
function toSiteRecord(form: SiteSettingsForm): Record<string, string> {
  return {
    [SITE_KEYS.siteName]: form.siteName,
    [SITE_KEYS.siteDescription]: form.siteDescription,
    [SITE_KEYS.siteUrl]: form.siteUrl,
    // site.logo 唯一写入口是 adminUploadSiteLogo/adminDeleteSiteLogo；
    // 站点组保存不得回写陈旧 logo（避免覆盖刚上传或被清理的对象）
  };
}

/** 安全策略组表单 → 键值表（只含本组键；密钥由调用方按只写规则补写） */

/**
 * 读取系统设置（组合壳：serverClient.system.settings.get + toForm）。
 *
 * procedure 返回存储键值表；此处转换为结构化表单（缺失键回退默认值），
 * 页面无需感知存储键。
 *
 * @returns 成功返回结构化表单（缺失键带默认值），失败返回错误 ActionResult
 */
export async function adminGetSystemSettings(): Promise<ActionResult<SystemSettingsForm>> {
  try {
    const record = await serverClient.system.settings.get();
    return { ok: true, data: toForm(record) };
  } catch (e) {
    return toActionResult(e, "查询失败");
  }
}

/**
 * 更新站点信息组（只校验并写入 site.* 三个键）。
 *
 * @param input - 站点信息组表单（zod 校验后扁平化写入）
 * @returns 成功返回本组规范化后的表单值（trim 后），失败返回错误 ActionResult
 */
export async function adminUpdateSiteSettings(
  input: unknown,
): Promise<ActionResult<SiteSettingsForm>> {
  const parsed = SiteSettingsFormSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;
  const outcome = await persistGroup("site", toSiteRecord(parsed.data));
  if (!outcome.ok) return outcome;
  return { ok: true, data: parsed.data };
}

/** captcha 启用前的密钥可用性（missing=未配置，unusable=密文无法解密） */
async function checkCaptchaSecretState(
  hasSecret: boolean,
  storedSecret: string | null,
): Promise<"ok" | "missing" | "unusable"> {
  if (hasSecret) return "ok";
  if (!storedSecret) return "missing";
  try {
    const { decryptEmailSecret } = await import("@/lib/email/crypto");
    return (await decryptEmailSecret(storedSecret, "captcha:secret")) ? "ok" : "unusable";
  } catch {
    return "unusable";
  }
}

/**
 * 更新安全策略组（只校验并写入 security.* / 注册 / 人机验证键）。
 *
 * 填写 secret 时按只写规则加密入库；留空表示保持现有密钥不变。
 *
 * @param input - 安全策略组表单
 * @returns 成功返回本组规范化后的表单值（secret 恒清空，仅回传已配置标记）
 */
export async function adminUpdateSecuritySettings(
  input: unknown,
): Promise<ActionResult<SecuritySettingsForm>> {
  const parsed = SecuritySettingsFormSchema.safeParse(input);
  if (!parsed.success) return INVALID_INPUT;

  const hasSecret = parsed.data.securityCaptchaSecret.length > 0;
  // 客户端 securityCaptchaSecretConfigured 不可信：启用前必须确认 DB 内确有密文，
  // 否则插件不会注册而管理端会误显示「已启用」（安全控制静默失效）
  const storedSecret = hasSecret
    ? null
    : await getSetting(CAPTCHA_SETTING_KEYS.secretEncrypted).catch(() => null);
  if (parsed.data.securityCaptchaEnabled) {
    // 密文存在 ≠ 可解密（主密钥轮换/损坏时必须提示重录，不能显示“已启用”）
    const secretState = await checkCaptchaSecretState(hasSecret, storedSecret);
    if (secretState !== "ok") {
      return {
        ok: false,
        error: {
          code: "VALIDATION_ERROR",
          message:
            secretState === "missing"
              ? "启用前必须配置 site key 与 secret"
              : "密钥不可用，请重新录入 secret",
        },
      };
    }
  }
  const settings = toSecurityRecord(parsed.data);
  try {
    if (hasSecret) {
      // 只写字段：密文入库，永不回传（context 绑定用途）
      const { encryptEmailSecret } = await import("@/lib/email/crypto");
      settings[CAPTCHA_SETTING_KEYS.secretEncrypted] = await encryptEmailSecret(
        parsed.data.securityCaptchaSecret,
        "captcha:secret",
      );
    }
  } catch (e) {
    return toActionResult(e, "保存失败");
  }
  const outcome = await persistGroup("security", settings);
  if (!outcome.ok) return outcome;
  return {
    ok: true,
    data: {
      ...parsed.data,
      securityCaptchaSecret: "",
      securityCaptchaSecretConfigured: hasSecret || Boolean(storedSecret),
    },
  };
}

/** 布尔 → 存储值 */

/** 数字 → 存储值 */
