import { beforeEach, describe, expect, it, mock } from "bun:test";

import type { EmailGatewayRouteConnection } from "@/data/email-gateway";

import type { PreparedEmail } from "./service";

mock.module("server-only", () => ({}));

const getEmailGatewaySettings = mock(async () => ({ id: "default", timezone: "UTC" }));
const getFirstGatewayRoute = mock();
const getGatewayRouteByPriority = mock();
const getNextGatewayRouteAfter = mock();
mock.module("@/data/email-gateway", () => ({
  getEmailGatewaySettings,
  getFirstGatewayRoute,
  getGatewayRouteByPriority,
  getNextGatewayRouteAfter,
}));

const reserveGatewayQuota = mock();
const confirmGatewayQuota = mock(async () => {});
const releaseGatewayQuota = mock(async () => {});
mock.module("@/data/email-gateway-usage", () => ({
  reserveGatewayQuota,
  confirmGatewayQuota,
  releaseGatewayQuota,
}));

const prepareTemplateEmail = mock();
const recordDeliveryFailure = mock(async () => {});
const recordPreparationFailure = mock(async () => {});
const sendPreparedWithRoute = mock();
mock.module("./service", () => ({
  prepareTemplateEmail,
  recordDeliveryFailure,
  recordPreparationFailure,
  sendPreparedWithRoute,
  isTaskFatalError: (code: string) => code === "SCENARIO_DISABLED",
  isAccountNonRetryableError: (code: string) => code === "SMTP_AUTH_FAILED",
}));

const { sendTemplateEmailAttempt, sendTemplateEmail } = await import("./gateway-sender");

function route(priority: number, overrides: Partial<EmailGatewayRouteConnection> = {}) {
  return {
    id: `route-${priority}`,
    gatewayId: "default",
    providerId: `p${priority}`,
    providerName: `Provider ${priority}`,
    providerHost: "smtp.example.com",
    port: 465,
    secure: true,
    username: "u",
    password: "p",
    fromAddress: "noreply@example.com",
    fromName: "App",
    replyTo: null,
    priority,
    dailyLimit: 300,
    maxRetries: 1,
    timezone: "UTC",
    sentToday: 0,
    ...overrides,
  } as EmailGatewayRouteConnection;
}

const input = {
  source: "better_auth" as const,
  sourceId: "event-1",
  scenario: "email_verification" as const,
  recipient: "user@example.com",
  variables: { url: "https://example.com" },
};

const prepared = { input, gatewayId: "default" } as PreparedEmail;

beforeEach(() => {
  getEmailGatewaySettings.mockReset();
  getEmailGatewaySettings.mockResolvedValue({ id: "default", timezone: "UTC" });
  getFirstGatewayRoute.mockReset();
  getGatewayRouteByPriority.mockReset();
  getGatewayRouteByPriority.mockResolvedValue(null);
  getNextGatewayRouteAfter.mockReset();
  getNextGatewayRouteAfter.mockResolvedValue(null);
  reserveGatewayQuota.mockReset();
  reserveGatewayQuota.mockResolvedValue("reservation-1");
  confirmGatewayQuota.mockReset();
  releaseGatewayQuota.mockReset();
  prepareTemplateEmail.mockReset();
  prepareTemplateEmail.mockResolvedValue({ ok: true, prepared });
  sendPreparedWithRoute.mockReset();
  recordDeliveryFailure.mockReset();
  recordPreparationFailure.mockReset();
});

