/// <reference lib="dom" />
import { afterEach, describe, expect, it, mock } from "bun:test";
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
import React, { act } from "react";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import * as realAuthUi from "@better-auth-ui/react";
import * as realApiKeyHooks from "@better-auth-ui/react/plugins/api-key";
import { createRoot } from "react-dom/client";
const flatLocalizationStub = new Proxy({}, { get: (_t, p) => String(p) });
const localizationStub = {
  errors: { copyFailed: "复制失败" },
  settings: new Proxy({}, { get: (_t, p) => String(p) }),
};
const copyMock = mock(() => {});
const toastError = mock(() => {});
/** 复制失败注入开关（驱动 onError 分支） */
let failCopy = false;
// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: () => ({ authClient: {}, localization: localizationStub }),
  useAuthPlugin: () => ({ localization: flatLocalizationStub }),
  useCopyToClipboard: (options?: { onError?: (error: unknown) => void }) => ({
    copied: false,
    copy: () => {
      copyMock();
      if (failCopy) options?.onError?.(new Error("clipboard denied"));
    },
    reset: mock(() => {}),
  }),
}));
mock.module("@better-auth-ui/react/plugins/api-key", () => ({
  ...realApiKeyHooks,
}));
mock.module("sonner", () => ({ toast: { success: mock(() => {}), error: toastError } }));
import { NewApiKeyDialog } from "./new-api-key-dialog";
afterEach(() => {
  document.body.innerHTML = "";
  failCopy = false;
  copyMock.mockClear();
  toastError.mockClear();
});
describe("NewApiKeyDialog（一次性明文展示）", () => {
  it("打开态渲染明文输入与复制交互", () => {
    const qc = new QueryClient();
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <NewApiKeyDialog open onOpenChange={() => {}} name="CI" secretKey="fixture-only-not-a-real-key" />
        </QueryClientProvider>,
      );
    });
    // 明文经受控 Input 呈现（value 不入 textContent）
    const secretInput = document.body.querySelector("input");
    expect(secretInput?.value).toBe("fixture-only-not-a-real-key");
    const copyBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.querySelector("svg"));
    act(() => {
      copyBtn?.click();
    });
    expect(copyMock).toHaveBeenCalled();
    act(() => {
      root.unmount();
    });
  });
});

describe("NewApiKeyDialog（复制失败分支）", () => {
  it("copy 抛错 → onError → toast.error 兜底文案", () => {
    failCopy = true;
    const qc = new QueryClient();
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <NewApiKeyDialog open onOpenChange={() => {}} name="CI" secretKey="fixture-only-not-a-real-key" />
        </QueryClientProvider>,
      );
    });
    const copyBtn = Array.from(document.body.querySelectorAll("button")).find((b) => b.querySelector("svg"));
    act(() => {
      copyBtn?.click();
    });
    expect(copyMock).toHaveBeenCalled();
    expect(toastError).toHaveBeenCalledWith("复制失败");
    act(() => {
      root.unmount();
    });
  });
});

describe("NewApiKeyDialog（关闭接线）", () => {
  it("关闭按钮 → handleOpenChange(false) → onOpenChange(false)", () => {
    const qc = new QueryClient();
    const onOpenChange = mock(() => {});
    const c = document.createElement("div");
    document.body.appendChild(c);
    const root = createRoot(c);
    act(() => {
      root.render(
        <QueryClientProvider client={qc}>
          <NewApiKeyDialog open onOpenChange={onOpenChange} name="CI" secretKey="fixture-only-not-a-real-key" />
        </QueryClientProvider>,
      );
    });
    const dismissBtn = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("dismissNewKey"),
    );
    expect(dismissBtn).toBeDefined();
    const pk = Object.keys(dismissBtn!).find((k) => k.startsWith("__reactProps"));
    const props = (dismissBtn as unknown as Record<string, Record<string, unknown>>)[pk ?? ""];
    act(() => {
      (props.onClick as () => void)?.();
    });
    expect(onOpenChange).toHaveBeenCalledWith(false);
    act(() => {
      root.unmount();
    });
  });
});
