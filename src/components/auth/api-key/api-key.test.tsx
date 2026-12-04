/// <reference lib="dom" />
import { afterEach, describe, expect, it, mock } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { createRoot } from "react-dom/client";
const localizationStub = new Proxy({}, { get: (_t, p) => String(p) });
mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ authClient: {}, localization: localizationStub }),
  useAuthPlugin: () => ({ localization: localizationStub }),
}));
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (value: Date | number, options?: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("en-US", options).format(value),
    formatNumber: (value: number | bigint, options?: Intl.NumberFormatOptions) =>
      new Intl.NumberFormat("en-US", options).format(value),
    formatRelativeTime: (date: Date | number) => new Date(date).toISOString(),
  }),
}));
import { ApiKey } from "./api-key";
const apiKey = {
  id: "k1",
  name: "CI",
  start: "otb_ab",
  prefix: "otb_",
  configId: "default",
  referenceId: "u1",
  key: "hashed",
  enabled: true,
  expiresAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  permissions: null,
  metadata: null,
  remaining: null,
  refillInterval: null,
  refillAmount: null,
  lastRefillAt: null,
  rateLimitEnabled: false,
  rateLimitTimeWindow: null,
  rateLimitMax: null,
  requestCount: null,
  lastRequest: null,
} as never;
afterEach(() => {
  document.body.innerHTML = "";
});
describe("ApiKey（单行）", () => {
  it("渲染 Key 名称与启动字符", () => {
    const qc = new QueryClient();
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <ApiKey apiKey={apiKey} />
        </QueryClientProvider>,
      );
    });
    expect(c.textContent).toContain("CI");
    act(() => {
      root.unmount();
    });
  });
});

describe("ApiKey（过期时间展示分支）", () => {
  it("expiresAt 有值 → 渲染到期时间；无值 → 永不过期文案", () => {
    const qc = new QueryClient();
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <ApiKey apiKey={{ ...apiKey, expiresAt: new Date("2026-12-31T00:00:00Z") } as never} />
        </QueryClientProvider>,
      );
    });
    expect(c.textContent).not.toContain("neverExpires");
    // 复用同一 root 渲染无值分支（避免 unmount 后再 render 报错）
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <ApiKey apiKey={apiKey} />
        </QueryClientProvider>,
      );
    });
    expect(c.textContent).toContain("neverExpires");
    act(() => {
      root.unmount();
    });
  });
});

describe("ApiKey（操作按钮接线）", () => {
  it("编辑/删除按钮 onClick 触发对应对话框开关（经 __reactProps 直调）", () => {
    const qc = new QueryClient();
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <ApiKey apiKey={apiKey} />
        </QueryClientProvider>,
      );
    });
    const invoke = (btn: Element) => {
      const pk = Object.keys(btn).find((k) => k.startsWith("__reactProps"));
      const props = (btn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
      (props.onClick as () => void)?.();
    };
    const editBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("editApiKey"),
    );
    expect(editBtn).toBeDefined();
    act(() => {
      invoke(editBtn!);
    });
    // 打开编辑对话框 → 其名称输入框出现
    expect(document.body.querySelector("#api-key-name-k1")).not.toBeNull();

    const deleteBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.getAttribute("aria-label")?.includes("deleteApiKey"),
    );
    expect(deleteBtn).toBeDefined();
    act(() => {
      invoke(deleteBtn!);
    });
    // 打开删除对话框 → 预览输入出现
    expect(document.body.querySelector("#delete-api-key-preview-k1")).not.toBeNull();
    act(() => {
      root.unmount();
    });
  });
});
