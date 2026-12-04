/**
 * 认证策略解析（issue #179）：system_settings → better-auth 运行时选项。
 *
 * 纯解析函数便于测试；`loadAuthPolicy` 只在认证实例构建时读一次库，
 * 管理端保存后由既有实例失效链路触发重建。
 */
import "server-only";
import { getAllSettings } from "@/data/system-settings";
import { asRecord } from "@/lib/json";

/** 认证策略（秒/分钟在解析时统一换算） */
export interface AuthPolicy {
  /** 会话绝对有效期（秒，默认 7 天） */
  sessionExpiresIn: number;
  /** 会话续期窗口（秒，默认 1 天） */
  sessionUpdateAge: number;
  /** 敏感操作新鲜度（秒，默认 15 分钟） */
  sessionFreshAge: number;
  /** 登录限流窗口（秒，默认 15 分钟） */
  loginWindow: number;
  /** 登录窗口内最大尝试次数（默认 5） */
  loginMax: number;
  /** 密码最小长度（默认 8） */
  passwordMinLength: number;
  /** 密码最大长度（默认 128） */
  passwordMaxLength: number;
  /** 泄露密码检测（默认开） */
  passwordBreachCheck: boolean;
  /** 注册后要求邮箱验证（默认开；邮件未就绪时仍会被投递门控压制） */
  requireEmailVerification: boolean;
  /** 允许自助改邮箱（默认开） */
  allowChangeEmail: boolean;
  /** 允许自助注销（默认开） */
  allowDeleteAccount: boolean;
  /** 2FA 允许邮件 OTP 作为第二因子（默认开；邮件未就绪时仍被门控） */
  twoFactorEmailOtp: boolean;
  /** 2FA 可信设备保留天数（默认 30；0 表示不记住设备） */
  twoFactorTrustedDeviceDays: number;
  /** 2FA 连续失败锁定阈值（默认 10） */
  twoFactorLockoutAttempts: number;
  /** 2FA 锁定时长（分钟，默认 15） */
  twoFactorLockoutMinutes: number;
  /** 备份码数量（默认 10） */
  twoFactorBackupCodeCount: number;
  /** 允许无密码账号管理 2FA（默认开） */
  twoFactorAllowPasswordless: boolean;
}

/** 默认策略（与旧硬编码行为兼容：7 天 / 1 天 / 15 分钟 / 5 次 15 分钟） */
export const DEFAULT_AUTH_POLICY: AuthPolicy = {
  sessionExpiresIn: 60 * 60 * 24 * 7,
  sessionUpdateAge: 60 * 60 * 24,
  sessionFreshAge: 15 * 60,
  loginWindow: 15 * 60,
  loginMax: 5,
  passwordMinLength: 8,
  passwordMaxLength: 128,
  passwordBreachCheck: true,
  requireEmailVerification: true,
  allowChangeEmail: true,
  allowDeleteAccount: true,
  twoFactorEmailOtp: true,
  twoFactorTrustedDeviceDays: 30,
  twoFactorLockoutAttempts: 10,
  twoFactorLockoutMinutes: 15,
  twoFactorBackupCodeCount: 10,
  twoFactorAllowPasswordless: true,
};

/** 策略存储键（与系统设置安全组映射一致） */
export const AUTH_POLICY_KEYS = {
  sessionTimeoutMinutes: "security.session_timeout_minutes",
  sessionUpdateAgeMinutes: "security.session_update_age_minutes",
  sessionFreshMinutes: "security.session_fresh_minutes",
  loginMaxAttempts: "security.max_login_attempts",
  loginWindowMinutes: "security.login_window_minutes",
  passwordMinLength: "security.password_min_length",
  passwordMaxLength: "security.password_max_length",
  passwordBreachCheck: "security.password_breach_check",
  requireEmailVerification: "security.require_email_verification",
  allowChangeEmail: "security.allow_change_email",
  allowDeleteAccount: "security.allow_delete_account",
  twoFactorEmailOtp: "security.2fa_email_otp_enabled",
  twoFactorTrustedDeviceDays: "security.2fa_trusted_device_days",
  twoFactorLockoutAttempts: "security.2fa_lockout_attempts",
  twoFactorLockoutMinutes: "security.2fa_lockout_minutes",
  twoFactorBackupCodeCount: "security.2fa_backup_codes",
  twoFactorAllowPasswordless: "security.2fa_allow_passwordless",
} as const;

/** 解析整数并夹取范围（空/非法/越界回退或钳制） */
function readInt(
  record: Readonly<Record<string, string>>,
  key: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const raw = record[key];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(value)));
}

