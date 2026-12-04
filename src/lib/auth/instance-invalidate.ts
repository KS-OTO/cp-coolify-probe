import { asRecord } from "@/lib/json";

/**
 * 认证实例失效（管理端修改实例级配置后调用）。
 *
 * 只清 globalThis Promise 槽与 captcha 缓存，不 import auth 实例本身——
 * 避免管理端保存动作为了失效而先构建一次实例（也便于单测）。
 */
import { invalidateCaptchaSettingsCache } from "./captcha-settings";

/** 使 `__authInstance` 与 captcha 配置缓存在下个请求重建 */
export function invalidateAuthInstanceCache(): void {
  const slot = asRecord(globalThis);
  delete slot.__authInstance;
  // 邮件投递就绪带 60s 缓存；SMTP 变更后必须立即失效，否则重建的实例仍读旧值
  delete slot.__authEmailDeliveryReady;
  // 认证策略 5s 快照：安全设置保存后必须立即失效
  delete slot.__authPolicy;
  invalidateCaptchaSettingsCache();
}
