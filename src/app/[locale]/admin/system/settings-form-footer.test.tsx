/// <reference lib="dom" />

/**
 * 用户故事：作为管理员，我只会看到本组的错误提示，
 * 且只有在本组有改动时才允许点击保存；保存中按钮不可重复点击。
 *
 * 验收标准：
 * - 未改动 / 加载中 / 保存中时保存按钮禁用
 * - 有改动时点击保存触发所属表单提交
 * - 错误提示带本组 testid，供页面只标记失败组
 */
import { afterEach, beforeEach, describe, expect, it, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

mock.module("next-intlayer", () => ({
  useIntlayer: () => ({ save: "保存", saving: "保存中..." }),
}));

const { SettingsFormFooter } = await import("./settings-form-footer");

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
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

/** 页脚依赖宿主表单提供提交动作 */
function renderFooter(props: {
  group: "site" | "security";
  pending?: boolean;
  dirty?: boolean;
  disabled?: boolean;
  error?: string | null;
  onSubmit?: () => void;
}) {
  const { group, pending = false, dirty = false, disabled = false, error = null, onSubmit = () => {} } = props;
  return renderComponent(
    React.createElement(
      "form",
      { onSubmit: onSubmit },
      React.createElement(SettingsFormFooter, { group, pending, dirty, disabled, error }),
    ),
  );
}

function saveButton(container: ParentNode, group: "site" | "security"): HTMLButtonElement {
  const button = container.querySelector<HTMLButtonElement>(`[data-testid="settings-save-${group}"]`);
  expect(button).not.toBeNull();
  return button as HTMLButtonElement;
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("SettingsFormFooter（分组保存页脚）", () => {
  it("未改动时保存按钮禁用，点击不触发宿主表单提交", async () => {
    const onSubmit = mock(() => {});
    const { container, unmount } = renderFooter({ group: "site", dirty: false, onSubmit });

    await act(async () => {
      saveButton(container, "site").click();
    });

    expect(saveButton(container, "site").disabled).toBe(true);
    expect(onSubmit).not.toHaveBeenCalled();
    unmount();
  });

  it("有改动时按钮可用，点击提交宿主表单一次", async () => {
    const onSubmit = mock(() => {});
    const { container, unmount } = renderFooter({ group: "site", dirty: true, onSubmit });

    expect(saveButton(container, "site").disabled).toBe(false);
    await act(async () => {
      saveButton(container, "site").click();
    });

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(saveButton(container, "site").textContent).toBe("保存");
    unmount();
  });

  it("保存中按钮禁用并显示进行中文案（有改动也不可重复提交）", async () => {
    const onSubmit = mock(() => {});
    const { container, unmount } = renderFooter({ group: "security", dirty: true, pending: true, onSubmit });

    const button = saveButton(container, "security");
    expect(button.disabled).toBe(true);
    expect(button.textContent).toBe("保存中...");
    await act(async () => {
      button.click();
    });
    expect(onSubmit).not.toHaveBeenCalled();
    unmount();
  });

  it("表单未加载完成时按钮禁用", async () => {
    const { container, unmount } = renderFooter({ group: "security", dirty: true, disabled: true });

    expect(saveButton(container, "security").disabled).toBe(true);
    unmount();
  });

  it("错误提示以 role=alert 渲染并携带本组 testid", () => {
    const { container, unmount } = renderFooter({ group: "site", error: "站点名称不能为空" });

    const alert = container.querySelector("[role='alert']");
    expect(alert).not.toBeNull();
    expect(alert?.getAttribute("data-testid")).toBe("settings-error-site");
    expect(alert?.textContent).toBe("站点名称不能为空");
    expect(container.querySelector("[data-testid='settings-error-security']")).toBeNull();
    unmount();
  });

  it("无错误时不渲染 alert 元素", () => {
    const { container, unmount } = renderFooter({ group: "security" });

    expect(container.querySelector("[role='alert']")).toBeNull();
    expect(container.querySelector("[data-testid='settings-error-security']")).toBeNull();
    unmount();
  });

  it("按钮 testid 跟随分组，不同分组互不串用", () => {
    const { container, unmount } = renderFooter({ group: "site", dirty: true });

    expect(saveButton(container, "site").disabled).toBe(false);
    expect(container.querySelector("[data-testid='settings-save-security']")).toBeNull();
    unmount();
  });
});