describe("gateway routing", () => {
  it("无路由直接死信 NO_ACTIVE_PROVIDER", async () => {
    getFirstGatewayRoute.mockResolvedValue(null);
    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "dead",
      errorCode: "NO_ACTIVE_PROVIDER",
    });
  });

  it("额度耗尽跳过该账号并切下一档，日志标记 skipped", async () => {
    getFirstGatewayRoute.mockResolvedValue(route(1));
    getNextGatewayRouteAfter.mockResolvedValueOnce(route(2));
    reserveGatewayQuota.mockResolvedValueOnce(null).mockResolvedValueOnce("reservation-2");
    sendPreparedWithRoute.mockResolvedValue({ ok: true, messageId: "mid" });

    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "sent",
      priority: 2,
      messageId: "mid",
    });
    expect(recordDeliveryFailure).toHaveBeenCalledWith(
      prepared,
      expect.objectContaining({ priority: 1 }),
      "DAILY_QUOTA_EXHAUSTED",
    );
    expect(confirmGatewayQuota).toHaveBeenCalledWith("reservation-2");
  });

  it("首条路由凭据损坏时跳过并切换下一优先级", async () => {
    getFirstGatewayRoute.mockRejectedValueOnce(new Error("EMAIL_CREDENTIAL_DECRYPT_FAILED"));
    getNextGatewayRouteAfter.mockResolvedValueOnce(route(2));
    sendPreparedWithRoute.mockResolvedValue({ ok: true, messageId: "mid" });

    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "sent",
      priority: 2,
      messageId: "mid",
    });
    expect(getNextGatewayRouteAfter).toHaveBeenCalledWith(0);
  });

  it("游标账号凭据损坏时从下一优先级继续", async () => {
    getGatewayRouteByPriority.mockRejectedValueOnce(new Error("EMAIL_CREDENTIAL_DECRYPT_FAILED"));
    getNextGatewayRouteAfter.mockResolvedValueOnce(route(4));
    sendPreparedWithRoute.mockResolvedValue({ ok: true, messageId: "mid" });

    expect(await sendTemplateEmailAttempt(input, { priority: 3, attemptsOnRoute: 1 })).toEqual({
      status: "sent",
      priority: 4,
      messageId: "mid",
    });
  });

  it("SMTP 已接受但额度确认失败仍返回 sent（不重复投递）", async () => {
    getFirstGatewayRoute.mockResolvedValue(route(1));
    sendPreparedWithRoute.mockResolvedValue({ ok: true, messageId: "mid" });
    confirmGatewayQuota.mockRejectedValueOnce(new Error("db down"));

    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "sent",
      priority: 1,
      messageId: "mid",
    });
    expect(releaseGatewayQuota).not.toHaveBeenCalled();
  });

  it("全部额度耗尽且无下一档：死信 ALL_ROUTES_EXHAUSTED", async () => {
    getFirstGatewayRoute.mockResolvedValue(route(1));
    reserveGatewayQuota.mockResolvedValue(null);
    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "dead",
      errorCode: "ALL_ROUTES_EXHAUSTED",
    });
    expect(sendPreparedWithRoute).not.toHaveBeenCalled();
  });

  it("发送成功确认额度并返回 sent", async () => {
    getFirstGatewayRoute.mockResolvedValue(route(1));
    sendPreparedWithRoute.mockResolvedValue({ ok: true, messageId: "mid" });
    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "sent",
      priority: 1,
      messageId: "mid",
    });
    expect(confirmGatewayQuota).toHaveBeenCalledWith("reservation-1");
  });

  it("可重试失败释放额度并保持同账号游标", async () => {
    getFirstGatewayRoute.mockResolvedValue(route(1));
    sendPreparedWithRoute.mockResolvedValue({ ok: false, errorCode: "SMTP_SEND_FAILED" });
    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "retry",
      errorCode: "SMTP_SEND_FAILED",
      priority: 1,
      attemptNo: 1,
    });
    expect(releaseGatewayQuota).toHaveBeenCalledWith("reservation-1");
    expect(getNextGatewayRouteAfter).not.toHaveBeenCalled();
  });

  it("账号级不可重试错误立即切下一档", async () => {
    getFirstGatewayRoute.mockResolvedValue(route(1));
    getNextGatewayRouteAfter.mockResolvedValueOnce(route(2));
    sendPreparedWithRoute.mockResolvedValue({ ok: false, errorCode: "SMTP_AUTH_FAILED" });
    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "advance",
      errorCode: "SMTP_AUTH_FAILED",
      fromPriority: 1,
      nextPriority: 2,
    });
  });

  it("任务级致命错误直接死信", async () => {
    getFirstGatewayRoute.mockResolvedValue(route(1));
    sendPreparedWithRoute.mockResolvedValue({ ok: false, errorCode: "SCENARIO_DISABLED" });
    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "dead",
      errorCode: "SCENARIO_DISABLED",
    });
    expect(getNextGatewayRouteAfter).not.toHaveBeenCalled();
  });

  it("最后一个账号失败后死信", async () => {
    getFirstGatewayRoute.mockResolvedValue(route(1));
    sendPreparedWithRoute.mockResolvedValue({ ok: false, errorCode: "SMTP_SEND_FAILED" });
    expect(await sendTemplateEmailAttempt(input, { attemptsOnRoute: 1 })).toEqual({
      status: "dead",
      errorCode: "SMTP_SEND_FAILED",
    });
  });

  it("渲染失败记录准备失败并死信", async () => {
    prepareTemplateEmail.mockResolvedValue({
      ok: false,
      errorCode: "TEMPLATE_NOT_FOUND",
      deliveryId: "event-1",
      recipientHash: "hmac",
    });
    expect(await sendTemplateEmailAttempt(input)).toEqual({
      status: "dead",
      errorCode: "TEMPLATE_NOT_FOUND",
    });
    expect(recordPreparationFailure).toHaveBeenCalledWith(input, {
      deliveryId: "event-1",
      recipientHash: "hmac",
      errorCode: "TEMPLATE_NOT_FOUND",
    });
  });
});

describe("direct send loop", () => {
  it("同账号重试后成功返回 ok", async () => {
    getFirstGatewayRoute.mockResolvedValue(route(1));
    getGatewayRouteByPriority.mockResolvedValue(route(1));
    sendPreparedWithRoute
      .mockResolvedValueOnce({ ok: false, errorCode: "SMTP_SEND_FAILED" })
      .mockResolvedValueOnce({ ok: true, messageId: "mid" });

    expect(await sendTemplateEmail(input)).toEqual({ ok: true, messageId: "mid" });
    expect(sendPreparedWithRoute).toHaveBeenCalledTimes(2);
  });

  it("渲染失败返回错误码", async () => {
    prepareTemplateEmail.mockResolvedValue({
      ok: false,
      errorCode: "SCENARIO_DISABLED",
      deliveryId: "event-1",
      recipientHash: "hmac",
    });
    expect(await sendTemplateEmail(input)).toEqual({
      ok: false,
      errorCode: "SCENARIO_DISABLED",
    });
  });
});
