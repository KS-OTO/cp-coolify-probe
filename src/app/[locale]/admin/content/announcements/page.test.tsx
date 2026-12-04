/// <reference lib="dom" />

/**
 * 用户故事：
 * US-06（查看公告列表）：作为运营者在 /admin/content/announcements 看到公告全量列表
 * （标题/形式/置顶/状态/时间窗），可关键词搜索与状态筛选，分页浏览；
 * 加载中显示骨架屏，列表为空显示空态，查询失败显示错误态。
 * US-07（新建/编辑公告）：点「新增公告」或行内「编辑」打开表单抽屉（alert/rich 双形态）。
 * US-09（启停/删除公告）：行内启停即时生效并刷新，删除需二次确认；
 * 消费范围角色选项来自系统角色列表（禁用角色带后缀标识，US-08）。
 * 说明：ui/select 为 Radix 组件（Content 仅在 open 时渲染），沿用 preferences 页面既有
 * 测试模式 mock 为渲染 children 的 stub，以断言选中项文案与 onValueChange 接线。
 */
import { describe, it, expect, mock, beforeEach, afterEach } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

try {
  GlobalRegistrator.register();
} catch {
  // Happy DOM 已在其他测试文件中注册
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
globalThis.matchMedia ??= (query: string) =>
  ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  }) as MediaQueryList;

import React, { act } from "react";

import { createRoot } from "react-dom/client";

import type { AnnouncementItem } from "./announcement-form.helpers";

afterEach(() => {
  document.body.innerHTML = "";
});

const dictModule = require("./page.content") as {
  default: { content: { translation: Record<string, Record<string, string>> } };
};
const adminPagesModule = require("@/app/[locale]/admin/admin-pages.content") as {
  default: { content: { translation: Record<string, Record<string, string>> } };
};
const contentDict = dictModule.default.content.translation["zh-CN"];
const adminPagesDict = adminPagesModule.default.content.translation["zh-CN"];

/** stub 收集的 Select props（本页仅一个状态筛选 Select） */
const selectProps: Array<Record<string, unknown>> = [];
/** stub 收集的表单抽屉 props */
const sheetProps: Array<Record<string, unknown>> = [];

const mockList = mock(async () => ({ ok: true, data: { items: [], total: 0 } }) as never);
const mockListRoles = mock(async () => ({ ok: true, data: [] }) as never);
const mockToggle = mock(async () => ({ ok: true }) as never);
const mockDelete = mock(async () => ({ ok: true }) as never);
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, prefetch: () => {} }),
  useSearchParams: () => ({ get: () => null }),
}));
mock.module("intlayer", () => ({ getLocalizedUrl: (path: string) => path }));
mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) => {
    if (key === "admin-announcements") return contentDict;
    if (key === "admin-pages") return adminPagesDict;
    return {};
  },
}));

mock.module("@/actions/content", () => ({
  adminListAnnouncements: mockList,
  adminToggleAnnouncementActive: mockToggle,
  adminDeleteAnnouncement: mockDelete,
}));
mock.module("@/actions/roles", () => ({
  adminListRoles: mockListRoles,
  adminListRoleOptions: mockListRoles,
}));
mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));

mock.module("@/app/[locale]/admin/content/announcements/announcement-form-sheet", () => ({
  AnnouncementFormSheet: (props: Record<string, unknown>) => {
    sheetProps.push(props);
    return <div data-slot="announcement-form-sheet" data-open={String(props.open)} />;
  },
}));

mock.module("@/components/semantic/EmptyState", () => ({
  default: ({ type, description }: { type: string; description?: string }) => (
    <div data-slot="empty-state" data-type={type}>
      {description}
    </div>
  ),
}));

