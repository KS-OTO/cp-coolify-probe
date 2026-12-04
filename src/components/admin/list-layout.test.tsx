/// <reference lib="dom" />

/**
 * 用户故事：作为后台管理员，audit / notifications / roles / users / organizations /
 * oauth-providers 各列表页的页头、筛选工具栏、表格壳、行内操作、分页与危险操作
 * 确认都来自同一公共层，页面不再各自复制一套结构（issue #37 去重复）。
 *
 * 覆盖（src/components/admin/list-layout.tsx）：
 * - getPageNumbers：短序列（≤7 页）与长序列（省略号、去重、越界裁剪）
 * - AdminPageHeader：标题 + 描述 / 操作按钮的可选渲染
 * - ListCard：CardContent 附加类名
 * - ListToolbar：搜索框提交与输入、重置按钮的有无
 * - ListTable：列定义驱动表头/单元格、右对齐与单元格类名
 * - RowActions：link / ghost / destructive / disabled 四种按钮形态与点击
 * - ListPagination：simple 与 numbered 两种形态、边界禁用、hidden
 * - ConfirmDialog：标题/描述、取消、确认阻止默认关闭、进行中文案兜底
 * - runListAction：成功、服务端失败（含/不含 message）、异常兜底
 */
import { afterEach, describe, it, expect, mock } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

afterEach(() => {
  document.body.innerHTML = "";
});

// ─── 依赖 mock（须先于被测模块加载） ────────────────

const toastSuccess = mock((_message: string) => {});
const toastError = mock((_message: string) => {});
mock.module("sonner", () => ({
  toast: { success: toastSuccess, error: toastError },
}));

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) =>
    key === "admin-pages"
      ? {
          "admin-pages.search": "搜索",
          "admin-pages.reset": "重置",
          "admin-pages.previousPage": "上一页",
          "admin-pages.nextPage": "下一页",
          "admin-pages.cancel": "取消",
          "admin-pages.deleting": "删除中...",
        }
      : {},
}));

// 动态导入：mock.module 必须先于被测模块加载（项目测试约定），静态导入无法满足
const {
  getPageNumbers,
  AdminPageHeader,
  ListCard,
  ListToolbar,
  ListTable,
  RowActions,
  ListPagination,
  ConfirmDialog,
  runListAction,
} = await import("./list-layout");

/** 挂载任意元素并返回容器与卸载函数 */
async function render(ui: React.ReactElement) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(ui);
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

/** 按文案查找按钮 */
function findButton(scope: HTMLElement, text: string): HTMLButtonElement | undefined {
  return Array.from(scope.querySelectorAll("button")).find((b) => (b.textContent ?? "").includes(text));
}

