import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { DeliveryRoute, PreparedEmail } from "./service";

mock.module("server-only", () => ({}));

const getEnabledEmailScenario = mock();
mock.module("@/data/email", () => ({ getEnabledEmailScenario }));
const insertEmailDeliveryLog = mock(async () => {});
mock.module("@/data/email-logs", () => ({ insertEmailDeliveryLog }));
const getSetting = mock(async () => null);
mock.module("@/data/system-settings", () => ({ getSetting }));

const sendSmtpMail = mock(async () => ({
  messageId: "mid",
  accepted: ["user@example.com"],
  rejected: [],
  response: "250 ok",
}));
class SmtpDeliveryError extends Error {
  readonly code = "SMTP_SEND_FAILED";
}
mock.module("./smtp", () => ({ sendSmtpMail, SmtpDeliveryError }));
class EmailTemplateVariablesError extends Error {}
const renderEmailTemplate = mock(async () => ({ html: "<p>x</p>", text: "x" }));
mock.module("./templates", () => ({ renderEmailTemplate, EmailTemplateVariablesError }));
mock.module("./security", () => ({ hmacRecipient: mock(async () => "hmac") }));

const input = {
  source: "better_auth" as const,
  sourceId: "event-1",
  scenario: "email_verification" as const,
  recipient: "user@example.com",
  variables: { url: "https://example.com" },
};

const verifiedScenario = {
  template: {
    component: "EmailVerificationEmail",
    subjectZhCn: "Verify {appName}",
    subjectZhHk: "Verify",
    subjectEn: "Verify",
  },
};

const route: DeliveryRoute = {
  id: "route-1",
  gatewayId: "default",
  providerId: "p1",
  providerName: "Primary SMTP",
  priority: 3,
  host: "smtp.example.com",
  port: 465,
  secure: true,
  username: "u",
  password: "p",
  fromAddress: "noreply@example.com",
  fromName: "App",
  replyTo: null,
};

beforeEach(() => {
  process.env.BETTER_AUTH_SECRET = "test-secret";
  getEnabledEmailScenario.mockReset();
  getSetting.mockReset();
  getSetting.mockResolvedValue(null);
  sendSmtpMail.mockReset();
  sendSmtpMail.mockResolvedValue({
    messageId: "mid",
    accepted: ["user@example.com"],
    rejected: [],
    response: "250 ok",
  });
  insertEmailDeliveryLog.mockReset();
  insertEmailDeliveryLog.mockResolvedValue(undefined);
  renderEmailTemplate.mockReset();
  renderEmailTemplate.mockResolvedValue({ html: "<p>x</p>", text: "x" });
});

async function prepare(): Promise<PreparedEmail> {
  const { prepareTemplateEmail } = await import("./service");
  const result = await prepareTemplateEmail(input, "default");
  if (!result.ok) throw new Error(`prepare failed: ${result.errorCode}`);
  return result.prepared;
}

describe("email preparation", () => {
  it("场景关闭返回 SCENARIO_DISABLED", async () => {
    getEnabledEmailScenario.mockResolvedValue(null);
    const { prepareTemplateEmail } = await import("./service");
    expect(await prepareTemplateEmail(input, "default")).toEqual({
      ok: false,
      errorCode: "SCENARIO_DISABLED",
      recipientHash: "hmac",
      deliveryId: "event-1",
    });
  });

  it("活动模板 component 与场景不匹配时返回 TEMPLATE_NOT_FOUND", async () => {
    getEnabledEmailScenario.mockResolvedValue({
      template: { ...verifiedScenario.template, component: "ResetPasswordEmail" },
    });
    const { prepareTemplateEmail } = await import("./service");
    const result = await prepareTemplateEmail(input, "default");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorCode).toBe("TEMPLATE_NOT_FOUND");
  });

  it("模板变量缺失归一化为 TEMPLATE_VARIABLES_INVALID", async () => {
    getEnabledEmailScenario.mockResolvedValue(verifiedScenario);
    renderEmailTemplate.mockRejectedValueOnce(new EmailTemplateVariablesError());
    const { prepareTemplateEmail } = await import("./service");
    const result = await prepareTemplateEmail(input, "default");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errorCode).toBe("TEMPLATE_VARIABLES_INVALID");
  });

  it("按白名单选择三语主题且优先使用系统站点名称", async () => {
    getEnabledEmailScenario.mockResolvedValue({
      template: {
        ...verifiedScenario.template,
        subjectZhCn: "简体 {appName}",
        subjectZhHk: "繁體 {appName}",
        subjectEn: "English {appName}",
      },
    });
    getSetting.mockResolvedValue("Configured Site");
    const { prepareTemplateEmail } = await import("./service");

    for (const [locale, expected] of [
      [undefined, "简体 Configured Site"],
      ["zh-HK", "繁體 Configured Site"],
      ["en", "English Configured Site"],
      ["unknown", "简体 Configured Site"],
    ] as const) {
      const result = await prepareTemplateEmail({ ...input, ...(locale ? { locale } : {}) }, "default");
      expect(result.ok && result.prepared.subject).toBe(expected);
    }
  });
});

