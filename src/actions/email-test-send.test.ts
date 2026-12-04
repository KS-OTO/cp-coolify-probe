/**
 * 管理员测试邮件发送主体：额度、渲染异常与审计。
 *
 * @remarks 守卫/参数校验由 `adminSendTestEmail` action 负责，此处只测主体。
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

const getEmailProvider = mock(async (id: string) => ({ id, name: "Mail" }));
const connection = {
  host: "smtp.example.com",
  port: 587,
  secure: false,
  username: "u",
  password: "p",
  fromAddress: "noreply@example.com",
  fromName: "Example",
  replyTo: null,
  maxRetries: 3,
};
const getEmailProviderConnection = mock(async () => connection);
const confirm = mock(async () => {});
const release = mock(async () => {});
const reserveTestQuota = mock(
  async () => ({ confirm, release }) as { confirm(): Promise<void>; release(): Promise<void> } | null,
);
const sendSmtpMail = mock(async () => ({ messageId: "msg-1" }));
const renderEmailTemplate = mock(async () => ({ html: "<p>x</p>", text: "x" }));
const recordAudit = mock(async () => {});
const getSetting = mock(async () => "Example Site");

mock.module("@/data/email", () => ({ getEmailProvider, getEmailProviderConnection }));
mock.module("@/data/system-settings", () => ({ getSetting }));
mock.module("@/lib/audit", () => ({ recordAudit }));
mock.module("@/lib/email/smtp", () => ({ sendSmtpMail }));
mock.module("@/lib/email/templates", () => ({ renderEmailTemplate }));
mock.module("@/lib/email/test-quota", () => ({ reserveTestQuota }));

const { sendAdminTestEmail } = await import("./email-test-send");

beforeEach(() => {
  getEmailProvider.mockReset();
  getEmailProvider.mockResolvedValue({ id: "p1", name: "Mail" });
  getEmailProviderConnection.mockReset();
  getEmailProviderConnection.mockResolvedValue(connection);
  reserveTestQuota.mockReset();
  reserveTestQuota.mockResolvedValue({ confirm, release });
  confirm.mockReset();
  confirm.mockResolvedValue(undefined);
  release.mockReset();
  release.mockResolvedValue(undefined);
  sendSmtpMail.mockReset();
  sendSmtpMail.mockResolvedValue({ messageId: "msg-1" });
  renderEmailTemplate.mockReset();
  renderEmailTemplate.mockResolvedValue({ html: "<p>x</p>", text: "x" });
  recordAudit.mockReset();
});

describe("sendAdminTestEmail", () => {
  it("发送成功并记录审计", async () => {
    const result = await sendAdminTestEmail("p1", "admin@example.com");
    expect(result).toEqual({ ok: true, data: { accepted: true, messageId: "msg-1" } });
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(recordAudit).toHaveBeenCalledWith("TEST", "email-test", "p1", "发送 SMTP 测试邮件");
  });

  it("额度耗尽时不发送", async () => {
    reserveTestQuota.mockResolvedValue(null);
    const result = await sendAdminTestEmail("p1", "admin@example.com");
    expect(result).toEqual({
      ok: false,
      error: { code: "DAILY_QUOTA_EXHAUSTED", message: "该账号今日发送额度已用尽" },
    });
    expect(sendSmtpMail).not.toHaveBeenCalled();
  });

  it("账号不存在返回稳定错误码", async () => {
    getEmailProvider.mockResolvedValue(null);
    const result = await sendAdminTestEmail("p1", "admin@example.com");
    expect(result).toEqual({
      ok: false,
      error: { code: "EMAIL_PROVIDER_NOT_FOUND", message: "测试邮件发送失败" },
    });
  });

  it("渲染失败释放额度并记录失败审计", async () => {
    renderEmailTemplate.mockRejectedValueOnce(new Error("RENDER_FAILED"));
    const result = await sendAdminTestEmail("p1", "admin@example.com");
    expect(result).toEqual({ ok: false, error: { code: "RENDER_FAILED", message: "测试邮件发送失败" } });
    expect(release).toHaveBeenCalledTimes(1);
    expect(recordAudit).toHaveBeenCalledWith("TEST_FAILED", "email-test", "p1", "SMTP 测试邮件发送失败");
  });

  it("SMTP 已接受时额度确认失败不改变成功结果", async () => {
    confirm.mockRejectedValueOnce(new Error("db down"));
    const result = await sendAdminTestEmail("p1", "admin@example.com");
    expect(result.ok).toBe(true);
  });
});