/** 触发受控输入变更（React 19 监听原生 input 事件） */
async function type(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  await act(async () => {
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("getPageNumbers（分页页码序列）", () => {
  it("总页数 ≤ 7 时返回完整序号", () => {
    expect(getPageNumbers(1, 1)).toEqual([1]);
    expect(getPageNumbers(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("长序列保留首尾与当前页邻域并用省略号连接", () => {
    expect(getPageNumbers(5, 20)).toEqual([1, "…", 4, 5, 6, "…", 20]);
  });

  it("当前页贴边时去重且省略号不重复", () => {
    expect(getPageNumbers(1, 20)).toEqual([1, 2, "…", 20]);
    expect(getPageNumbers(20, 20)).toEqual([1, "…", 19, 20]);
  });
});

describe("AdminPageHeader（页头）", () => {
  it("渲染标题、描述与右侧操作", async () => {
    const { container, unmount } = await render(
      React.createElement(AdminPageHeader, {
        title: "用户管理",
        description: "共 12 位用户",
        action: React.createElement("button", { type: "button" }, "新增用户"),
      }),
    );
    expect(container.textContent).toContain("用户管理");
    expect(container.textContent).toContain("共 12 位用户");
    expect(findButton(container, "新增用户")).not.toBeUndefined();
    unmount();
  });

  it("无描述与操作时只渲染标题", async () => {
    const { container, unmount } = await render(React.createElement(AdminPageHeader, { title: "角色列表" }));
    expect(container.querySelectorAll("h1").length).toBe(1);
    expect(container.textContent).toBe("角色列表");
    unmount();
  });
});

describe("ListCard（列表卡片）", () => {
  it("支持附加类名包裹内容", async () => {
    const { container, unmount } = await render(
      React.createElement(ListCard, { className: "space-y-4" }, React.createElement("p", null, "内容")),
    );
    const content = container.querySelector("[data-slot='card-content']");
    expect(content?.textContent).toBe("内容");
    expect(content?.className).toContain("space-y-4");
    unmount();

    // 无附加类名走默认内边距分支
    const plain = await render(React.createElement(ListCard, null, "纯文本"));
    const plainContent = plain.container.querySelector("[data-slot='card-content']");
    expect(plainContent?.className).toContain("pt-6");
    plain.unmount();
  });
});

describe("ListToolbar（筛选工具栏）", () => {
  it("提交搜索与输入变更均回调，重置按钮可点击", async () => {
    const onSearchChange = mock((_v: string) => {});
    const onSubmitSearch = mock(() => {});
    const onReset = mock(() => {});
    const { container, unmount } = await render(
      React.createElement(
        ListToolbar,
        {
          searchValue: "alice",
          searchPlaceholder: "名称 / 邮箱",
          onSearchChange,
          onSubmitSearch,
          onReset,
        },
        React.createElement("span", null, "角色筛选"),
      ),
    );

    const input = container.querySelector("input");
    if (!input) throw new Error("未渲染搜索框");
    expect(input.value).toBe("alice");
    expect(input.placeholder).toBe("名称 / 邮箱");

    // 输入变更
    await type(input, "bob");
    expect(onSearchChange).toHaveBeenCalledWith("bob");

    // 回车提交（form 提交路径）
    const form = container.querySelector("form");
    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(onSubmitSearch).toHaveBeenCalledTimes(1);

    // 重置
    const resetButton = findButton(container, "重置");
    await act(async () => {
      resetButton?.click();
    });
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain("角色筛选");
    unmount();
  });

  it("未提供搜索/重置时只渲染筛选控件", async () => {
    const { container, unmount } = await render(
      React.createElement(ListToolbar, null, React.createElement("span", null, "仅筛选")),
    );
    expect(container.querySelector("input")).toBeNull();
    expect(container.textContent).toContain("仅筛选");
    expect(findButton(container, "重置")).toBeUndefined();
    unmount();
  });
});

describe("ListTable（列定义驱动表格）", () => {
  it("按列定义渲染表头与单元格，并支持右对齐操作列", async () => {
    const rows = [{ id: "r1", name: "admin" }];
    const { container, unmount } = await render(
      React.createElement(ListTable<{ id: string; name: string }>, {
        rows,
        rowKey: (row: { id: string }) => row.id,
        columns: [
          {
            key: "name",
            header: "名称",
            cellClassName: "font-medium",
            render: (row: { name: string }) => row.name,
          },
          {
            key: "actions",
            header: "操作",
            align: "right" as const,
            render: () => React.createElement("button", { type: "button" }, "编辑"),
          },
        ],
      }),
    );

    const heads = Array.from(container.querySelectorAll("[data-slot='table-head']"));
    expect(heads.map((h) => h.textContent)).toEqual(["名称", "操作"]);
    const cells = Array.from(container.querySelectorAll("[data-slot='table-cell']"));
    expect(cells[0]?.textContent).toBe("admin");
    expect(cells[0]?.className).toContain("font-medium");
    expect(cells[1]?.className).toContain("text-right");
    expect(findButton(container, "编辑")).not.toBeUndefined();
    unmount();
  });
});

describe("RowActions（行内操作区）", () => {
  it("渲染 link / ghost / destructive / disabled 形态并触发对应回调", async () => {
    const onEdit = mock(() => {});
    const onDelete = mock(() => {});
    const onToggle = mock(() => {});
    const onDisabled = mock(() => {});
    const { container, unmount } = await render(
      React.createElement(RowActions, {
        actions: [
          { key: "edit", label: "编辑", onClick: onEdit },
          { key: "delete", label: "删除", onClick: onDelete, destructive: true },
          { key: "toggle", label: "停用", onClick: onToggle, variant: "ghost" as const },
          { key: "rules", label: "角色规则", href: "/zh-CN/admin/oauth-providers/casdoor/roles" },
          {
            key: "blocked",
            label: "解锁",
            onClick: onDisabled,
            variant: "ghost" as const,
            destructive: true,
            disabled: true,
          },
        ],
      }),
    );

    const edit = findButton(container, "编辑");
    expect(edit?.className).toContain("px-1");
    await act(async () => {
      edit?.click();
    });
    expect(onEdit).toHaveBeenCalledTimes(1);

    const del = findButton(container, "删除");
    expect(del?.className).toContain("text-destructive");
    await act(async () => {
      del?.click();
    });
    expect(onDelete).toHaveBeenCalledTimes(1);

    const toggle = findButton(container, "停用");
    await act(async () => {
      toggle?.click();
    });
    expect(onToggle).toHaveBeenCalledTimes(1);

    // href 形态：真实导航链接（可中键新标签），而非嵌套在 button 中的 a
    const rules = Array.from(container.querySelectorAll("a")).find((a) => (a.textContent ?? "").includes("角色规则"));
    expect(rules?.getAttribute("href")).toBe("/zh-CN/admin/oauth-providers/casdoor/roles");
    expect(rules?.querySelector("button")).toBeNull();

    const blocked = findButton(container, "解锁");
    expect(blocked?.disabled).toBe(true);
    await act(async () => {
      blocked?.click();
    });
    expect(onDisabled).not.toHaveBeenCalled();
    unmount();
  });
});

describe("ListPagination（分页条）", () => {
  it("simple 形态：页码文本 + 边界禁用 + 翻页回调", async () => {
    const onPageChange = mock((_next: number) => {});
    const { container, unmount } = await render(
      React.createElement(ListPagination, { page: 1, totalPages: 3, onPageChange }),
    );

    expect(container.textContent).toContain("1 / 3");
    const [prev, next] = Array.from(container.querySelectorAll("button"));
    expect(prev?.disabled).toBe(true);
    expect(prev?.getAttribute("aria-label")).toBe("上一页");

    await act(async () => {
      next?.click();
    });
    expect(onPageChange).toHaveBeenCalledWith(2);
    unmount();
  });

  it("simple 形态：末页时下一页禁用", async () => {
    const onPageChange = mock((_next: number) => {});
    const { container, unmount } = await render(
      React.createElement(ListPagination, { page: 3, totalPages: 3, onPageChange }),
    );
    const buttons = Array.from(container.querySelectorAll("button"));
    expect(buttons[0]?.disabled).toBe(false);
    expect(buttons[1]?.disabled).toBe(true);
    await act(async () => {
      buttons[0]?.click();
    });
    expect(onPageChange).toHaveBeenCalledWith(2);
    unmount();
  });

  it("numbered 形态：页码序列含省略号，点击页码与前后翻页均回调", async () => {
    const onPageChange = mock((_next: number) => {});
    const { container, unmount } = await render(
      React.createElement(ListPagination, {
        page: 5,
        totalPages: 20,
        onPageChange,
        variant: "numbered" as const,
      }),
    );

    expect(container.textContent).toContain("…");
    const pageFour = findButton(container, "4");
    await act(async () => {
      pageFour?.click();
    });
    expect(onPageChange).toHaveBeenCalledWith(4);

    const pageSix = findButton(container, "6");
    await act(async () => {
      pageSix?.click();
    });
    expect(onPageChange).toHaveBeenCalledWith(6);

    const prev = container.querySelector("[aria-label='上一页']");
    await act(async () => {
      (prev as HTMLButtonElement | null)?.click();
    });
    expect(onPageChange).toHaveBeenCalledWith(4);

    const next = container.querySelector("[aria-label='下一页']");
    await act(async () => {
      (next as HTMLButtonElement | null)?.click();
    });
    expect(onPageChange).toHaveBeenCalledWith(6);
    unmount();
  });

  it("总页数 ≤ 1 或 hidden 时不渲染", async () => {
    const single = await render(
      React.createElement(ListPagination, { page: 1, totalPages: 1, onPageChange: () => {} }),
    );
    expect(single.container.textContent).toBe("");
    single.unmount();

    const hidden = await render(
      React.createElement(ListPagination, {
        page: 1,
        totalPages: 5,
        hidden: true,
        onPageChange: () => {},
      }),
    );
    expect(hidden.container.textContent).toBe("");
    hidden.unmount();
  });
});

describe("ConfirmDialog（危险操作确认）", () => {
  it("确认按钮阻止默认关闭并回调 onConfirm", async () => {
    const onConfirm = mock(() => {});
    const onCancel = mock(() => {});
    const { unmount } = await render(
      React.createElement(ConfirmDialog, {
        open: true,
        title: "确定删除此角色？",
        description: "admin",
        confirmLabel: "删除",
        onCancel,
        onConfirm,
      }),
    );

    expect(document.body.textContent).toContain("确定删除此角色？");
    expect(document.body.textContent).toContain("admin");

    const confirm = findButton(document.body, "删除");
    await act(async () => {
      confirm?.click();
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    // 阻止默认关闭：异步删除期间弹窗保留
    expect(document.body.textContent).toContain("确定删除此角色？");
    unmount();
  });

  it("取消按钮与关闭回调 onCancel", async () => {
    const onConfirm = mock(() => {});
    const onCancel = mock(() => {});
    const { unmount } = await render(
      React.createElement(ConfirmDialog, {
        open: true,
        title: "确定删除此组织？",
        confirmLabel: "删除",
        onCancel,
        onConfirm,
      }),
    );

    // 无描述分支
    expect(document.querySelector("[data-slot='alert-dialog-description']")).toBeNull();

    const cancel = findButton(document.body, "取消");
    await act(async () => {
      cancel?.click();
    });
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
    unmount();
  });

  it("进行中：优先 busyLabel，缺省回退字典文案，且确认不再回调", async () => {
    const onConfirm = mock(() => {});
    const busyLabel = await render(
      React.createElement(ConfirmDialog, {
        open: true,
        title: "确定删除？",
        confirmLabel: "删除",
        busyLabel: "删除中…",
        busy: true,
        onCancel: () => {},
        onConfirm,
      }),
    );
    expect(document.body.textContent).toContain("删除中…");
    const busyConfirm = findButton(document.body, "删除中…");
    expect(busyConfirm?.disabled).toBe(true);
    await act(async () => {
      busyConfirm?.click();
    });
    expect(onConfirm).not.toHaveBeenCalled();
    busyLabel.unmount();

    // 缺省 busyLabel 回退 admin-pages.deleting；destructive=false 走默认变体
    const fallback = await render(
      React.createElement(ConfirmDialog, {
        open: true,
        title: "确定启用该用户？",
        confirmLabel: "启用",
        busy: true,
        destructive: false,
        onCancel: () => {},
        onConfirm,
      }),
    );
    expect(document.body.textContent).toContain("删除中...");
    fallback.unmount();
  });

  it("open 为 false 时不渲染内容", async () => {
    const { container, unmount } = await render(
      React.createElement(ConfirmDialog, {
        open: false,
        title: "确定删除？",
        confirmLabel: "删除",
        onCancel: () => {},
        onConfirm: () => {},
      }),
    );
    expect(container.textContent).not.toContain("确定删除？");
    unmount();
  });

  it("children 渲染在内容区（二次输入确认）", async () => {
    const { unmount } = await render(
      React.createElement(
        ConfirmDialog,
        {
          open: true,
          title: "删除规则文件",
          description: "此操作不可恢复。",
          confirmLabel: "删除",
          onCancel: () => {},
          onConfirm: () => {},
        },
        React.createElement("input", { "aria-label": "文件名确认" }),
      ),
    );

    expect(document.querySelector("[data-slot='alert-dialog-content']")?.textContent).toContain("此操作不可恢复。");
    expect(document.querySelector("input[aria-label='文件名确认']")).not.toBeNull();
    unmount();
  });

  it("confirmDisabled 禁用确认按钮且不回调", async () => {
    const onConfirm = mock(() => {});
    const { unmount } = await render(
      React.createElement(ConfirmDialog, {
        open: true,
        title: "删除规则文件",
        confirmLabel: "删除",
        confirmDisabled: true,
        onCancel: () => {},
        onConfirm,
      }),
    );

    const confirm = findButton(document.body, "删除");
    expect(confirm?.disabled).toBe(true);
    await act(async () => {
      confirm?.click();
    });
    expect(onConfirm).not.toHaveBeenCalled();
    unmount();
  });
});

describe("runListAction（写操作统一兜底）", () => {
  it("成功时提示成功文案并执行 onSuccess/onSettled", async () => {
    toastSuccess.mockClear();
    const onSuccess = mock(() => {});
    const onSettled = mock(() => {});
    const ok = await runListAction({
      run: async () => ({ ok: true }),
      successText: "已删除",
      failureText: "删除失败",
      onSuccess,
      onSettled,
    });

    expect(ok).toBe(true);
    expect(toastSuccess).toHaveBeenCalledWith("已删除");
    expect(onSuccess).toHaveBeenCalledTimes(1);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it("服务端失败时优先展示 message，无 message 时回退兜底文案", async () => {
    toastError.mockClear();
    const withMessage = await runListAction({
      run: async () => ({ ok: false, error: { message: "角色名重复" } }),
      successText: "已保存",
      failureText: "保存失败",
    });
    expect(withMessage).toBe(false);
    expect(toastError).toHaveBeenCalledWith("角色名重复");

    const withoutMessage = await runListAction({
      run: async () => ({ ok: false, error: null }),
      successText: "已保存",
      failureText: "保存失败",
    });
    expect(withoutMessage).toBe(false);
    expect(toastError).toHaveBeenCalledWith("保存失败");
  });

  it("传输/鉴权异常不抛出，收敛为失败提示并重置状态", async () => {
    toastError.mockClear();
    const onSettled = mock(() => {});
    const onSuccess = mock(() => {});
    const ok = await runListAction({
      run: async () => {
        throw new Error("network down");
      },
      successText: "已保存",
      failureText: "保存失败",
      onSuccess,
      onSettled,
    });

    expect(ok).toBe(false);
    expect(toastError).toHaveBeenCalledWith("保存失败");
    expect(onSuccess).not.toHaveBeenCalled();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });
});
