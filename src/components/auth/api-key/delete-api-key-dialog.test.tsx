/// <reference lib="dom" />
import { afterEach, describe, expect, it, mock } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import { createRoot } from "react-dom/client";
const localizationStub = new Proxy({}, { get: (_t, p) => String(p) });
const deleteMutate = mock(() => {});
mock.module("@better-auth-ui/react", () => ({
  useAuth: () => ({ authClient: {}, localization: localizationStub }),
  useAuthPlugin: () => ({ localization: localizationStub }),
}));
// 子路径模块独立 mock：组件经 useDeleteApiKey（真实实现会走 react-query
// mutation → authClient.apiKey.delete）——mock 缺失时错误被 mutate 静默吞掉
mock.module("@better-auth-ui/react/plugins/api-key", () => ({
  // 建模 react-query 语义：mutate(vars) 成功后触发 hook 配置的 onSuccess
  useDeleteApiKey: (_client: unknown, options?: { onSuccess?: () => void }) => ({
    mutate: (vars: { keyId: string; configId?: string }) => {
      deleteMutate(vars);
      options?.onSuccess?.();
    },
    isPending: false,
  }),
}));
mock.module("@/components/ui/spinner", () => ({ Spinner: () => null }));
import { DeleteApiKeyDialog } from "./delete-api-key-dialog";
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
  deleteMutate.mockClear();
});
describe("DeleteApiKeyDialog（#135 删除确认）", () => {
  it("关闭态挂载不崩溃；打开渲染确认交互（otb 预览）", () => {
    const qc = new QueryClient();
    const onOpenChange = mock(() => {});
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <DeleteApiKeyDialog open={false} onOpenChange={onOpenChange} apiKey={apiKey} />
        </QueryClientProvider>,
      );
    });
    expect(document.body.contains(c)).toBe(true);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <DeleteApiKeyDialog open onOpenChange={onOpenChange} apiKey={apiKey} />
        </QueryClientProvider>,
      );
    });
    // Radix Portal：内容渲染于 document.body
    const buttons = Array.from(document.body.querySelectorAll("button"));
    expect(buttons.length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toBe("");
    act(() => {
      root.unmount();
    });
  });

  it("点击删除 → mutate({ keyId }) 且 onSuccess 关闭对话框", () => {
    const qc = new QueryClient();
    const onOpenChange = mock(() => {});
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <DeleteApiKeyDialog open onOpenChange={onOpenChange} apiKey={apiKey} />
        </QueryClientProvider>,
      );
    });
    // happy-dom 对 portal 内 React 19 委托事件不稳定（portal 容器在 root
    // 容器之外）——经 __reactProps 直调 onClick 断言处理器行为本身
    const deleteBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("deleteApiKey"),
    );
    expect(deleteBtn).toBeDefined();
    const propsKey = Object.keys(deleteBtn!).find((k) => k.startsWith("__reactProps"));
    const reactProps = (deleteBtn as unknown as Record<string, { onClick?: () => void }>)?.[propsKey as string];
    act(() => {
      reactProps?.onClick?.();
    });
    expect(deleteMutate).toHaveBeenCalledWith({ keyId: "k1" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    act(() => {
      root.unmount();
    });
  });

  it("组织作用域删除携带 configId=organization", () => {
    const qc = new QueryClient();
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <DeleteApiKeyDialog open onOpenChange={() => {}} apiKey={apiKey} organizationId="org1" />
        </QueryClientProvider>,
      );
    });
    const deleteBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("deleteApiKey"),
    );
    const propsKey = Object.keys(deleteBtn!).find((k) => k.startsWith("__reactProps"));
    const reactProps = (deleteBtn as unknown as Record<string, { onClick?: () => void }>)?.[propsKey as string];
    act(() => {
      reactProps?.onClick?.();
    });
    expect(deleteMutate).toHaveBeenCalledWith({ keyId: "k1", configId: "organization" });
    act(() => {
      root.unmount();
    });
  });
});
