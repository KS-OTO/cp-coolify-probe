/// <reference lib="dom" />

/**
 * 用户故事：US-06/07/09（内容模块公共层）—— Banner 与公告共用同一套列表壳与表单字段组，
 * 因此公共层必须独立保证：
 * - 列表取数失败（业务错误 / 无 message / 抛异常）都收敛为可展示的错误文案，绝不伪装成空列表；
 * - 系统角色列表 → 可消费角色选项（禁用角色带后缀标识，失败回落空数组）；
 * - 状态文案按状态值拼 key，字典缺失回落原始状态值；
 * - 行操作（启停 / 删除）的 toast 与刷新时机：成功才刷新，删除确认在失败时保留；
 * - 分页条单页不渲染、边界翻页不越界；筛选工具栏回车提交并 trim，IME 组合期间不提交；
 * - 表单 Sheet 保存按钮取 `admin-pages` 默认文案，进行中禁用。
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import type { ContentRowActions } from "./admin-content-atoms";

const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) =>
    key === "admin-pages"
      ? {
          "admin-pages.queryFailed": "查询失败",
          "admin-pages.search": "搜索",
          "admin-pages.all": "全部",
          "admin-pages.reset": "重置",
          "admin-pages.cancel": "取消",
          "admin-pages.deleting": "删除中...",
          "admin-pages.save": "保存",
          "admin-pages.saving": "保存中...",
          "admin-pages.retry": "Retry",
        }
      : {},
}));
mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));

// 静态 import 会被提升到 mock.module 之前执行（被测模块将拿到真实依赖），
// 故按仓库既有约定在桩注册后再动态加载被测模块。
const {
  CONTENT_PAGE_SIZE,
  ContentFilterBar,
  ContentFormSheet,
  ContentListArea,
  contentStatusLabel,
  readOptions,
  runContentQuery,
  toRoleOptions,
  useContentRowActions,
} = await import("./admin-content-atoms");

afterEach(() => {
  document.body.innerHTML = "";
});

/** 测试行（行操作所需最小结构） */
interface ProbeRow {
  id: string;
  isActive: boolean;
}

const ROW: ProbeRow = { id: "row-1", isActive: true };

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

/** 行操作 hook 探针：把 hook 状态与回调映射为可点击 DOM */
function RowActionProbe({
  reload,
  toggle,
  remove,
}: {
  reload: () => void;
  toggle: (row: ProbeRow) => Promise<{ ok: boolean; error?: { message?: string } | null }>;
  remove: (row: ProbeRow) => Promise<{ ok: boolean; error?: { message?: string } | null }>;
}) {
  const actions: ContentRowActions<ProbeRow> = useContentRowActions<ProbeRow>({
    reload,
    toggle,
    remove,
    labels: { toggled: "状态已更新", deleted: "删除成功" },
  });
  return (
    <div>
      <span data-slot="target">{actions.deleteTarget?.id ?? "-"}</span>
      <span data-slot="deleting">{String(actions.deleting)}</span>
      <button type="button" aria-label="切换行状态" data-slot="toggle" onClick={() => actions.toggleRow(ROW)} />
      <button type="button" aria-label="请求删除" data-slot="request" onClick={() => actions.requestDelete(ROW)} />
      <button type="button" aria-label="取消删除" data-slot="cancel" onClick={actions.cancelDelete} />
      <button type="button" aria-label="确认删除" data-slot="confirm" onClick={actions.confirmDelete} />
    </div>
  );
}

function click(container: ParentNode, slot: string) {
  const el = container.querySelector<HTMLButtonElement>(`[data-slot='${slot}']`);
  if (!el) throw new Error(`button not found: ${slot}`);
  el.click();
}

function slotText(container: ParentNode, slot: string): string | null {
  return container.querySelector(`[data-slot='${slot}']`)?.textContent ?? null;
}

beforeEach(() => {
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
});