mock.module("@/components/ui/select", () => {
  const ReactNS = require("react");
  const stub =
    (slot: string) =>
    ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) =>
      ReactNS.createElement("div", { ...props, "data-slot": slot }, children as React.ReactNode);
  return {
    Select: (props: Record<string, unknown>) => {
      selectProps.push(props);
      // 过滤组件专有 props，避免 React 将其透传到 DOM 节点
      const rest = { ...props };
      delete rest.onValueChange;
      return stub("select")(rest);
    },
    SelectTrigger: stub("select-trigger"),
    SelectValue: stub("select-value"),
    SelectContent: stub("select-content"),
    SelectItem: stub("select-item"),
  };
});

const { default: AnnouncementsPage } = await import("./page");

/** 构造列表行数据（仅覆盖用例关心的字段，其余取默认值） */
function row(overrides: Partial<AnnouncementItem> & Pick<AnnouncementItem, "id" | "title">): AnnouncementItem {
  return {
    contentType: "alert",
    content: "",
    alertVariant: null,
    isPinned: false,
    channels: ["web"],
    visibleToRoles: null,
    isActive: true,
    startsAt: null,
    endsAt: null,
    status: "active",
    createdAt: "2026-07-01T00:00:00.000Z",
    ...overrides,
  };
}

const PINNED_ACTIVE = row({
  id: "an1",
  title: "系统维护通知",
  alertVariant: "warning",
  isPinned: true,
  startsAt: "2026-08-01T00:00:00.000Z",
});
const UNPINNED_INACTIVE = row({
  id: "an2",
  title: "版本更新说明",
  contentType: "rich",
  isActive: false,
  endsAt: "2026-09-01T00:00:00.000Z",
  status: "inactive",
});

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

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

/** 分页控件（统一 ListPagination 渲染为 button[aria-label]） */
function findPageControl(root: ParentNode, label: string): HTMLElement {
  const el = root.querySelector<HTMLElement>(`[aria-label='${label}']`);
  if (!el) throw new Error(`page control not found: ${label}`);
  return el;
}

/** 弹层 portal 选择器：表单用 role="dialog"，危险确认统一为 ConfirmDialog 的 role="alertdialog" */
const DIALOG_SELECTOR = '[role="dialog"], [role="alertdialog"]';

/** 在弹层内按键名查找按钮 */
function findDialogButton(text: string): HTMLButtonElement {
  const btn = Array.from(document.body.querySelectorAll(`${DIALOG_SELECTOR} button`)).find((b) =>
    b.textContent?.includes(text),
  );
  if (!btn) throw new Error(`dialog button not found: ${text}`);
  return btn as HTMLButtonElement;
}

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  selectProps.length = 0;
  sheetProps.length = 0;
  mockList.mockReset();
  mockListRoles.mockReset();
  mockToggle.mockReset();
  mockDelete.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockList.mockResolvedValue({ ok: true, data: { items: [], total: 0 } } as never);
  mockListRoles.mockResolvedValue({ ok: true, data: [] } as never);
  mockToggle.mockResolvedValue({ ok: true } as never);
  mockDelete.mockResolvedValue({ ok: true } as never);
});

