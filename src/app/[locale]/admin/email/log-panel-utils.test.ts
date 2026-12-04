import { describe, expect, it, mock } from "bun:test";

const toastSuccess = mock();
const toastError = mock();
mock.module("sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

const { copyText, errorHint, shortMessageId, statusClassName, statusLabel } = await import("./log-panel-utils");
import type { LogRow } from "./log-panel-utils";
import type { EmailContent } from "./smtp-fields";

const content = new Proxy({}, { get: (_target, key) => String(key) }) as EmailContent;

function row(overrides: Partial<LogRow> = {}): LogRow {
  return {
    id: "log-1",
    scenario: "email_verification",
    source: "better_auth",
    status: "pending",
    attempts: 0,
    errorCode: null,
    providerId: null,
    providerName: null,
    messageId: null,
    recipient: null,
    createdAt: "2026-08-13T10:00:00.000Z",
    sentAt: null,
    availableAt: null,
    ...overrides,
  };
}

describe("log-panel-utils", () => {
  it("区分排队与重试文案", () => {
    expect(statusLabel(content, row())).toBe("statusQueued");
    expect(statusLabel(content, row({ attempts: 2 }))).toBe("statusRetrying");
    expect(statusLabel(content, row({ status: "failed" }))).toBe("statusFailed");
    expect(statusLabel(content, row({ status: "dead" }))).toBe("statusDead");
  });

  it("按状态与重试次数给出徽标样式", () => {
    expect(statusClassName(row({ status: "accepted" }))).toBe("bg-info/10 text-info");
    expect(statusClassName(row({ attempts: 1 }))).toBe("bg-warning/10 text-warning");
    expect(statusClassName(row({ status: "dead" }))).toBe("bg-destructive/10 text-destructive");
  });

  it("错误码只命中白名单，未知码回退通用解释", () => {
    expect(errorHint(content, null)).toBeNull();
    expect(errorHint(content, "SMTP_AUTH_FAILED")).toBe("errorSmtpAuth");
    expect(errorHint(content, "SMTP_TIMEOUT")).toBe("errorUnknown");
  });

  it("Message-ID 截断保持可辨识", () => {
    expect(shortMessageId(null)).toBe("—");
    expect(shortMessageId("short@example.com")).toBe("short@example.com");
    expect(shortMessageId("<0123456789abcdefghijklmnopqrstuvwxyz@example.com>")).toBe("<0123456789abc…ample.com>");
  });
});

describe("log-panel-utils 复制与样式分支", () => {
  it("剪贴板成功/失败分别提示", async () => {
    const writeText = mock(async () => {});
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    await copyText("value", "ok", "fail");
    expect(writeText).toHaveBeenCalledWith("value");
    expect(toastSuccess).toHaveBeenCalledWith("ok");

    writeText.mockRejectedValueOnce(new Error("denied"));
    await copyText("value", "ok", "fail");
    expect(toastError).toHaveBeenCalledWith("fail");
  });

  it("处理中/失败/重试样式分支", () => {
    expect(statusClassName(row({ status: "processing" }))).toBe("bg-info/10 text-info");
    expect(statusClassName(row())).toBe("bg-muted/10 text-muted-foreground");
    expect(statusClassName(row({ attempts: 1 }))).toBe("bg-warning/10 text-warning");
  });
});