describe("内容公共层取数兜底", () => {
  it("成功取一页数据；业务错误透传 message，无 message / 抛异常回落兜底文案", async () => {
    const ok = await runContentQuery<{ id: string }>(
      async () => ({ ok: true, data: { items: [{ id: "a" }], total: 1 } }),
      "兜底失败",
    );
    expect(ok).toEqual({ data: { items: [{ id: "a" }], total: 1 }, error: null, errorCode: null });

    const bizError = await runContentQuery(async () => ({ ok: false, error: { message: "数据库不可用" } }), "兜底失败");
    expect(bizError).toEqual({ data: null, error: "数据库不可用", errorCode: null });

    const noMessage = await runContentQuery(async () => ({ ok: false }), "兜底失败");
    expect(noMessage).toEqual({ data: null, error: "兜底失败", errorCode: null });

    const thrown = await runContentQuery(async () => {
      throw new Error("ECONNREFUSED");
    }, "兜底失败");
    expect(thrown).toEqual({ data: null, error: "兜底失败", errorCode: null });
  });

  it("FORBIDDEN 透出错误码，供页面渲染禁止访问空态", async () => {
    const forbidden = await runContentQuery(
      async () => ({ ok: false, error: { code: "FORBIDDEN", message: "没有权限" } }),
      "兜底失败",
    );
    expect(forbidden).toEqual({ data: null, error: "没有权限", errorCode: "FORBIDDEN" });
  });

  it("角色选项：禁用角色带后缀标识；查询失败回落空数组", () => {
    expect(
      toRoleOptions(
        {
          ok: true,
          data: [
            { name: "admin", enabled: true },
            { name: "user", enabled: false },
          ],
        },
        "（已禁用）",
      ),
    ).toEqual([
      { name: "admin", label: "admin" },
      { name: "user", label: "user（已禁用）" },
    ]);

    expect(toRoleOptions({ ok: false, error: { message: "无权限" } }, "（已禁用）")).toEqual([]);
    expect(readOptions<{ id: string }>({ ok: false, data: [{ id: "p1" }] })).toEqual([]);
    expect(readOptions<{ id: string }>({ ok: true, data: [{ id: "p1" }] })).toEqual([{ id: "p1" }]);
  });

  it("状态文案按状态值拼字典 key，字典缺该 key 时回落原始状态值", () => {
    expect(contentStatusLabel({ statusUpcoming: "未开始" }, "upcoming")).toBe("未开始");
    expect(contentStatusLabel({}, "expired")).toBe("expired");
  });
});

