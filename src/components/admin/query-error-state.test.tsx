/// <reference lib="dom" />

/**
 * 用户故事：后台列表/详情统一错误态——无权限与普通失败必须区分引导。
 * - `FORBIDDEN` 走禁止访问空态（Lock 图标 + 权限文案），不提供重试按钮；
 * - 其他错误走错误态，展示服务端文案并可选重试；
 * - 未提供 `onRetry` 时任何分支都不渲染按钮。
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

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) =>
    key === "semantic"
      ? { "semantic.forbiddenTitle": "没有权限", "semantic.errorTitle": "加载失败" }
      : { "admin-pages.retry": "重试" },
}));

const { AdminQueryErrorState } = await import("./query-error-state");

async function render(node: React.ReactElement) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(node);
  });
  return {
    container,
    cleanup: async () => {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    },
  };
}

describe("AdminQueryErrorState", () => {
  it("FORBIDDEN → 禁止访问空态，且不渲染重试按钮", async () => {
    const onRetry = mock(() => {});
    const { container, cleanup } = await render(
      <AdminQueryErrorState error="FORBIDDEN" code="FORBIDDEN" onRetry={onRetry} />,
    );

    expect(container.textContent).toContain("没有权限");
    expect(container.querySelector("button")).toBeNull();

    await cleanup();
  });

  it("普通错误 → 展示服务端文案，重试按钮回调", async () => {
    const onRetry = mock(() => {});
    const { container, cleanup } = await render(
      <AdminQueryErrorState error="查询失败" code="INTERNAL_ERROR" onRetry={onRetry} />,
    );

    expect(container.textContent).toContain("查询失败");
    const button = container.querySelector<HTMLButtonElement>("button");
    expect(button?.textContent).toBe("重试");
    button?.click();
    expect(onRetry).toHaveBeenCalledTimes(1);

    await cleanup();
  });

  it("缺省 code 且无 onRetry → 错误态但不渲染按钮", async () => {
    const { container, cleanup } = await render(<AdminQueryErrorState error="网络异常" />);

    expect(container.textContent).toContain("网络异常");
    expect(container.querySelector("button")).toBeNull();

    await cleanup();
  });
});
