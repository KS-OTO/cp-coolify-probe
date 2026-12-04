/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为开发者，我需要统一的 LoadingState 组件来管理数据驱动组件的
 * 三种状态（加载中 / 错误 / 空数据），状态优先级为 loading > error > isEmpty。
 * 加载文案与重试按钮文案来自 semantic 字典，并支持 texts prop 覆盖。
 */
import { describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import LoadingState from "./index";

// semantic 字典 mock（与 semantic.content.ts 默认值一致）
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "semantic") {
      return {
        "semantic.emptyTitle": "暂无数据",
        "semantic.errorTitle": "加载失败",
        "semantic.loading": "加载中...",
        "semantic.retry": "重试",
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

describe("LoadingState（加载状态包装器）", () => {
  it("loading=true 时应渲染加载文案与 Skeleton", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        { loading: true, error: null, isEmpty: false },
        React.createElement("div", { "data-testid": "content" }, "内容"),
      ),
    );
    expect(container.querySelector("[data-slot=skeleton]")).not.toBeNull();
    expect(container.textContent).toContain("加载中...");
    unmount();
  });

  it("error 不为 null 时应渲染错误状态", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        { loading: false, error: "网络错误", isEmpty: false },
        React.createElement("div", { "data-testid": "content" }, "内容"),
      ),
    );
    expect(container.textContent).toContain("加载失败");
    expect(container.textContent).toContain("网络错误");
    unmount();
  });

  it("isEmpty=true 时应渲染 EmptyState", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        { loading: false, error: null, isEmpty: true },
        React.createElement("div", { "data-testid": "content" }, "内容"),
      ),
    );
    expect(container.textContent).toContain("暂无数据");
    unmount();
  });

  it("loading=false, error=null, isEmpty=false 时应渲染子元素", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        { loading: false, error: null, isEmpty: false },
        React.createElement("div", { "data-testid": "content" }, "正常内容"),
      ),
    );
    expect(container.textContent).toContain("正常内容");
    unmount();
  });

  it("loading 优先于 error 和 isEmpty", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        { loading: true, error: "错误", isEmpty: true },
        React.createElement("div", null, "内容"),
      ),
    );
    expect(container.querySelector("[data-slot=skeleton]")).not.toBeNull();
    unmount();
  });

  it("error 优先于 isEmpty", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        { loading: false, error: "错误", isEmpty: true },
        React.createElement("div", null, "内容"),
      ),
    );
    expect(container.textContent).toContain("加载失败");
    unmount();
  });

  it("自定义 skeletonRows 应生效", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        { loading: true, error: null, isEmpty: false, skeletonRows: 3 },
        React.createElement("div", null, "内容"),
      ),
    );
    expect(container.querySelector("[data-slot=skeleton]")).not.toBeNull();
    unmount();
  });

  it("error 状态下提供 onRetry 时应渲染重试按钮", () => {
    const onRetry = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        { loading: false, error: "错误", isEmpty: false, onRetry },
        React.createElement("div", null, "内容"),
      ),
    );
    // antd Button 渲染文本时 "重 试" 含空格，用元素断言更稳定
    const btn = container.querySelector("[data-slot=button]");
    expect(btn).not.toBeNull();
    expect(btn?.textContent).toContain("重试");
    (btn as HTMLElement).click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("texts 注入应覆盖加载文案", () => {
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        { loading: true, error: null, isEmpty: false, texts: { loading: "自定义加载文案" } },
        React.createElement("div", null, "内容"),
      ),
    );
    expect(container.textContent).toContain("自定义加载文案");
    expect(container.textContent).not.toContain("加载中...");
    unmount();
  });

  it("texts 注入应覆盖重试按钮文案", () => {
    const onRetry = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        {
          loading: false,
          error: "错误",
          isEmpty: false,
          onRetry,
          texts: { retry: "重新加载" },
        },
        React.createElement("div", null, "内容"),
      ),
    );
    const btn = container.querySelector("[data-slot=button]");
    expect(btn?.textContent).toContain("重新加载");
    unmount();
  });

  it("errorType=forbidden 时渲染禁止访问空态且不提供重试", () => {
    const onRetry = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(
        LoadingState,
        {
          loading: false,
          error: "无权限访问",
          errorType: "forbidden",
          isEmpty: false,
          onRetry,
        },
        React.createElement("div", null, "内容"),
      ),
    );
    expect(container.textContent).not.toContain("无权限访问");
    expect(container.querySelector("[data-slot=button]")).toBeNull();
    unmount();
  });
});
