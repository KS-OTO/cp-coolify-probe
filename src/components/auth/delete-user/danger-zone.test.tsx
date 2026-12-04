/// <reference lib="dom" />

/**
 * DangerZone 测试。
 *
 * - 渲染 localization.settings.dangerZone 标题
 * - 渲染 DeleteAccount 子树
 * - 透传 className 与其余 div 属性
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as realAuthUi from "@better-auth-ui/react";
import { createRoot, type Root } from "react-dom/client";

const mockUseAuth = mock(() => ({}));

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useAuth: mockUseAuth,
}));

mock.module("./delete-account", () => ({
  DeleteAccount: () => React.createElement("div", { "data-testid": "delete-account" }),
}));

// mock.module 需在模块加载前注册，故动态导入被测组件（测试加载边界豁免）。
const { DangerZone } = await import("./danger-zone");

let container: HTMLDivElement | undefined;
let root: Root | undefined;

function mount(props: { className?: string; [key: string]: unknown } = {}) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root?.render(React.createElement(DangerZone, props));
  });
}

function unmount() {
  act(() => root?.unmount());
  container?.remove();
  document.body.innerHTML = "";
  container = undefined;
  root = undefined;
}

beforeEach(() => {
  mockUseAuth.mockReset();
  mockUseAuth.mockReturnValue({
    localization: { settings: { dangerZone: "危险区域" } },
  });
});

describe("DangerZone", () => {
  it("渲染危险区域标题与 DeleteAccount", () => {
    mount();
    const heading = document.body.querySelector("h2");
    expect(heading?.textContent).toBe("危险区域");
    expect(document.body.querySelector('[data-testid="delete-account"]')).not.toBeNull();
    unmount();
  });

  it("合并 className 并透传 div 属性", () => {
    mount({ className: "custom-class", "data-testid": "danger-zone" });
    const zone = document.body.querySelector('[data-testid="danger-zone"]');
    expect(zone).not.toBeNull();
    expect(zone?.getAttribute("class")).toContain("flex w-full flex-col");
    expect(zone?.getAttribute("class")).toContain("custom-class");
    expect(zone?.querySelector("h2")?.getAttribute("class")).toContain("text-destructive");
    unmount();
  });
});
