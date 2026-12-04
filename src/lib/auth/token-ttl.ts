/**
 * 认证令牌有效期（单一事实源）。
 *
 * better-auth 配置（`emailVerification.expiresIn` / `resetPasswordTokenExpiresIn` /
 * magic-link `expiresIn` / `deleteTokenExpiresIn`）与邮件正文的「X 分钟后失效」
 * 文案必须同源：此前正文沿用官方组件默认值（60 分钟），实际 TTL 为 15/30 分钟，
 * 用户按邮件提示操作会遭遇「链接莫名失效」。
 *
 * 组织邀请沿用官方默认 48 小时（插件无 TTL 配置项，正文同类）。
 */

/** 分钟级 TTL（配置层按秒消费：`minutes * 60`） */
export const AUTH_TOKEN_TTL_MINUTES = {
  emailVerification: 30,
  passwordReset: 15,
  magicLink: 5,
  /** 邮件一次性验证码（emailOTP `expiresIn` 与 OtpEmail 正文同源） */
  emailOtp: 5,
  deleteAccount: 60,
} as const;

/** 小时级 TTL（组织邀请；插件固定 48h 默认） */
export const AUTH_TOKEN_TTL_HOURS = {
  organizationInvitation: 48,
} as const;
