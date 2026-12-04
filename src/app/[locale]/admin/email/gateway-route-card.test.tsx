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

import { GatewayRouteList, type RouteDraft } from "./gateway-route-card";
import type { EmailContent } from "./smtp-fields";

const content = new Proxy({}, { get: (_target, key) => String(key) }) as EmailContent;

const drafts: RouteDraft[] = [
  {
    providerId: "p1",
    providerName: "Aliyun Mail",
    providerHost: "smtp.example.com",
    selected: true,
    priority: 1,
    dailyLimit: 300,
    maxRetries: 2,
    sentToday: 5,
  },
  {
    providerId: "p2",
    providerName: "Tencent SES",
    providerHost: "smtp.tencent.com",
    selected: false,
    priority: 2,
    dailyLimit: 300,
    maxRetries: 2,
    sentToday: 0,
  },
];

afterEach(() => {
  document.body.innerHTML = "";
});

async function renderList(patch = mock(() => {})) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(
      React.createElement(GatewayRouteList, {
        drafts,
        content,
        priorityConflict: false,
        patch,
      }),
    );
  });
  return {
    container,
    patch,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

describe("GatewayRouteList", () => {
  it("渲染账号名、接入状态与当日用量", async () => {
    const { container, unmount } = await renderList();
    expect(container.textContent).toContain("Aliyun Mail");
    expect(container.textContent).toContain("Tencent SES");
    expect(container.textContent).toContain("gatewaySentToday");
    expect(container.textContent).toContain("gatewayNotSelected");
    await unmount();
  });

  it("修改优先级回传 patch(providerId, next)", async () => {
    const { container, patch, unmount } = await renderList();
    const input = container.querySelector<HTMLInputElement>("#priority-p1");
    expect(input).not.toBeNull();
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setValue?.call(input, "7");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(patch).toHaveBeenCalledWith("p1", { priority: 7 });
    await unmount();
  });

  it("未接入账号不渲染路由参数", async () => {
    const { container, unmount } = await renderList();
    expect(container.querySelector("#priority-p2")).toBeNull();
    await unmount();
  });
});