describe("内容公共层行操作", () => {
  it("启停：成功提示并刷新；业务失败 / 抛异常仅提示且不刷新", async () => {
    const reload = mock(() => {});
    const toggle = mock(async () => ({ ok: true }));
    const { container, unmount } = renderComponent(
      React.createElement(RowActionProbe, { reload, toggle, remove: async () => ({ ok: true }) }),
    );

    await act(async () => {
      click(container, "toggle");
    });
    expect(toggle).toHaveBeenCalledWith(ROW);
    expect(mockToastSuccess).toHaveBeenCalledWith("状态已更新");
    expect(reload).toHaveBeenCalledTimes(1);

    toggle.mockResolvedValueOnce({ ok: false, error: { message: "并发冲突" } } as never);
    await act(async () => {
      click(container, "toggle");
    });
    expect(mockToastError).toHaveBeenCalledWith("并发冲突");
    expect(reload).toHaveBeenCalledTimes(1);

    toggle.mockRejectedValueOnce(new Error("boom") as never);
    await act(async () => {
      click(container, "toggle");
    });
    expect(mockToastError).toHaveBeenLastCalledWith("操作失败");
    expect(reload).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("删除：二次确认后关闭确认并刷新；失败保留确认框并复位进行态", async () => {
    const reload = mock(() => {});
    const remove = mock(async () => ({ ok: true }));
    const { container, unmount } = renderComponent(
      React.createElement(RowActionProbe, { reload, remove, toggle: async () => ({ ok: true }) }),
    );

    expect(slotText(container, "target")).toBe("-");
    await act(async () => {
      click(container, "request");
    });
    expect(slotText(container, "target")).toBe(ROW.id);
    await act(async () => {
      click(container, "cancel");
    });
    expect(slotText(container, "target")).toBe("-");

    await act(async () => {
      click(container, "request");
    });
    const pending = Promise.withResolvers<{ ok: boolean }>();
    remove.mockImplementationOnce(() => pending.promise as never);
    await act(async () => {
      click(container, "confirm");
    });
    expect(slotText(container, "deleting")).toBe("true");
    expect(remove).toHaveBeenCalledWith(ROW);
    await act(async () => {
      pending.resolve({ ok: true });
    });
    expect(mockToastSuccess).toHaveBeenCalledWith("删除成功");
    expect(slotText(container, "target")).toBe("-");
    expect(slotText(container, "deleting")).toBe("false");
    expect(reload).toHaveBeenCalledTimes(1);

    remove.mockResolvedValueOnce({ ok: false, error: { message: "被引用" } } as never);
    await act(async () => {
      click(container, "request");
    });
    await act(async () => {
      click(container, "confirm");
    });
    expect(mockToastError).toHaveBeenCalledWith("被引用");
    // 失败保留确认框，便于用户重试
    expect(slotText(container, "target")).toBe(ROW.id);
    expect(slotText(container, "deleting")).toBe("false");
    expect(reload).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("未选择删除目标时确认删除不触发请求", async () => {
    const remove = mock(async () => ({ ok: true }));
    const { container, unmount } = renderComponent(
      React.createElement(RowActionProbe, {
        reload: () => {},
        remove,
        toggle: async () => ({ ok: true }),
      }),
    );

    await act(async () => {
      click(container, "confirm");
    });
    expect(remove).not.toHaveBeenCalled();
    unmount();
  });
});

describe("内容公共层列表壳与表单壳", () => {
  it("四态列表区：加载骨架屏 / 错误态 / 空态 / 数据", () => {
    const loading = renderComponent(
      React.createElement(ContentListArea, { loading: true, error: null, isEmpty: false }, "数据"),
    );
    expect(loading.container.querySelector("[data-slot='skeleton']")).not.toBeNull();
    loading.unmount();

    const failed = renderComponent(
      React.createElement(ContentListArea, { loading: false, error: "数据库不可用", isEmpty: true }, "数据"),
    );
    expect(failed.container.textContent).toContain("数据库不可用");
    failed.unmount();

    const empty = renderComponent(
      React.createElement(ContentListArea, { loading: false, error: null, isEmpty: true }, "数据"),
    );
    expect(empty.container.textContent).not.toContain("数据");
    empty.unmount();

    const data = renderComponent(
      React.createElement(ContentListArea, { loading: false, error: null, isEmpty: false }, "数据"),
    );
    expect(data.container.textContent).toContain("数据");
    data.unmount();
  });

  it("四态列表区：errorType=forbidden 渲染禁止访问空态且无重试按钮", () => {
    const onRetry = mock(() => {});
    const view = renderComponent(
      React.createElement(
        ContentListArea,
        { loading: false, error: "没有权限", isEmpty: true, errorType: "forbidden", onRetry },
        "数据",
      ),
    );
    expect(view.container.textContent).not.toContain("没有权限");
    expect(view.container.textContent).not.toContain("重试");
    view.unmount();
  });

  it("四态列表区：错误态传 onRetry 时渲染重试按钮并回调", () => {
    const onRetry = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(ContentListArea, { loading: false, error: "数据库不可用", isEmpty: false, onRetry }, "数据"),
    );
    const retry = container.querySelector<HTMLButtonElement>("button");
    expect(retry?.textContent).toBe("Retry");
    retry?.click();
    expect(onRetry).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("筛选工具栏：回车提交 trim 后的搜索词，IME 组合期间不提交，重置回调", () => {
    const onSubmitSearch = mock(() => {});
    const onReset = mock(() => {});
    const { container, unmount } = renderComponent(
      React.createElement(ContentFilterBar, {
        searchDraft: "  维护  ",
        onSearchDraftChange: () => {},
        onSubmitSearch,
        status: "all",
        onStatusChange: () => {},
        statusLabels: {
          statusActive: "展示中",
          statusUpcoming: "未开始",
          statusExpired: "已结束",
          statusInactive: "已停用",
        },
        onReset,
      }),
    );

    const input = container.querySelector<HTMLInputElement>("input");
    act(() => {
      input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }));
    });
    expect(onSubmitSearch).not.toHaveBeenCalled();

    act(() => {
      input?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(onSubmitSearch).toHaveBeenCalledWith("维护");

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .find((b) => b.textContent?.includes("重置"))
        ?.click();
    });
    expect(onReset).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("表单 Sheet：保存按钮取字典文案，进行中展示进行中文案并禁用", () => {
    const idle = renderComponent(
      React.createElement(
        ContentFormSheet,
        {
          open: true,
          onOpenChange: () => {},
          title: "新增公告",
          description: "配置公示公告",
          saving: false,
          contentClassName: "sm:max-w-2xl",
          onSave: () => {},
        },
        null,
      ),
    );
    const idleButton = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("保存"),
    );
    expect(idleButton?.textContent).toBe("保存");
    idle.unmount();

    const busy = renderComponent(
      React.createElement(
        ContentFormSheet,
        {
          open: true,
          onOpenChange: () => {},
          title: "新增公告",
          description: "配置公示公告",
          saving: true,
          saveLabel: "保存中...",
          contentClassName: "sm:max-w-2xl",
          onSave: () => {},
        },
        null,
      ),
    );
    const busyButton = Array.from(document.body.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("保存中..."),
    );
    expect(busyButton?.disabled).toBe(true);
    busy.unmount();
  });
});

describe("内容列表分页常量", () => {
  it("每页条数与 Server Action 分页参数一致", () => {
    expect(CONTENT_PAGE_SIZE).toBe(20);
  });
});
