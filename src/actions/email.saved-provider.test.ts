import { beforeAll, beforeEach, describe, expect, it, mock } from "bun:test";

import type { adminSendTestEmail as AdminSendTestEmail } from "./email";

const TEST_FIXTURE_1 = ["smtp-password"].join("");

const sendTemplateEmail = mock(async () => ({ ok: true as const, messageId: "msg-1" }));
const sendSmtpMail = mock(async () => ({ messageId: "msg-saved" }));
const renderEmailTemplate = mock(async () => ({ html: "<p>test</p>", text: "test" }));
const getEmailProviderConnection = mock(async () => ({
  id: "provider-disabled",
  sourceId: "better_auth" as const,
  name: "Disabled SMTP",
  host: "smtp.example.com",
  port: 465,
  secure: true,
  username: "smtp-user",
  password: TEST_FIXTURE_1,
  fromAddress: "noreply@example.com",
  fromName: "Open Template",
  replyTo: null,
  enabled: false,
  passwordConfigured: true,
  createdAt: new Date(),
  updatedAt: new Date(),
}));
const getEmailProvider = mock(async (): Promise<{ id: string; enabled: boolean } | null> => ({
  id: "provider-disabled",
  enabled: false,
}));

mock.module("next/headers", () => ({ headers: async () => new Headers() }));
mock.module("@/lib/auth/two-factor-policy", () => ({
  isTwoFactorRequired: async () => false,
  isUserTwoFactorEnabled: async () => true,
}));
mock.module("@/server/middlewares/rate-limit", () => ({
  checkSensitiveRateLimit: async () => undefined,
}));
mock.module("@/lib/auth/guards", () => ({
  requireAdmin: mock(async () => null),
  requireAdminWithSession: mock(async () => ({
    ok: true,
    session: { user: { id: "admin-1", email: "admin@example.com" } },
  })),
}));
mock.module("@/lib/audit", () => ({ recordAudit: mock(async () => undefined) }));
mock.module("@/lib/email/service", () => ({ sendTemplateEmail }));
mock.module("@/lib/email/smtp", () => ({
  verifySmtpConnection: mock(async () => undefined),
  sendSmtpMail,
}));
mock.module("@/lib/email/templates", () => ({ renderEmailTemplate }));
mock.module("@/data/email-logs", () => ({
  listEmailDeliveryLogs: async () => ({ items: [], total: 0 }),
  listEmailDeliveryTrail: async () => ({ items: [], total: 0 }),
}));
mock.module("@/data/email", () => ({
  getEmailProvider,
  getEmailProviderConnection,
  createEmailProvider: mock(),
  deleteEmailProvider: mock(),
  listEmailDeliveryLogs: mock(),
  listEmailManagementSources: mock(),
  listEmailProviders: mock(),
  listEmailScenarios: mock(),
  listEmailTemplates: mock(),
  setActiveEmailManagementSource: mock(),
  setActiveEmailProvider: mock(),
  updateEmailProvider: mock(),
  updateEmailScenario: mock(),
}));
mock.module("@/data/system-settings", () => ({
  getSetting: mock(async () => "Configured Site"),
  updateSettings: mock(async () => undefined),
}));
mock.module("@/lib/email/test-quota", () => ({
  reserveTestQuota: async () => ({ confirm: async () => {}, release: async () => {} }),
}));

let adminSendTestEmail: typeof AdminSendTestEmail;
beforeAll(async () => {
  ({ adminSendTestEmail } = await import("./email"));
});

beforeEach(() => {
  getEmailProvider.mockReset();
  getEmailProviderConnection.mockClear();
  sendSmtpMail.mockClear();
});

describe("adminSendTestEmail", () => {
  it("未接入网关（enabled=false）的账号仍可测试发送，不改变路由", async () => {
    getEmailProvider.mockResolvedValueOnce({ id: "provider-disabled", enabled: false });

    const result = await adminSendTestEmail("provider-disabled");

    expect(result.ok).toBe(true);
    expect(getEmailProviderConnection).toHaveBeenCalledWith("provider-disabled");
    expect(sendSmtpMail).toHaveBeenCalledTimes(1);
  });

  it("已启用服务使用保存的凭据向管理员会话邮箱发信", async () => {
    getEmailProvider.mockResolvedValueOnce({ id: "provider-enabled", enabled: true });

    const result = await adminSendTestEmail("provider-enabled");

    expect(result.ok).toBe(true);
    expect(getEmailProviderConnection).toHaveBeenCalledWith("provider-enabled");
    expect(sendSmtpMail).toHaveBeenCalledWith(
      expect.objectContaining({ host: "smtp.example.com", password: TEST_FIXTURE_1 }),
      expect.objectContaining({ to: "admin@example.com" }),
    );
    expect(sendTemplateEmail).not.toHaveBeenCalled();
  });
});