describe("single-route delivery", () => {
  it("成功投递记录路由元数据且日志无明文收件人", async () => {
    getEnabledEmailScenario.mockResolvedValue(verifiedScenario);
    const prepared = await prepare();
    const { sendPreparedWithRoute } = await import("./service");
    expect(await sendPreparedWithRoute(prepared, route, 2)).toEqual({
      ok: true,
      messageId: "mid",
    });
    expect(insertEmailDeliveryLog).toHaveBeenCalledWith(
      expect.objectContaining({
        recipientHash: "hmac",
        status: "accepted",
        priority: 3,
        attemptNo: 2,
        providerNameSnapshot: "Primary SMTP",
        gatewayId: "default",
      }),
    );
    expect(JSON.stringify(insertEmailDeliveryLog.mock.calls)).not.toContain("user@example.com");
  });

  it("SMTP 已接受后日志失败仍返回成功且发出安全诊断", async () => {
    getEnabledEmailScenario.mockResolvedValue(verifiedScenario);
    const prepared = await prepare();
    insertEmailDeliveryLog.mockRejectedValueOnce(new Error("database credentials leaked"));
    const consoleError = mock(() => {});
    const previousConsoleError = console.error;
    console.error = consoleError;
    try {
      const { sendPreparedWithRoute } = await import("./service");
      expect(await sendPreparedWithRoute(prepared, route, 1)).toEqual({
        ok: true,
        messageId: "mid",
      });
      expect(consoleError).toHaveBeenCalledWith("[email-delivery-log-write-failed]", {
        phase: "accepted",
        scenario: "email_verification",
        source: "better_auth",
        sourceId: "event-1",
      });
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain("database credentials leaked");
      expect(JSON.stringify(consoleError.mock.calls)).not.toContain("user@example.com");
    } finally {
      console.error = previousConsoleError;
    }
  });

  it("SMTP 失败返回稳定错误码并记录 failed", async () => {
    getEnabledEmailScenario.mockResolvedValue(verifiedScenario);
    const prepared = await prepare();
    sendSmtpMail.mockRejectedValueOnce(new SmtpDeliveryError("boom"));
    const previousConsoleError = console.error;
    console.error = mock(() => {});
    try {
      const { sendPreparedWithRoute } = await import("./service");
      expect(await sendPreparedWithRoute(prepared, route, 1)).toEqual({
        ok: false,
        errorCode: "SMTP_SEND_FAILED",
      });
      expect(insertEmailDeliveryLog).toHaveBeenCalledWith(
        expect.objectContaining({ status: "failed", errorCode: "SMTP_SEND_FAILED" }),
      );
    } finally {
      console.error = previousConsoleError;
    }
  });
});

describe("error classification", () => {
  it("任务级与账号级错误分类", async () => {
    const { isTaskFatalError, isAccountNonRetryableError } = await import("./service");
    expect(isTaskFatalError("SCENARIO_DISABLED")).toBe(true);
    expect(isTaskFatalError("SMTP_SEND_FAILED")).toBe(false);
    expect(isAccountNonRetryableError("SMTP_AUTH_FAILED")).toBe(true);
    expect(isAccountNonRetryableError("SMTP_SEND_FAILED")).toBe(false);
  });
});

describe("delivery log fallback", () => {
  it("失败日志写入异常不影响发送结果", async () => {
    getEnabledEmailScenario.mockResolvedValue(verifiedScenario);
    const prepared = await prepare();
    sendSmtpMail.mockRejectedValueOnce(new SmtpDeliveryError("boom"));
    insertEmailDeliveryLog.mockRejectedValueOnce(new Error("db down"));
    const previousConsoleError = console.error;
    console.error = mock(() => {});
    try {
      const { sendPreparedWithRoute } = await import("./service");
      expect(await sendPreparedWithRoute(prepared, route, 1)).toEqual({
        ok: false,
        errorCode: "SMTP_SEND_FAILED",
      });
    } finally {
      console.error = previousConsoleError;
    }
  });

  it("配置级失败日志写入异常被吞掉", async () => {
    insertEmailDeliveryLog.mockRejectedValueOnce(new Error("db down"));
    const previousConsoleError = console.error;
    console.error = mock(() => {});
    try {
      const { recordPreparationFailure } = await import("./service");
      await recordPreparationFailure(
        {
          source: "better_auth",
          sourceId: "event-1",
          scenario: "email_verification",
          recipient: "user@example.com",
          variables: {},
        },
        { deliveryId: "event-1", recipientHash: "hash", errorCode: "RENDER_FAILED" },
      );
      expect(console.error).toHaveBeenCalled();
    } finally {
      console.error = previousConsoleError;
    }
  });

  it("额度跳过写入 skipped 且无路由上下文", async () => {
    getEnabledEmailScenario.mockResolvedValue(verifiedScenario);
    const prepared = await prepare();
    const { recordDeliveryFailure } = await import("./service");
    await recordDeliveryFailure(prepared, null, "DAILY_QUOTA_EXHAUSTED");
    expect(insertEmailDeliveryLog).toHaveBeenCalledWith(
      expect.objectContaining({ status: "skipped", errorCode: "DAILY_QUOTA_EXHAUSTED" }),
    );
  });
});

describe("gateway delegation", () => {
  it("sendTemplateEmail 委托网关发送器（避免静态循环依赖）", async () => {
    const sendViaGateway = mock(async () => ({ ok: true, messageId: "m1" }));
    mock.module("./gateway-sender", () => ({ sendTemplateEmail: sendViaGateway }));
    const { sendTemplateEmail } = await import("./service");
    const payload = {
      source: "better_auth" as const,
      sourceId: "event-1",
      scenario: "email_verification" as const,
      recipient: "user@example.com",
      variables: {},
    };
    expect(await sendTemplateEmail(payload)).toEqual({ ok: true, messageId: "m1" });
    expect(sendViaGateway).toHaveBeenCalledWith(payload);
  });
});
