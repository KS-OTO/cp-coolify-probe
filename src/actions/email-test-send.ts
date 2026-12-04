/**
 * 管理员测试邮件发送主体（从 `email.ts` 拆出，控制 action 文件复杂度）。
 *
 * @remarks 调用方已完成管理员/2FA/限流守卫；本模块只负责额度预留、
 * 渲染、SMTP 发送与审计。测试邮件同样计入邮件网关日额度。
 */
import { getEmailProvider, getEmailProviderConnection } from "@/data/email";
import { getSetting } from "@/data/system-settings";
import { recordAudit } from "@/lib/audit";
import { sendSmtpMail } from "@/lib/email/smtp";
import { renderEmailTemplate } from "@/lib/email/templates";
import { reserveTestQuota } from "@/lib/email/test-quota";

import type { ActionResult } from "./action-result";
import { toStableErrorCode } from "./email-support";

/**
 * 使用已保存的 SMTP 账号向管理员自身邮箱发送测试邮件。
 *
 * @param providerId - 目标 SMTP 账号
 * @param recipient - 收件人（管理员邮箱）
 * @returns 发送结果（SMTP 已接受）
 */
export async function sendAdminTestEmail(
  providerId: string,
  recipient: string,
): Promise<ActionResult<{ accepted: true; messageId: string | null }>> {
  try {
    const saved = await getEmailProvider(providerId);
    if (!saved) throw new Error("EMAIL_PROVIDER_NOT_FOUND");
    const provider = await getEmailProviderConnection(providerId);
    if (!provider) throw new Error("EMAIL_PROVIDER_NOT_FOUND");
    // 测试邮件同样计入网关日额度；账号未接入网关时不限额（仅自检）
    const quota = await reserveTestQuota(providerId);
    if (!quota) {
      return {
        ok: false as const,
        error: { code: "DAILY_QUOTA_EXHAUSTED", message: "该账号今日发送额度已用尽" },
      };
    }
    let info: Awaited<ReturnType<typeof sendSmtpMail>>;
    try {
      // 渲染与配置读取失败同样释放额度，避免过期预留永久占用日额度
      const appName = (await getSetting("site.name")) ?? provider.fromName;
      const subject = `${appName} SMTP test`;
      const rendered = await renderEmailTemplate({
        scenario: "email_verification",
        recipient,
        appName,
        url: "https://example.invalid/email-test",
      });
      info = await sendSmtpMail(
        {
          host: provider.host,
          port: provider.port,
          secure: provider.secure,
          username: provider.username,
          password: provider.password,
        },
        {
          fromAddress: provider.fromAddress,
          fromName: provider.fromName,
          replyTo: provider.replyTo,
          to: recipient,
          subject,
          html: rendered.html,
          text: rendered.text,
        },
      );
      // SMTP 已接受：额度确认失败不得把成功结果变成失败
      await quota.confirm().catch(() => {});
    } catch (error) {
      await quota.release().catch(() => {});
      throw error;
    }
    await recordAudit("TEST", "email-test", providerId, "发送 SMTP 测试邮件");
    return {
      ok: true as const,
      data: { accepted: true as const, messageId: info.messageId || null },
    };
  } catch (error) {
    const code = toStableErrorCode(error);
    await recordAudit("TEST_FAILED", "email-test", providerId, "SMTP 测试邮件发送失败");
    return { ok: false as const, error: { code, message: "测试邮件发送失败" } };
  }
}
