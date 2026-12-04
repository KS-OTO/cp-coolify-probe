/// <reference lib="dom" />

/**
 * 用户故事：
 * 作为开发者，我需要统一的 EmptyState 组件来展示各种空状态场景，
 * 包括无数据、无搜索结果、无权限、加载失败四种类型，
 * 支持全屏（Result）和内嵌（Empty）两种渲染模式，以及自定义标题/描述/操作按钮。
 * 默认文案来自 semantic 字典（useIntlayer），并支持 texts prop 按类型覆盖。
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

import { Button } from "@/components/ui/button";

import EmptyState from "./index";

// semantic 字典 mock（与 semantic.content.ts 默认值一致）
mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => {
    if (key === "semantic") {
      return {
        "semantic.emptyTitle": "暂无数据",
        "semantic.emptyDescription": "暂无可用数据，请稍后重试",
        "semantic.noResultTitle": "未找到匹配结果",
        "semantic.noResultDescription": "请尝试调整筛选条件",
        "semantic.forbiddenTitle": "暂无权限",
        "semantic.forbiddenDescription": "请联系管理员开通权限",
        "semantic.errorTitle": "加载失败",
        "semantic.errorDescription": "网络异常，请稍后重试",
      };
    }
    return {};
  },
}));

/** 辅助渲染函数 */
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

describe("EmptyState（空状态组件）", () => {
  it("empty 类型应显示「暂无数据」", () => {
    const { container, unmount } = renderComponent(React.createElement(EmptyState, { type: "empty" }));
    expect(container.textContent).toContain("暂无数据");
    unmount();
  });

  it("no-result 类型应显示「未找到匹配结果」", () => {
    const { container, unmount } = renderComponent(React.createElement(EmptyState, { type: "no-result" }));
    expect(container.textContent).toContain("未找到匹配结果");
    unmount();
  });

  it("forbidden 类型应显示「暂无权限」", () => {
    const { container, unmount } = renderComponent(React.createElement(EmptyState, { type: "forbidden" }));
    expect(container.textContent).toContain("暂无权限");
    unmount();
  });

  it("error 类型应显示「加载失败」", () => {
    const { container, unmount } = renderComponent(React.createElement(EmptyState, { type: "error" }));
    expect(container.textContent).toContain("加载失败");
    unmount();
  });

  it("自定义 title 应覆盖默认标题", () => {
    const { container, unmount } = renderComponent(
      React.createElement(EmptyState, { type: "empty", title: "自定义标题" }),
    );
    expect(container.textContent).toContain("自定义标题");
    unmount();
  });

  it("自定义 description 应覆盖默认描述", () => {
    const { container, unmount } = renderComponent(
      React.createElement(EmptyState, { type: "empty", description: "自定义描述" }),
    );
    expect(container.textContent).toContain("自定义描述");
    unmount();
  });

  it("texts 注入应覆盖默认标题（按类型）", () => {
    const { container, unmount } = renderComponent(
      React.createElement(EmptyState, {
        type: "empty",
        texts: { title: { empty: "字典注入标题" } },
      }),
    );
    expect(container.textContent).toContain("字典注入标题");
    expect(container.textContent).not.toContain("暂无数据");
    unmount();
  });

  it("texts 注入应覆盖默认描述（按类型）", () => {
    const { container, unmount } = renderComponent(
      React.createElement(EmptyState, {
        type: "error",
        texts: { description: { error: "字典注入描述" } },
      }),
    );
    expect(container.textContent).toContain("字典注入描述");
    expect(container.textContent).not.toContain("网络异常");
    unmount();
  });

  it("title prop 优先级高于 texts 注入", () => {
    const { container, unmount } = renderComponent(
      React.createElement(EmptyState, {
        type: "empty",
        title: "prop 标题",
        texts: { title: { empty: "字典注入标题" } },
      }),
    );
    expect(container.textContent).toContain("prop 标题");
    expect(container.textContent).not.toContain("字典注入标题");
    unmount();
  });

  it("action 应渲染自定义操作按钮", () => {
    const { container, unmount } = renderComponent(
      React.createElement(EmptyState, {
        type: "empty",
        action: React.createElement(Button, null, "立即创建"),
      }),
    );
    expect(container.textContent).toContain("立即创建");
    unmount();
  });

  it("fullscreen=false 时应使用内嵌模式渲染", () => {
    const { container, unmount } = renderComponent(
      React.createElement(EmptyState, { type: "empty", fullscreen: false }),
    );
    expect(container.textContent).toContain("暂无数据");
    // 内嵌模式为紧凑布局（无 min-h-[320px] 大容器）
    expect(container.querySelector(".min-h-\\[320px\\]")).toBeNull();
    unmount();
  });

  it("fullscreen=true（默认）时应使用全屏模式（大尺寸容器）", () => {
    const { container, unmount } = renderComponent(React.createElement(EmptyState, { type: "empty" }));
    expect(container.querySelector(".min-h-\\[320px\\]")).not.toBeNull();
    unmount();
  });

  it("未识别的 type 应回退为 empty 类型", () => {
    const { container, unmount } = renderComponent(
      // @ts-expect-error - 测试非法 type
      React.createElement(EmptyState, { type: "unknown_type" }),
    );
    expect(container.textContent).toContain("暂无数据");
    unmount();
  });
});
