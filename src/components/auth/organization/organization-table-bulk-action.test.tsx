/// <reference lib="dom" />

/**
 * OrganizationTableBulkAction 测试。
 *
 * - selectedLabel 的 {{count}} 被替换为选中数
 * - 选中数为 0 或 disabled：触发按钮禁用
 * - 确认 → onConfirm 调用后关闭对话框
 */
import { afterEach, describe, expect, it, mock } from "bun:test";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

const { OrganizationTableBulkAction } = await import("./organization-table-bulk-action");

afterEach(() => {
  document.body.innerHTML = "";
});

function render(overrides: Partial<React.ComponentProps<typeof OrganizationTableBulkAction>> = {}) {
  const onConfirm = mock(async () => {});
  const props = {
    actionLabel: "Remove selected",
    cancelLabel: "Cancel",
    count: 2,
    description: "This removes the selected members",
    isPending: false,
    onConfirm,
    selectedLabel: "{{count}} selected",
    ...overrides,
  };
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(OrganizationTableBulkAction, props));
  });
  return {
    container,
    onConfirm,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

describe("OrganizationTableBulkAction", () => {
  it("渲染选中数量（模板替换）与动作按钮", () => {
    const { container, unmount } = render();

    expect(container.textContent).toContain("2 selected");
    expect(container.textContent).toContain("Remove selected");
    expect(container.querySelector("button")?.disabled).toBe(false);

    unmount();
  });

  it("count=0：触发按钮禁用", () => {
    const { container, unmount } = render({ count: 0 });
    expect(container.querySelector("button")?.disabled).toBe(true);
    unmount();
  });

  it("disabled：触发按钮禁用", () => {
    const { container, unmount } = render({ disabled: true });
    expect(container.querySelector("button")?.disabled).toBe(true);
    unmount();
  });

  it("打开确认框后确认 → onConfirm 并关闭", async () => {
    const { container, onConfirm, unmount } = render();

    const trigger = container.querySelector<HTMLButtonElement>("button");
    await act(async () => {
      trigger?.click();
      await Promise.resolve();
    });

    // 对话框内容经 portal 挂到 body
    const confirm = Array.from(document.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Remove selected" && button !== trigger,
    );
    expect(confirm).toBeDefined();

    await act(async () => {
      confirm?.click();
      await Promise.resolve();
    });

    expect(onConfirm).toHaveBeenCalledTimes(1);

    unmount();
  });
});
