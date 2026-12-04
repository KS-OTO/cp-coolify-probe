import { beforeEach, describe, expect, it, mock } from "bun:test";

mock.module("server-only", () => ({}));

const claimAuthEmailEvent = mock();
const failAuthEmailEvent = mock(async () => {});
const markAuthEmailEventSent = mock(async () => {});
const rescheduleAuthEmailEvent = mock(async () => {});
mock.module("@/data/email", () => ({
  claimAuthEmailEvent,
  failAuthEmailEvent,
  markAuthEmailEventSent,
  rescheduleAuthEmailEvent,
}));

const decryptEmailSecret = mock();
mock.module("./crypto", () => ({ decryptEmailSecret }));

const sendTemplateEmailAttempt = mock();
mock.module("./gateway-sender", () => ({
  sendTemplateEmailAttempt,
  MAX_TOTAL_DELIVERY_ATTEMPTS: 600,
}));

const event = {
  id: "event-1",
  source: "better_auth",
  scenario: "email_verification",
  recipientEncrypted: "encrypted-recipient",
  locale: "en",
  variablesEncrypted: "encrypted-variables",
  attempts: 2,
  routeAttempts: 1,
  currentPriority: 3,
} as const;

const now = new Date("2026-08-13T00:00:00Z");

beforeEach(() => {
  claimAuthEmailEvent.mockReset();
  failAuthEmailEvent.mockReset();
  markAuthEmailEventSent.mockReset();
  rescheduleAuthEmailEvent.mockReset();
  decryptEmailSecret.mockReset();
  sendTemplateEmailAttempt.mockReset();
});

function decryptToValidInput() {
  decryptEmailSecret
    .mockResolvedValueOnce("user@example.com")
    .mockResolvedValueOnce(JSON.stringify({ url: "https://example.com/verify" }));
}

describe("auth email outbox worker", () => {
  it("无待处理事件时返回 idle", async () => {
    claimAuthEmailEvent.mockResolvedValue(null);
    const { processNextAuthEmailEvent } = await import("./worker");
    expect(await processNextAuthEmailEvent()).toBe("idle");
  });

  it("解密后按持久化路由游标发送并标记事件完成", async () => {
    claimAuthEmailEvent.mockResolvedValue(event);
    decryptToValidInput();
    sendTemplateEmailAttempt.mockResolvedValue({ status: "sent", priority: 3, messageId: "mid" });
    const { processNextAuthEmailEvent } = await import("./worker");
    expect(await processNextAuthEmailEvent({ now })).toBe("sent");
    expect(sendTemplateEmailAttempt).toHaveBeenCalledWith(
      {
        source: "better_auth",
        sourceId: "event-1",
        scenario: "email_verification",
        recipient: "user@example.com",
        locale: "en",
        variables: { url: "https://example.com/verify" },
      },
      { priority: 3, attemptsOnRoute: 1, now },
    );
    expect(decryptEmailSecret).toHaveBeenNthCalledWith(1, "encrypted-recipient", "auth-email-event:event-1:recipient");
    expect(decryptEmailSecret).toHaveBeenNthCalledWith(2, "encrypted-variables", "auth-email-event:event-1:variables");
    expect(markAuthEmailEventSent).toHaveBeenCalledWith("event-1", now);
  });

  it("同账号重试时按总尝试次数指数退避并保留路由游标", async () => {
    claimAuthEmailEvent.mockResolvedValue(event);
    decryptToValidInput();
    sendTemplateEmailAttempt.mockResolvedValue({
      status: "retry",
      errorCode: "SMTP_SEND_FAILED",
      priority: 3,
      attemptNo: 2,
    });
    const { processNextAuthEmailEvent } = await import("./worker");
    expect(
      await processNextAuthEmailEvent({
        now,
        baseRetryMs: 1_000,
        maxRetryMs: 60_000,
        maxAttempts: 5,
      }),
    ).toBe("rescheduled");
    expect(rescheduleAuthEmailEvent).toHaveBeenCalledWith({
      id: "event-1",
      errorCode: "SMTP_SEND_FAILED",
      attempts: 2,
      maxAttempts: 5,
      availableAt: new Date("2026-08-13T00:00:02Z"),
      routing: { priority: 3, routeAttempts: 2 },
    });
  });

  it("切换下一优先级时立即重排且重置本账号尝试次数", async () => {
    claimAuthEmailEvent.mockResolvedValue(event);
    decryptToValidInput();
    sendTemplateEmailAttempt.mockResolvedValue({
      status: "advance",
      errorCode: "SMTP_SEND_FAILED",
      fromPriority: 3,
      nextPriority: 7,
    });
    const { processNextAuthEmailEvent } = await import("./worker");
    expect(await processNextAuthEmailEvent({ now })).toBe("rescheduled");
    expect(rescheduleAuthEmailEvent).toHaveBeenCalledWith({
      id: "event-1",
      errorCode: "SMTP_SEND_FAILED",
      attempts: 2,
      maxAttempts: 600,
      availableAt: now,
      routing: { priority: 7, routeAttempts: 0 },
    });
  });

  it("终态失败直接死信", async () => {
    claimAuthEmailEvent.mockResolvedValue(event);
    decryptToValidInput();
    sendTemplateEmailAttempt.mockResolvedValue({
      status: "dead",
      errorCode: "SCENARIO_DISABLED",
    });
    const { processNextAuthEmailEvent } = await import("./worker");

    expect(await processNextAuthEmailEvent({ now })).toBe("dead");
    expect(failAuthEmailEvent).toHaveBeenCalledWith("event-1", "SCENARIO_DISABLED");
    expect(rescheduleAuthEmailEvent).not.toHaveBeenCalled();
  });

  it("调度器抛出异常时使用稳定错误码重排，不遗留 processing 事件", async () => {
    claimAuthEmailEvent.mockResolvedValue(event);
    decryptToValidInput();
    sendTemplateEmailAttempt.mockRejectedValue(new Error("database connection contains sensitive detail"));
    const { processNextAuthEmailEvent } = await import("./worker");

    expect(
      await processNextAuthEmailEvent({
        now,
        baseRetryMs: 1_000,
        maxRetryMs: 60_000,
        maxAttempts: 5,
      }),
    ).toBe("rescheduled");
    expect(rescheduleAuthEmailEvent).toHaveBeenCalledWith({
      id: "event-1",
      errorCode: "EMAIL_OPERATION_FAILED",
      attempts: 2,
      maxAttempts: 5,
      availableAt: new Date("2026-08-13T00:00:02Z"),
      routing: { priority: 3, routeAttempts: 1 },
    });
  });

  it("无法解密事件时死信且不投递", async () => {
    claimAuthEmailEvent.mockResolvedValue(event);
    decryptEmailSecret.mockRejectedValue(new Error("bad payload"));
    const { processNextAuthEmailEvent } = await import("./worker");
    expect(await processNextAuthEmailEvent()).toBe("dead");
    expect(failAuthEmailEvent).toHaveBeenCalledWith("event-1", "INVALID_EVENT_PAYLOAD");
    expect(sendTemplateEmailAttempt).not.toHaveBeenCalled();
  });
});