/** 解析布尔（缺省/非法回退；仅 "true"/"false" 被识别） */
function readBool(
  record: Readonly<Record<string, string>>,
  key: string,
  fallback: boolean,
): boolean {
  const raw = record[key];
  if (raw === "true") return true;
  if (raw === "false") return false;
  return fallback;
}

/**
 * 键值表 → 认证策略（纯函数）。
 *
 * @param record - system_settings 平铺键值
 * @returns 夹取到安全范围的认证策略
 */
export function resolveAuthPolicy(record: Readonly<Record<string, string>>): AuthPolicy {
  const sessionExpiresIn =
    readInt(record, AUTH_POLICY_KEYS.sessionTimeoutMinutes, 7 * 24 * 60, 5, 43_200) * 60;
  const sessionUpdateAge =
    readInt(record, AUTH_POLICY_KEYS.sessionUpdateAgeMinutes, 24 * 60, 0, 43_200) * 60;
  const sessionFreshAge = readInt(record, AUTH_POLICY_KEYS.sessionFreshMinutes, 15, 5, 240) * 60;
  const passwordMinLength = readInt(record, AUTH_POLICY_KEYS.passwordMinLength, 8, 8, 64);
  const passwordMaxLength = Math.max(
    passwordMinLength,
    readInt(record, AUTH_POLICY_KEYS.passwordMaxLength, 128, 64, 128),
  );
  return {
    sessionExpiresIn,
    sessionUpdateAge,
    // 新鲜度不得超过绝对有效期，否则敏感操作判定失去意义
    sessionFreshAge: Math.min(sessionFreshAge, sessionExpiresIn),
    loginWindow: readInt(record, AUTH_POLICY_KEYS.loginWindowMinutes, 15, 5, 60) * 60,
    loginMax: readInt(record, AUTH_POLICY_KEYS.loginMaxAttempts, 5, 5, 100),
    passwordMinLength,
    passwordMaxLength,
    passwordBreachCheck: readBool(record, AUTH_POLICY_KEYS.passwordBreachCheck, true),
    requireEmailVerification: readBool(record, AUTH_POLICY_KEYS.requireEmailVerification, true),
    allowChangeEmail: readBool(record, AUTH_POLICY_KEYS.allowChangeEmail, true),
    allowDeleteAccount: readBool(record, AUTH_POLICY_KEYS.allowDeleteAccount, true),
    twoFactorEmailOtp: readBool(record, AUTH_POLICY_KEYS.twoFactorEmailOtp, true),
    twoFactorTrustedDeviceDays: readInt(
      record,
      AUTH_POLICY_KEYS.twoFactorTrustedDeviceDays,
      30,
      0,
      365,
    ),
    twoFactorLockoutAttempts: readInt(record, AUTH_POLICY_KEYS.twoFactorLockoutAttempts, 10, 5, 20),
    twoFactorLockoutMinutes: readInt(record, AUTH_POLICY_KEYS.twoFactorLockoutMinutes, 15, 5, 60),
    twoFactorBackupCodeCount: readInt(record, AUTH_POLICY_KEYS.twoFactorBackupCodeCount, 10, 5, 20),
    twoFactorAllowPasswordless: readBool(record, AUTH_POLICY_KEYS.twoFactorAllowPasswordless, true),
  };
}

/** 策略快照缓存 TTL（ms）：根布局/能力面高频消费，避免每请求全表查询 */
const POLICY_CACHE_TTL_MS = 5_000;

interface PolicyCacheSlot {
  value: AuthPolicy;
  expiresAt: number;
}

/** 清空策略缓存（管理端保存后与 auth 实例一起失效） */
export function clearAuthPolicyCache(): void {
  Reflect.deleteProperty(
    asRecord<Record<string, PolicyCacheSlot | undefined>>(globalThis),
    "__authPolicy",
  );
}

/**
 * 读取当前认证策略；数据库不可用时回退默认（不阻断认证实例构建）。
 *
 * @returns 认证策略
 */
export async function loadAuthPolicy(): Promise<AuthPolicy> {
  const slot = asRecord<Record<string, PolicyCacheSlot | undefined>>(globalThis);
  const cached = slot.__authPolicy;
  const now = Date.now();
  if (cached && cached.expiresAt > now) return cached.value;
  try {
    const value = resolveAuthPolicy(await getAllSettings());
    slot.__authPolicy = { value, expiresAt: now + POLICY_CACHE_TTL_MS };
    return value;
  } catch (error) {
    console.warn("[auth:policy] 读取失败，使用默认策略", {
      message: error instanceof Error ? error.message : String(error),
    });
    return DEFAULT_AUTH_POLICY;
  }
}
