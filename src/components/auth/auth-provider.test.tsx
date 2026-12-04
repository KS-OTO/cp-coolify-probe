import { describe, expect, it, mock } from "bun:test";

import * as realAuthUi from "@better-auth-ui/react";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register({ url: "http://localhost/" });
} catch {
  /* 已注册（--isolate 独立运行时由此自注册 DOM） */
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

// happy-dom 注册后再加载 react-dom/client（模块加载时即探测 DOM 能力）
const { createRoot } = await import("react-dom/client");

let capturedProviderProps: Record<string, unknown> = {};

mock.module("@better-auth-ui/react", () => ({
  // 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
  ...realAuthUi,
  AuthProvider: (props: Record<string, unknown>) => {
    capturedProviderProps = props;
    return React.createElement(
      "section",
      { "data-testid": "auth-provider-primitive" },
      props.children as React.ReactNode,
    );
  },
}));

mock.module("./error-toaster", () => ({
  ErrorToaster: () => React.createElement("div", { "data-testid": "error-toaster" }),
}));

const { AuthProvider } = await import("./auth-provider");

function renderProvider(config: Record<string, unknown> = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      React.createElement(
        AuthProvider as never,
        {
          authClient: { id: "client" },
          ...config,
          children: React.createElement("div", { "data-testid": "child" }),
        } as never,
      ),
    );
  });
  return {
    container,
    unmount: () => {
      act(() => {
        root.unmount();
      });
      document.body.removeChild(container);
    },
  };
}

describe("AuthProvider", () => {
  it("渲染官方 primitive provider 并透传全部配置", () => {
    capturedProviderProps = {};
    const { container, unmount } = renderProvider({ redirectTo: "/dashboard" });
    expect(container.querySelector("[data-testid='auth-provider-primitive']")).not.toBeNull();
    expect(capturedProviderProps.authClient).toEqual({ id: "client" });
    expect(capturedProviderProps.redirectTo).toBe("/dashboard");
    unmount();
  });

  it("在 provider 内渲染 children", () => {
    const { container, unmount } = renderProvider();
    const primitive = container.querySelector("[data-testid='auth-provider-primitive']");
    expect(primitive?.querySelector("[data-testid='child']")).not.toBeNull();
    unmount();
  });

  it("在 provider 内挂载 ErrorToaster（子节点之后）", () => {
    const { container, unmount } = renderProvider();
    const primitive = container.querySelector("[data-testid='auth-provider-primitive']");
    const toaster = primitive?.querySelector("[data-testid='error-toaster']");
    expect(toaster).not.toBeNull();
    const child = primitive?.querySelector("[data-testid='child']");
    expect((child as HTMLElement).compareDocumentPosition(toaster as Node) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(
      0,
    );
    unmount();
  });
});
