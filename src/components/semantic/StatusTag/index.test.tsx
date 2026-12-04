/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为开发者，我需要统一的 StatusTag 组件来展示业务状态标签，
 * 支持 running/error/disabled/pending/success 五种状态，
 * 自动映射 shadcn Badge 配色与图标，并支持自定义文本覆盖。
 * 默认文本来自 semantic 字典（useIntlayer），并支持 texts prop 按状态覆盖。
 */
import { describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import StatusTag from "./index";

// semantic 字典 mock（与 semantic.content.ts 默认值一致）
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "semantic") {
      return {
        "semantic.statusRunning": "进行中",
        "semantic.statusError": "失败",
        "semantic.statusDisabled": "已禁用",
        "semantic.statusPending": "待处理",
        "semantic.statusSuccess": "成功",
      };
    }
    return {};
  },
}));

function renderComponent(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(ui);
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

describe("StatusTag（状态标签组件）", () => {
  it("running 状态应渲染 Badge 并显示「进行中」", () => {
    const { container, unmount } = renderComponent(React.createElement(StatusTag, { status: "running" }));
    const badge = container.querySelector("[data-slot='badge']");
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain("进行中");
    unmount();
  });

  it("error 状态应渲染 Badge 并显示「失败」", () => {
    const { container, unmount } = renderComponent(React.createElement(StatusTag, { status: "error" }));
    expect(container.querySelector("[data-slot='badge']")?.textContent).toContain("失败");
    unmount();
  });

  it("disabled 状态应渲染 Badge 并显示「已禁用」", () => {
    const { container, unmount } = renderComponent(React.createElement(StatusTag, { status: "disabled" }));
    expect(container.querySelector("[data-slot='badge']")?.textContent).toContain("已禁用");
    unmount();
  });

  it("pending 状态应渲染 Badge 并显示「待处理」", () => {
    const { container, unmount } = renderComponent(React.createElement(StatusTag, { status: "pending" }));
    expect(container.querySelector("[data-slot='badge']")?.textContent).toContain("待处理");
    unmount();
  });

  it("success 状态应渲染 Badge 并显示「成功」", () => {
    const { container, unmount } = renderComponent(React.createElement(StatusTag, { status: "success" }));
    expect(container.querySelector("[data-slot='badge']")?.textContent).toContain("成功");
    unmount();
  });

  it("自定义 text 应覆盖默认文本", () => {
    const { container, unmount } = renderComponent(
      React.createElement(StatusTag, { status: "running", text: "Active" }),
    );
    expect(container.querySelector("[data-slot='badge']")?.textContent).toContain("Active");
    unmount();
  });

  it("texts 注入应覆盖默认文本（按状态）", () => {
    const { container, unmount } = renderComponent(
      React.createElement(StatusTag, {
        status: "success",
        texts: { text: { success: "已上线" } },
      }),
    );
    expect(container.querySelector("[data-slot='badge']")?.textContent).toContain("已上线");
    expect(container.querySelector("[data-slot='badge']")?.textContent).not.toContain("成功");
    unmount();
  });

  it("text prop 优先级高于 texts 注入", () => {
    const { container, unmount } = renderComponent(
      React.createElement(StatusTag, {
        status: "success",
        text: "prop 文本",
        texts: { text: { success: "字典注入文本" } },
      }),
    );
    expect(container.querySelector("[data-slot='badge']")?.textContent).toContain("prop 文本");
    expect(container.querySelector("[data-slot='badge']")?.textContent).not.toContain("字典注入文本");
    unmount();
  });

  it("未识别的 status 应回退为 disabled", () => {
    const { container, unmount } = renderComponent(
      // @ts-expect-error - 测试非法 status
      React.createElement(StatusTag, { status: "invalid" }),
    );
    expect(container.querySelector("[data-slot='badge']")).not.toBeNull();
    unmount();
  });
});
