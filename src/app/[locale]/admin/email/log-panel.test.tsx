/// <reference lib="dom" />

import { afterEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // 已在其他测试注册
}
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({ formatDate: (value: Date) => value.toISOString() }),
}));
const listLogs = mock(async () => ({ ok: true, data: { items: [], total: 0 } }));
mock.module("@/actions/email", () => ({
  adminListEmailDeliveryLogs: listLogs,
  adminGetEmailDeliveryTimeline: mock(async () => ({ ok: true, data: [] })),
}));

const { LogPanel } = await import("./log-panel");

const content = new Proxy({}, { get: (_target, key) => String(key) }) as import("./smtp-fields").EmailContent;

afterEach(() => {
  document.body.innerHTML = "";
});

describe("LogPanel", () => {
  it("渲染统一日志列、收件指纹与详情入口", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(LogPanel, {
          content,
          initialTotal: 1,
          initialLogs: [
            {
              id: "log-1",
              scenario: "email_verification",
              source: "better_auth",
              status: "accepted",
              attempts: 1,
              errorCode: null,
              providerId: "p1",
              providerName: "Aliyun Mail",
              messageId: "<msg@example.com>",
              recipient: "user@example.com",
              createdAt: "2026-08-13T10:00:00.000Z",
              sentAt: "2026-08-13T10:00:01.000Z",
              availableAt: null,
            },
          ],
          scenarios: [],
          providers: [{ id: "p1", name: "Aliyun Mail" }],
          onGoToProviders: mock(() => {}),
        }),
      );
    });
    expect(container.textContent).toContain("colRecipient");
    expect(container.textContent).toContain("user@example.com");
    expect(container.textContent).toContain("statusAccepted");
    expect(container.textContent).toContain("detail");
    await act(async () => root.unmount());
    container.remove();
  });
});

describe("LogPanel 分页与刷新", () => {
  it("分页/刷新回传筛选页码，详情抽屉可打开", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(LogPanel, {
          content,
          initialTotal: 40,
          initialLogs: [
            {
              id: "log-1",
              scenario: "email_verification",
              source: "better_auth",
              status: "failed",
              attempts: 1,
              errorCode: "SMTP_TIMEOUT",
              providerId: null,
              providerName: null,
              messageId: null,
              recipient: "user@example.com",
              createdAt: "2026-08-13T10:00:00.000Z",
              sentAt: null,
              availableAt: null,
            },
          ],
          scenarios: [],
          providers: [],
          onGoToProviders: mock(() => {}),
        }),
      );
    });
    const byText = (text: string) =>
      [...container.querySelectorAll("button")].find((button) => button.textContent === text);
    await act(async () => byText("detail")?.click());
    expect(document.body.textContent).toContain("logDetailTitle");
    await act(async () => byText("nextPage")?.click());
    expect(listLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 }));
    await act(async () => byText("prevPage")?.click());
    expect(listLogs).toHaveBeenLastCalledWith(expect.objectContaining({ page: 1 }));
    await act(async () => byText("refresh")?.click());
    expect(listLogs).toHaveBeenCalled();
    await act(async () => root.unmount());
    container.remove();
  });
});
