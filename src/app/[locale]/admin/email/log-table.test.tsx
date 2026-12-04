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

const { LogTable } = await import("./log-table");
const content = new Proxy({}, { get: (_target, key) => String(key) }) as import("./smtp-fields").EmailContent;

afterEach(() => {
  document.body.innerHTML = "";
});

describe("LogTable", () => {
  it("渲染统一日志列，详情按钮回传选中行", async () => {
    const onSelect = mock(() => {});
    const log = {
      id: "log-1",
      scenario: "email_verification" as const,
      source: "better_auth",
      status: "accepted" as const,
      attempts: 1,
      errorCode: null,
      providerId: "p1",
      providerName: "Aliyun Mail",
      messageId: "<msg@example.com>",
      recipient: "user@example.com",
      createdAt: "2026-08-13T10:00:00.000Z",
      sentAt: "2026-08-13T10:00:01.000Z",
      availableAt: null,
    };
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(LogTable, {
          content,
          logs: [log],
          onSelect,
        }),
      );
    });
    expect(container.textContent).toContain("colRecipient");
    expect(container.textContent).toContain("user@example.com");
    expect(container.textContent).toContain("Aliyun Mail");
    expect(container.textContent).toContain("statusAccepted");
    const detail = [...container.querySelectorAll("button")].find((button) => button.textContent === "detail");
    expect(detail).not.toBeUndefined();
    act(() => detail?.click());
    expect(onSelect).toHaveBeenCalledWith(log);
    const row = container.querySelector("tbody tr");
    act(() => row?.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    expect(onSelect).toHaveBeenCalledTimes(2);
    await act(async () => root.unmount());
    container.remove();
  });
});
