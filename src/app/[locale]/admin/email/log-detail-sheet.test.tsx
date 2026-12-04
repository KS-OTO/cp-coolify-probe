import React, { act } from "react";

import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { makeAttempt, registerDomCleanup, renderIntoBody } from "./test-utils";

registerDomCleanup();

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({ formatDate: (value: Date) => value.toISOString() }),
}));

const attempts = mock(async () => ({ ok: true, data: [] as unknown[] }));
mock.module("@/actions/email", () => ({ adminGetEmailDeliveryTimeline: attempts }));

const { LogDetailSheet } = await import("./log-detail-sheet");
const content = new Proxy({}, { get: (_target, key) => String(key) }) as import("./smtp-fields").EmailContent;

beforeEach(() => {
  attempts.mockReset();
  attempts.mockResolvedValue({ ok: true, data: [] });
});

afterEach(() => {
  document.body.innerHTML = "";
});

const baseLog = {
  id: "log-1",
  sourceId: "event-1",
  scenario: "email_verification" as const,
  source: "better_auth",
  attempts: 2,
  recipient: "user@example.com",
  createdAt: "2026-08-13T10:00:00.000Z",
  availableAt: null,
};

function renderSheet(selected: Record<string, unknown>, onGoToProviders = mock(() => {})) {
  return renderIntoBody(
    React.createElement(LogDetailSheet, {
      content,
      selected,
      onClose: () => {},
      onGoToProviders,
    }),
  ).then((rendered) => ({ ...rendered, onGoToProviders }));
}

describe("LogDetailSheet", () => {
  it("按账号接力渲染时间线并展示失败引导", async () => {
    attempts.mockResolvedValue({
      ok: true,
      data: [
        makeAttempt("a1", "Aliyun Mail", {
          status: "failed",
          errorCode: "SMTP_AUTH_FAILED",
          attemptNo: 2,
          durationMs: 120,
          createdAt: "2026-08-13T10:00:01.000Z",
        }),
        makeAttempt("a2", "Tencent SES", {
          priority: 2,
          durationMs: 80,
          createdAt: "2026-08-13T10:00:02.000Z",
        }),
      ],
    });
    const { onGoToProviders, unmount } = await renderSheet({
      ...baseLog,
      status: "failed",
      errorCode: "SMTP_AUTH_FAILED",
      providerId: "p1",
      providerName: "Aliyun Mail",
      messageId: null,
      sentAt: null,
    });

    expect(document.body.textContent).toContain("errorSmtpAuth");
    expect(document.body.textContent).toContain("Aliyun Mail");
    expect(document.body.textContent).toContain("Tencent SES");
    expect(document.body.textContent).toContain("statusFailed");
    expect(document.body.textContent).toContain("statusAccepted");
    expect(document.body.textContent).toContain("SMTP_AUTH_FAILED");
    expect(attempts).toHaveBeenCalledWith({ source: "better_auth", sourceId: "event-1" });
    const goToProviders = [...document.querySelectorAll("button")].find(
      (button) => button.textContent === "goToProviders",
    );
    expect(goToProviders).not.toBeUndefined();
    act(() => goToProviders?.click());
    expect(onGoToProviders).toHaveBeenCalled();
    await unmount();
  });
});

describe("LogDetailSheet 重试与复制", () => {
  it("无尝试记录时展示空态，复制按钮写入剪贴板", async () => {
    const writeText = mock(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText },
    });
    const { unmount } = await renderSheet({
      ...baseLog,
      id: "log-2",
      status: "pending",
      errorCode: null,
      providerId: "p1",
      providerName: "Aliyun Mail",
      messageId: "<msg@example.com>",
      sentAt: null,
      availableAt: "2026-08-13T10:05:00.000Z",
    });
    expect(document.body.textContent).toContain("timelineNoAttempts");
    const copyButtons = [...document.querySelectorAll('button[aria-label="copy"]')];
    expect(copyButtons.length).toBe(3);
    for (const button of copyButtons) {
      await act(async () => {
        button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    }
    expect(writeText).toHaveBeenCalledTimes(3);
    await unmount();
  });
});

describe("LogDetailSheet 空值与关闭", () => {
  it("accepted 提示、空指纹/Message-ID 占位，Esc 关闭", async () => {
    const onClose = mock(() => {});
    const { unmount } = await renderIntoBody(
      React.createElement(LogDetailSheet, {
        content,
        selected: {
          ...baseLog,
          id: "log-3",
          status: "accepted" as const,
          errorCode: null,
          providerId: "p1",
          providerName: "Aliyun Mail",
          messageId: null,
          recipient: null,
          sentAt: "2026-08-13T10:00:01.000Z",
        },
        onClose,
        onGoToProviders: () => {},
      }),
    );
    expect(document.body.textContent).toContain("acceptedNotDelivered");
    expect(document.body.textContent).toContain("—");
    act(() => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalled();
    await unmount();
  });
});
