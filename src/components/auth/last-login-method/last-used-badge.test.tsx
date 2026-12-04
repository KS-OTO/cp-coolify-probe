/// <reference lib="dom" />

/**
 * LastUsedBadge 测试。
 *
 * - 匹配最近登录方式时渲染 badge（默认/compact/floating 文案）
 * - 不匹配或未记录时返回 null
 * - 支持数组形式的 method 匹配
 * - 文案取自官方 useLastLoginMethod 返回的 localization
 */
import { beforeEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import * as realAuthUi from "@better-auth-ui/react";
import { createRoot } from "react-dom/client";

const mockUseLastLoginMethod = mock(() => ({
  method: "google",
  localization: { lastUsed: "最近登录方式", lastUsedShort: "最近使用" },
}));

// 展开真实模块后再覆盖：工厂只列部分导出会让其余命名导入在 ESM 下解析失败
mock.module("@better-auth-ui/react", () => ({
  ...realAuthUi,
  useLastLoginMethod: mockUseLastLoginMethod,
}));

// mock.module 需在模块加载前注册，故动态导入被测组件（测试加载边界豁免）。
const { LastUsedBadge } = await import("./last-used-badge");

function renderBadge(props: { method: string | string[]; compact?: boolean; floating?: boolean }) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(LastUsedBadge, props));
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

beforeEach(() => {
  mockUseLastLoginMethod.mockReset();
  mockUseLastLoginMethod.mockReturnValue({
    method: "google",
    localization: { lastUsed: "最近登录方式", lastUsedShort: "最近使用" },
  });
});

describe("LastUsedBadge", () => {
  it("方法匹配时渲染默认文案的 badge", () => {
    const { container, unmount } = renderBadge({ method: "google" });
    const badge = container.querySelector('[data-slot="badge"]');
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toBe("最近登录方式");
    unmount();
  });

  it("compact 时渲染短文案", () => {
    const { container, unmount } = renderBadge({ method: "google", compact: true });
    expect(container.querySelector('[data-slot="badge"]')?.textContent).toBe("最近使用");
    unmount();
  });

  it("floating 时渲染短文案并带定位 class", () => {
    const { container, unmount } = renderBadge({ method: "google", floating: true });
    const badge = container.querySelector('[data-slot="badge"]');
    expect(badge?.textContent).toBe("最近使用");
    expect(badge?.getAttribute("class")).toContain("pointer-events-none");
    unmount();
  });

  it("method 为数组且包含匹配项时渲染", () => {
    const { container, unmount } = renderBadge({ method: ["github", "google"] });
    expect(container.querySelector('[data-slot="badge"]')).not.toBeNull();
    unmount();
  });

  it("方法不匹配时返回 null", () => {
    const { container, unmount } = renderBadge({ method: "github" });
    expect(container.querySelector('[data-slot="badge"]')).toBeNull();
    unmount();
  });

  it("最近登录方式未记录时返回 null", () => {
    mockUseLastLoginMethod.mockReturnValue({
      method: null,
      localization: { lastUsed: "最近登录方式", lastUsedShort: "最近使用" },
    });
    const { container, unmount } = renderBadge({ method: "google" });
    expect(container.querySelector('[data-slot="badge"]')).toBeNull();
    unmount();
  });
});
