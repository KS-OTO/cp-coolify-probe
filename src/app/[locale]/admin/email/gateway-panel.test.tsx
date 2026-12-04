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

mock.module("next-intlayer", () => ({
  useIntlayer: () => new Proxy({}, { get: (_target, key) => String(key) }),
}));

const adminGetEmailGateway = mock(async () => ({
  ok: true,
  data: { timezone: "Asia/Shanghai", routes: [] as unknown[] },
}));
const adminSaveEmailGateway = mock(async () => ({ ok: true, data: { saved: true } }));
mock.module("@/actions/email-gateway-actions", () => ({ adminGetEmailGateway, adminSaveEmailGateway }));

const { GatewayPanel } = await import("./gateway-panel");

const providers = [
  {
    id: "p1",
    name: "Aliyun",
    host: "smtp.aliyun.com",
    gatewayPriority: null,
  },
  {
    id: "p2",
    name: "Tencent",
    host: "smtp.tencent.com",
    gatewayPriority: null,
  },
] as unknown as import("./email-management-view").ProviderRow[];

afterEach(() => {
  document.body.innerHTML = "";
});

async function renderPanel() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(React.createElement(GatewayPanel, { providers }));
  });
  await act(async () => {});
  return {
    container,
    async unmount() {
      await act(async () => root.unmount());
      container.remove();
    },
  };
}

function setInput(id: string, value: string) {
  const input = document.querySelector(id) as HTMLInputElement | null;
  if (!input) throw new Error(`input not found: ${id}`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

describe("GatewayPanel", () => {
  it("加载已选路由并展示今日用量", async () => {
    adminGetEmailGateway.mockResolvedValue({
      ok: true,
      data: {
        timezone: "Asia/Shanghai",
        routes: [
          {
            providerId: "p1",
            priority: 2,
            dailyLimit: 100,
            maxRetries: 1,
            sentToday: 12,
          },
        ],
      },
    });
    const { container, unmount } = await renderPanel();

    expect(container.textContent).toContain("gatewaySentToday");
    expect(document.querySelector("#priority-p1")).toHaveProperty("value", "2");
    expect(document.querySelector("#limit-p1")).toHaveProperty("value", "100");
    expect(document.querySelector("#retries-p1")).toHaveProperty("value", "1");
    expect(container.textContent).toContain("gatewayNotSelected");

    await unmount();
    adminGetEmailGateway.mockResolvedValue({
      ok: true,
      data: { timezone: "Asia/Shanghai", routes: [] },
    });
  });

  it("优先级重复时阻止保存并提示冲突", async () => {
    const { container, unmount } = await renderPanel();
    const switches = [...document.querySelectorAll("[data-slot='switch']")];
    expect(switches.length).toBe(2);
    await act(async () => (switches[0] as HTMLElement).click());
    await act(async () => (switches[1] as HTMLElement).click());
    setInput("#priority-p1", "1");
    setInput("#priority-p2", "1");
    await act(async () => {});

    const save = [...container.querySelectorAll("button")].find((button) => button.textContent === "gatewaySave");
    expect(save).toHaveProperty("disabled", true);
    expect(container.textContent).toContain("gatewayPriorityConflict");

    await unmount();
  });

  it("无勾选账号时禁止保存并提示至少保留一个", async () => {
    const { container, unmount } = await renderPanel();
    const save = [...container.querySelectorAll("button")].find((button) => button.textContent === "gatewaySave");
    expect(save).toHaveProperty("disabled", true);
    expect(container.textContent).toContain("gatewayNeedRoute");
    await unmount();
  });

  it("切换时区后保存勾选账号", async () => {
    const { container, unmount } = await renderPanel();
    const switches = [...document.querySelectorAll("[data-slot='switch']")];
    await act(async () => (switches[0] as HTMLElement).click());
    const trigger = document.querySelector("#gateway-timezone") as HTMLElement | null;
    await act(async () => trigger?.click());
    const option = [...document.querySelectorAll("[role='option']")].find((node) => node.textContent === "UTC");
    await act(async () => (option as HTMLElement | undefined)?.click());

    const save = [...container.querySelectorAll("button")].find((button) => button.textContent === "gatewaySave");
    await act(async () => save?.click());
    await act(async () => {});

    expect(adminSaveEmailGateway).toHaveBeenCalledWith({
      timezone: "UTC",
      routes: [{ providerId: "p1", priority: 1, dailyLimit: 300, maxRetries: 5 }],
    });
    await unmount();
  });

  it("保存仅提交勾选账号的路由配置", async () => {
    const { container, unmount } = await renderPanel();
    const switches = [...document.querySelectorAll("[data-slot='switch']")];
    await act(async () => (switches[0] as HTMLElement).click());
    setInput("#priority-p1", "5");
    setInput("#limit-p1", "50");
    setInput("#retries-p1", "2");

    const save = [...container.querySelectorAll("button")].find((button) => button.textContent === "gatewaySave");
    await act(async () => save?.click());
    await act(async () => {});

    expect(adminSaveEmailGateway).toHaveBeenCalledWith({
      timezone: "Asia/Shanghai",
      routes: [{ providerId: "p1", priority: 5, dailyLimit: 50, maxRetries: 2 }],
    });
    expect(container.textContent).toContain("gatewaySaved");

    await unmount();
  });
});
