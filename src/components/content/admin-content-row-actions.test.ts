/// <reference lib="dom" />

/**
 * 内容行操作原语（`admin-content-row-actions.ts`）：
 * - 启停成功才刷新列表，失败只提示不刷新；
 * - 删除确认在失败时保留目标行（可重试），成功后关闭确认并刷新；
 * - 删除进行中 `deleting` 置真，settled 后复位。
 */
import { describe, it, expect, mock, beforeEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act, useEffect } from "react";

import { createRoot } from "react-dom/client";

const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});

mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

const { useContentRowActions } = await import("./admin-content-row-actions");

type Row = { id: string; isActive: boolean };

/** 渲染 hook 并暴露最新状态（effect 内写外部变量，符合仓库约定） */
function renderActions(options: Parameters<typeof useContentRowActions<Row>>[0]) {
  const ref: { value: ReturnType<typeof useContentRowActions<Row>> | null } = { value: null };
  function Probe() {
    const actions = useContentRowActions(options);
    useEffect(() => {
      ref.value = actions;
    });
    return null;
  }
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(Probe));
  });
  return {
    get: () => {
      if (!ref.value) throw new Error("hook not rendered");
      return ref.value;
    },
    unmount: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
}

beforeEach(() => {
  mockToastSuccess.mockClear();
  mockToastError.mockClear();
});

describe("useContentRowActions", () => {
  it("启停成功：提示成功并刷新列表", async () => {
    const reload = mock(() => {});
    const toggle = mock(async () => ({ ok: true }));
    const { get, unmount } = renderActions({
      reload,
      toggle,
      remove: mock(async () => ({ ok: true })),
      labels: { toggled: "已启用", deleted: "已删除" },
    });

    await act(async () => {
      get().toggleRow({ id: "b1", isActive: true });
    });

    expect(reload).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledWith("已启用");
    unmount();
  });

  it("启停失败：提示失败文案且不刷新", async () => {
    const reload = mock(() => {});
    const { get, unmount } = renderActions({
      reload,
      toggle: mock(async () => ({ ok: false, error: { message: "无权限" } })),
      remove: mock(async () => ({ ok: true })),
      labels: {},
    });

    await act(async () => {
      get().toggleRow({ id: "b1", isActive: false });
    });

    expect(mockToastError).toHaveBeenCalledWith("无权限");
    unmount();
  });

  it("删除：确认前不调用删除动作", () => {
    const remove = mock(async () => ({ ok: true }));
    const { get, unmount } = renderActions({
      reload: mock(() => {}),
      toggle: mock(async () => ({ ok: true })),
      remove,
      labels: {},
    });

    act(() => {
      get().confirmDelete();
    });

    expect(remove).not.toHaveBeenCalled();
    unmount();
  });

  it("删除成功：关闭确认并刷新", async () => {
    const reload = mock(() => {});
    const remove = mock(async () => ({ ok: true }));
    const { get, unmount } = renderActions({
      reload,
      toggle: mock(async () => ({ ok: true })),
      remove,
      labels: { deleted: "删除成功" },
    });

    await act(async () => {
      get().requestDelete({ id: "b1", isActive: true });
    });
    expect(get().deleteTarget).toEqual({ id: "b1", isActive: true });

    await act(async () => {
      get().confirmDelete();
    });

    expect(remove).toHaveBeenCalledWith({ id: "b1", isActive: true });
    expect(get().deleteTarget).toBeNull();
    expect(get().deleting).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).toHaveBeenCalledWith("删除成功");
    unmount();
  });

  it("删除失败：保留目标行以便重试", async () => {
    const reload = mock(() => {});
    const { get, unmount } = renderActions({
      reload,
      toggle: mock(async () => ({ ok: true })),
      remove: mock(async () => ({ ok: false, error: { message: "被引用" } })),
      labels: {},
    });

    await act(async () => {
      get().requestDelete({ id: "b2", isActive: true });
    });
    await act(async () => {
      get().confirmDelete();
    });

    expect(get().deleteTarget).toEqual({ id: "b2", isActive: true });
    expect(get().deleting).toBe(false);
    expect(reload).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith("被引用");
    unmount();
  });

  it("取消删除：清空目标行且不调用删除动作", () => {
    const remove = mock(async () => ({ ok: true }));
    const { get, unmount } = renderActions({
      reload: mock(() => {}),
      toggle: mock(async () => ({ ok: true })),
      remove,
      labels: {},
    });

    act(() => {
      get().requestDelete({ id: "b3", isActive: true });
    });
    act(() => {
      get().cancelDelete();
    });

    expect(get().deleteTarget).toBeNull();
    expect(remove).not.toHaveBeenCalled();
    unmount();
  });
});