describe("公告管理页（US-06 列表 / US-07 表单 / US-09 启停删除）", () => {
  it("首次渲染显示骨架屏，随后渲染公告表格（置顶 / 状态 / 时间窗）", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: { items: [PINNED_ACTIVE, UNPINNED_INACTIVE], total: 2 },
    } as never);
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));

    expect(container.querySelector("[data-slot='skeleton']")).not.toBeNull();
    expect(container.querySelector("[data-slot='table']")).toBeNull();

    await act(async () => {});
    expect(mockList).toHaveBeenCalledWith({ page: 1, pageSize: 20, search: "", status: "all" });
    expect(container.querySelector("[data-slot='table']")).not.toBeNull();
    expect(container.querySelectorAll("[data-slot='table-row']").length).toBe(3); // 表头 + 2 行
    expect(container.textContent).toContain("系统维护通知");
    expect(container.textContent).toContain(contentDict.contentTypeAlert);
    expect(container.textContent).toContain(contentDict.contentTypeRich);
    expect(container.textContent).toContain(contentDict.statusActive);
    expect(container.textContent).toContain(contentDict.statusInactive);
    // 停用行显示「启用」，启用行显示「停用」
    expect(container.textContent).toContain(contentDict.actionsEnable);
    expect(container.textContent).toContain(contentDict.actionsDisable);
    // 时间窗：有限起点 + 无终点 → ∞
    expect(container.textContent).toContain("2026-08-01T00:00:00.000Z ~ ∞");
    expect(container.textContent).toContain("∞ ~ 2026-09-01T00:00:00.000Z");
    unmount();
  });

  it("列表为空时展示空态", async () => {
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});

    expect(container.querySelector("[data-slot='empty-state']")?.getAttribute("data-type")).toBe("empty");
    unmount();
  });

  it("查询失败时展示错误态：业务错误透传 message，异常回落字典文案", async () => {
    mockList.mockResolvedValue({
      ok: false,
      error: { code: "INTERNAL", message: "数据库不可用" },
    } as never);
    const first = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});
    expect(first.container.querySelector("[data-slot='empty-state']")?.getAttribute("data-type")).toBe("error");
    expect(first.container.textContent).toContain("数据库不可用");
    first.unmount();

    mockList.mockRejectedValue(new Error("boom") as never);
    const second = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});
    expect(second.container.textContent).toContain("查询失败");
    second.unmount();
  });

  it("角色查询抛异常时同样收敛为错误态（不伪装成空列表）", async () => {
    mockListRoles.mockRejectedValue(new Error("boom") as never);
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});

    expect(container.querySelector("[data-slot='empty-state']")?.getAttribute("data-type")).toBe("error");
    expect(container.textContent).toContain("查询失败");
    unmount();
  });

  it("角色选项来自系统角色列表（禁用角色带后缀标识）；查询失败时保持为空", async () => {
    mockListRoles.mockResolvedValue({
      ok: true,
      data: [
        { name: "admin", enabled: true },
        { name: "user", enabled: false },
      ],
    } as never);
    const first = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});
    expect(sheetProps[sheetProps.length - 1].roleOptions).toEqual([
      { name: "admin", label: "admin" },
      { name: "user", label: `user${contentDict.formRoleDisabled}` },
    ]);
    first.unmount();

    mockListRoles.mockResolvedValue({ ok: false, error: { message: "无权限" } } as never);
    const second = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});
    expect(sheetProps[sheetProps.length - 1].roleOptions).toEqual([]);
    second.unmount();
  });

  it("搜索框回车触发查询并重置到第 1 页（IME 组合期间不触发）", async () => {
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});
    const input = container.querySelector<HTMLInputElement>("input") as HTMLInputElement;

    await act(async () => {
      setInputValue(input, "维护");
    });
    // IME 组合中：Enter 不提交
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, isComposing: true }));
    });
    expect(mockList).toHaveBeenCalledTimes(1);

    await act(async () => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    await act(async () => {});
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(mockList).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "维护",
      status: "all",
    });
    unmount();
  });

  it("状态筛选触发带 status 的查询；重置按钮清空搜索与状态筛选", async () => {
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});

    await act(async () => {
      (selectProps[0].onValueChange as (v: string) => void)("expired");
    });
    await act(async () => {});
    expect(mockList).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: "", status: "expired" });

    const input = container.querySelector<HTMLInputElement>("input") as HTMLInputElement;
    await act(async () => {
      setInputValue(input, "维护");
    });
    await act(async () => {
      findButton(container, "重置").click();
    });
    await act(async () => {});
    expect(mockList).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: "", status: "all" });
    unmount();
  });

  it("启停公告：成功提示并刷新列表；失败时提示错误信息", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [PINNED_ACTIVE], total: 1 } } as never);
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});

    await act(async () => {
      findButton(container, contentDict.actionsDisable).click();
    });
    await act(async () => {});
    expect(mockToggle).toHaveBeenCalledWith("an1", false);
    expect(mockToastSuccess).toHaveBeenCalledWith(contentDict.toggled);
    expect(mockList).toHaveBeenCalledTimes(2);

    mockToggle.mockResolvedValue({ ok: false, error: { message: "并发冲突" } } as never);
    await act(async () => {
      findButton(container, contentDict.actionsDisable).click();
    });
    await act(async () => {});
    expect(mockToastError).toHaveBeenCalledWith("并发冲突");
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("删除公告：Dialog 二次确认后删除并刷新", async () => {
    mockList
      .mockResolvedValueOnce({ ok: true, data: { items: [PINNED_ACTIVE], total: 1 } })
      .mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});

    await act(async () => {
      findButton(container, contentDict.actionsDelete).click();
    });
    expect(document.body.textContent).toContain(contentDict.deleteConfirm);

    await act(async () => {
      findDialogButton(contentDict.actionsDelete).click();
    });
    await act(async () => {});
    expect(mockDelete).toHaveBeenCalledWith("an1");
    expect(mockToastSuccess).toHaveBeenCalledWith(contentDict.deleted);
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("删除失败时提示错误信息；取消按钮关闭确认框", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [PINNED_ACTIVE], total: 1 } } as never);
    mockDelete.mockResolvedValue({ ok: false, error: { message: "该公告被 Banner 引用" } } as never);
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});

    await act(async () => {
      findButton(container, contentDict.actionsDelete).click();
    });
    await act(async () => {
      findDialogButton(contentDict.actionsDelete).click();
    });
    expect(mockToastError).toHaveBeenCalledWith("该公告被 Banner 引用");

    // 统一确认弹窗没有关闭叉，Esc 关闭（等价遮罩关闭）
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(document.body.querySelector(DIALOG_SELECTOR)).toBeNull();

    // 再次打开，用取消按钮关闭
    await act(async () => {
      findButton(container, contentDict.actionsDelete).click();
    });
    await act(async () => {
      findDialogButton("取消").click();
    });
    expect(document.body.querySelector(DIALOG_SELECTOR)).toBeNull();
    unmount();
  });

  it("分页：下一页/上一页按页码重新查询", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [PINNED_ACTIVE], total: 45 } } as never);
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});
    expect(container.textContent).toContain("1 / 3");

    await act(async () => {
      findPageControl(container, "下一页").click();
    });
    await act(async () => {});
    expect(mockList).toHaveBeenLastCalledWith({
      page: 2,
      pageSize: 20,
      search: "",
      status: "all",
    });
    expect(container.textContent).toContain("2 / 3");

    await act(async () => {
      findPageControl(container, "上一页").click();
    });
    await act(async () => {});
    expect(mockList).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "",
      status: "all",
    });
    unmount();
  });

  it("表单抽屉：新增/编辑打开并携带行数据，保存后刷新列表，可关闭", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [PINNED_ACTIVE], total: 1 } } as never);
    const { container, unmount } = renderComponent(React.createElement(AnnouncementsPage));
    await act(async () => {});
    expect(sheetProps[sheetProps.length - 1].open).toBe(false);

    await act(async () => {
      findButton(container, contentDict.add).click();
    });
    expect(sheetProps[sheetProps.length - 1].open).toBe(true);
    expect(sheetProps[sheetProps.length - 1].editing).toBeNull();

    await act(async () => {
      findButton(container, contentDict.actionsEdit).click();
    });
    expect(sheetProps[sheetProps.length - 1].editing).toEqual(PINNED_ACTIVE);

    const sheet = sheetProps[sheetProps.length - 1];
    await act(async () => {
      (sheet.onSaved as () => void)();
    });
    await act(async () => {});
    expect(mockList).toHaveBeenCalledTimes(2);

    await act(async () => {
      (sheet.onOpenChange as (open: boolean) => void)(false);
    });
    expect(sheetProps[sheetProps.length - 1].open).toBe(false);
    unmount();
  });
});
