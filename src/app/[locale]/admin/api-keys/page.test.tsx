/// <reference lib="dom" />

/**
 * 用户故事：
 * A06 Admin API Key 管理页：
 * 作为管理员访问 API Key 管理页时，应看到全平台 Key 列表
 * （用户/名称/前缀/状态/过期时间/最近使用），可搜索；
 * 吊销任意用户 Key 需 AlertDialog 二次确认，成功/失败均有反馈；
 * 加载中显示骨架屏，列表为空显示空态，加载失败显示错误态并可重试。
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

const mockList = mock(async () => ({ ok: true, data: { items: [], total: 0 } }));
const mockRevoke = mock(async () => ({ ok: true }));
const mockDelete = mock(async () => ({ ok: true }));
const mockRenew = mock(async () => ({ ok: true }));
const mockToastSuccess = mock(() => {});
const mockToastError = mock(() => {});

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) => {
    if (key === "admin-api-keys") {
      return {
        title: "API Key 管理",
        searchPlaceholder: "搜索名称 / 前缀 / 用户 / 组织 / 创建人",
        searchAria: "搜索",
        colOwnerType: "归属",
        colOwner: "用户 / 组织",
        ownerUser: "用户",
        ownerOrganization: "组织",
        ownerUnknown: "未知用户",
        creatorLabel: "创建人",
        creatorUnknown: "创建人未知",
        colName: "名称",
        colPrefix: "前缀",
        colStatus: "状态",
        colExpires: "过期时间",
        colLastUsed: "最近使用",
        colActions: "操作",
        statusActive: "启用",
        statusRevoked: "已吊销",
        neverExpires: "永不过期",
        neverUsed: "从未使用",
        actionRevoke: "吊销",
        actionRenew: "续期",
        actionDelete: "删除",
        confirmRevokeTitle: "确认吊销此 API Key？",
        confirmRevokeDesc: "吊销后该 Key 将立即失效，且无法恢复。",
        cancel: "取消",
        revoking: "吊销中...",
        msgRevoked: "已吊销",
        msgRevokeFailed: "吊销失败",
        msgLoadFailed: "查询失败",
        statusExpired: "已过期",
        confirmDeleteTitle: "确认删除此 API Key？",
        confirmDeleteDesc: "删除后无法恢复，仅已吊销的 Key 可删除。",
        deleting: "删除中...",
        msgDeleted: "已删除",
        confirmRenewTitle: "确认为此 API Key 续期？",
        confirmRenewDesc: "过期时间将重置为一年后（自当前时间起算）。",
        renewing: "续期中...",
        msgRenewed: "已续期",
        msgRenewFailed: "续期失败",
        msgDeleteFailed: "删除失败",
      };
    }
    if (key === "admin-pages") {
      return {
        "admin-pages.previousPage": "上一页",
        "admin-pages.nextPage": "下一页",
      };
    }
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
        "semantic.loading": "加载中...",
        "semantic.retry": "重试",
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

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mock(() => {}), push: mock(() => {}), prefetch: mock(() => {}) }),
  useSearchParams: () => ({ get: () => null }),
}));
mock.module("intlayer", () => ({ getLocalizedUrl: (path: string) => path }));

mock.module("@/actions/api-keys", () => ({
  adminListApiKeys: mockList,
  adminRevokeApiKey: mockRevoke,
  adminRenewApiKey: mockRenew,
  adminDeleteApiKey: mockDelete,
}));
mock.module("sonner", () => ({ toast: { success: mockToastSuccess, error: mockToastError } }));
mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (d: Date) => d.toISOString(),
    formatNumber: (n: number) => String(n),
    formatRelativeTime: () => "recent",
  }),
}));

const { default: AdminApiKeysPage } = await import("./page");

const ACTIVE_KEY = {
  id: "k1",
  configId: "default",
  referenceId: "u1",
  createdBy: "u1",
  organizationId: null,
  organizationName: null,
  owner: { id: "u1", name: "张三", email: "zhangsan@example.com" },
  name: "生产环境",
  prefix: "otb_live_abcd",
  status: "active",
  createdVia: "manual",
  expiresAt: "2030-01-01T00:00:00.000Z",
  lastUsedAt: "2026-01-01T00:00:00.000Z",
  createdAt: "2025-12-01T00:00:00.000Z",
  revokedAt: null,
};
const REVOKED_KEY = {
  id: "k2",
  configId: "default",
  referenceId: "u2",
  createdBy: null,
  organizationId: null,
  organizationName: null,
  owner: { id: "u2", name: "李四", email: null },
  name: "测试环境",
  prefix: "otb_live_efgh",
  status: "revoked",
  createdVia: "api",
  expiresAt: null,
  lastUsedAt: null,
  createdAt: "2025-11-01T00:00:00.000Z",
  revokedAt: "2026-02-01T00:00:00.000Z",
};
const ORG_KEY = {
  id: "k3",
  configId: "organization",
  referenceId: "org-1",
  createdBy: "u3",
  organizationId: "org-1",
  organizationName: "华东研发中心",
  owner: { id: "u3", name: "王五", email: "wangwu@example.com" },
  name: "组织部署",
  prefix: "otb_live_ijkl",
  status: "active",
  createdVia: "manual",
  expiresAt: null,
  lastUsedAt: null,
  createdAt: "2025-10-01T00:00:00.000Z",
  revokedAt: null,
};
const ORG_KEY_NO_CREATOR = {
  ...ORG_KEY,
  id: "k4",
  createdBy: null,
  owner: null,
};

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

function setInputValue(el: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}

function findButton(root: ParentNode, text: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

/** 按 aria-label 查找按钮（图标按钮无文本内容） */
function findButtonByAria(root: ParentNode, label: string): HTMLButtonElement {
  const btn = Array.from(root.querySelectorAll("button")).find((b) => b.getAttribute("aria-label") === label);
  expect(btn).toBeTruthy();
  return btn as HTMLButtonElement;
}

/** 在 Radix AlertDialog portal（role="alertdialog"）内按文本找按钮 */
function findDialogButton(text: string): HTMLButtonElement {
  const dialogs = Array.from(document.body.querySelectorAll('[role="alertdialog"]'));
  for (const dialog of dialogs) {
    const btn = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent?.includes(text));
    if (btn) return btn as HTMLButtonElement;
  }
  throw new Error(`dialog button not found: ${text}`);
}

beforeEach(() => {
  mockList.mockReset();
  mockRevoke.mockReset();
  mockToastSuccess.mockReset();
  mockToastError.mockReset();
  mockList.mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
  mockRevoke.mockResolvedValue({ ok: true });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("AdminApiKeysPage（A06 API Key 管理）", () => {
  it("首次渲染显示骨架屏，随后渲染 Key 表格（含用户名与状态）", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: { items: [ACTIVE_KEY, REVOKED_KEY], total: 2 },
    });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    // 加载中：骨架屏存在、表格未渲染
    expect(container.querySelector("[data-slot='skeleton']")).not.toBeNull();
    expect(container.querySelector("[data-slot='table']")).toBeNull();
    await act(async () => {});
    expect(mockList).toHaveBeenCalledTimes(1);
    expect(container.querySelector("[data-slot='table']")).not.toBeNull();
    expect(container.textContent).toContain("张三");
    expect(container.textContent).toContain("zhangsan@example.com");
    expect(container.textContent).toContain("生产环境");
    expect(container.textContent).toContain("otb_live_abcd");
    expect(container.textContent).toContain("启用");
    expect(container.textContent).toContain("已吊销");
    expect(container.textContent).toContain("永不过期");
    expect(container.textContent).toContain("从未使用");
    unmount();
  });

  it("组织 Key 展示「组织」徽标、组织名与创建人；缺签发人显示明确占位", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: { items: [ORG_KEY, ORG_KEY_NO_CREATOR], total: 2 },
    });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    expect(container.textContent).toContain("组织");
    expect(container.textContent).toContain("华东研发中心");
    expect(container.textContent).toContain("王五");
    expect(container.textContent).toContain("创建人未知");
    unmount();
  });

  it("仅 active 行显示吊销按钮", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: { items: [ACTIVE_KEY, REVOKED_KEY], total: 2 },
    });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    const revokeButtons = Array.from(container.querySelectorAll("button")).filter((b) =>
      b.textContent?.includes("吊销"),
    );
    expect(revokeButtons.length).toBe(1);
    unmount();
  });

  it("列表为空时展示空态", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    expect(container.textContent).toContain("暂无数据");
    unmount();
  });

  it("搜索无结果时展示 no-result 空态", async () => {
    mockList.mockResolvedValue({ ok: true, data: { items: [], total: 0 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    const input = container.querySelector<HTMLInputElement>("input");
    await act(async () => {
      setInputValue(input as HTMLInputElement, "不存在的 Key");
    });
    await act(async () => {
      findButtonByAria(container, "搜索").click();
    });
    expect(mockList).toHaveBeenLastCalledWith({
      page: 1,
      pageSize: 20,
      search: "不存在的 Key",
    });
    await act(async () => {});
    expect(container.textContent).toContain("未找到匹配结果");
    unmount();
  });

  it("加载失败时展示错误态，点击重试后恢复", async () => {
    mockList
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ ok: true, data: { items: [ACTIVE_KEY], total: 1 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    expect(container.textContent).toContain("查询失败");
    expect(container.textContent).toContain("重试");
    await act(async () => {
      findButton(container, "重试").click();
    });
    await act(async () => {});
    expect(mockList).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("生产环境");
    unmount();
  });

  it("接口返回失败结果时展示错误态（非异常路径）", async () => {
    mockList.mockResolvedValue({ ok: false, error: { code: "INTERNAL_ERROR", message: "读取失败" } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    expect(container.textContent).toContain("查询失败");
    expect(container.textContent).not.toContain("暂无权限");
    unmount();
  });

  it("权限不足时展示禁止访问空态且不提供重试", async () => {
    mockList.mockResolvedValue({ ok: false, error: { code: "FORBIDDEN", message: "无权限" } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    expect(container.textContent).toContain("暂无权限");
    expect(container.textContent).not.toContain("重试");
    unmount();
  });
  it("吊销 Key：AlertDialog 二次确认后调用 adminRevokeApiKey 并刷新列表", async () => {
    mockList
      .mockResolvedValueOnce({ ok: true, data: { items: [ACTIVE_KEY], total: 1 } })
      .mockResolvedValueOnce({ ok: true, data: { items: [], total: 0 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    // 点击行内吊销按钮 → 弹出确认框
    await act(async () => {
      findButton(container, "吊销").click();
    });
    expect(document.body.textContent).toContain("确认吊销此 API Key？");
    expect(document.body.textContent).toContain("吊销后该 Key 将立即失效，且无法恢复。");
    await act(async () => {
      findDialogButton("吊销").click();
    });
    expect(mockRevoke).toHaveBeenCalledWith({ id: "k1" });
    expect(mockToastSuccess).toHaveBeenCalledWith("已吊销");
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("吊销失败时 toast 错误", async () => {
    mockRevoke.mockResolvedValue({ ok: false, error: { code: "NOT_FOUND", message: "不存在" } });
    mockList.mockResolvedValue({ ok: true, data: { items: [ACTIVE_KEY], total: 1 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    await act(async () => {
      findButton(container, "吊销").click();
    });
    await act(async () => {
      findDialogButton("吊销").click();
    });
    expect(mockRevoke).toHaveBeenCalledWith({ id: "k1" });
    expect(mockToastError).toHaveBeenCalledWith("不存在");
    unmount();
  });

  it("吊销接口异常时 toast 兜底错误", async () => {
    mockRevoke.mockRejectedValue(new Error("boom"));
    mockList.mockResolvedValue({ ok: true, data: { items: [ACTIVE_KEY], total: 1 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    await act(async () => {
      findButton(container, "吊销").click();
    });
    await act(async () => {
      findDialogButton("吊销").click();
    });
    expect(mockToastError).toHaveBeenCalledWith("吊销失败");
    unmount();
  });

  it("已吊销行显示删除按钮，active 行不显示", async () => {
    mockList.mockResolvedValue({
      ok: true,
      data: { items: [ACTIVE_KEY, REVOKED_KEY], total: 2 },
    });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    const deleteButtons = Array.from(container.querySelectorAll("button")).filter(
      (b) => b.textContent?.trim() === "删除",
    );
    expect(deleteButtons.length).toBe(1);
    unmount();
  });

  it("删除已吊销 Key：二次确认后调用 adminDeleteApiKey 并刷新列表", async () => {
    mockList
      .mockResolvedValueOnce({ ok: true, data: { items: [REVOKED_KEY], total: 1 } })
      .mockResolvedValueOnce({ ok: true, data: { items: [], total: 0 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    await act(async () => {
      findButton(container, "删除").click();
    });
    expect(document.body.textContent).toContain("确认删除此 API Key？");
    expect(document.body.textContent).toContain("删除后无法恢复");
    await act(async () => {
      findDialogButton("删除").click();
    });
    expect(mockDelete).toHaveBeenCalledWith({ id: "k2" });
    expect(mockToastSuccess).toHaveBeenCalledWith("已删除");
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("未吊销 Key 删除失败（服务端 NOT_FOUND）→ toast 透传 message", async () => {
    mockDelete.mockResolvedValue({ ok: false, error: { code: "NOT_FOUND", message: "API Key 不存在或未吊销" } });
    mockList.mockResolvedValue({ ok: true, data: { items: [REVOKED_KEY], total: 1 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    await act(async () => {
      findButton(container, "删除").click();
    });
    await act(async () => {
      findDialogButton("删除").click();
    });
    expect(mockToastError).toHaveBeenCalledWith("API Key 不存在或未吊销");
    unmount();
  });

  it("过期 Key（expiresAt 已过）显示「已过期」且仍可吊销", async () => {
    const EXPIRED_KEY = {
      ...ACTIVE_KEY,
      id: "k9",
      expiresAt: "2020-01-01T00:00:00.000Z",
    };
    mockList.mockResolvedValue({ ok: true, data: { items: [EXPIRED_KEY], total: 1 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    expect(container.textContent).toContain("已过期");
    const revokeButtons = Array.from(container.querySelectorAll("button")).filter((b) =>
      b.textContent?.includes("吊销"),
    );
    expect(revokeButtons.length).toBe(1);
    unmount();
  });

  it("续期 Key：二次确认后调用 adminRenewApiKey 并刷新列表", async () => {
    mockList
      .mockResolvedValueOnce({ ok: true, data: { items: [ACTIVE_KEY], total: 1 } })
      .mockResolvedValueOnce({ ok: true, data: { items: [], total: 0 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});
    await act(async () => {
      findButton(container, "续期").click();
    });
    expect(document.body.textContent).toContain("确认为此 API Key 续期？");
    expect(document.body.textContent).toContain("过期时间将重置为一年后");
    await act(async () => {
      findDialogButton("续期").click();
    });
    expect(mockRenew).toHaveBeenCalledWith({ id: "k1" });
    expect(mockToastSuccess).toHaveBeenCalledWith("已续期");
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("输入关键字并提交后按搜索条件重新取数", async () => {
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});

    const input = container.querySelector("input");
    expect(input).toBeTruthy();
    act(() => setInputValue(input as HTMLInputElement, "demo"));
    expect((input as HTMLInputElement).value).toBe("demo");

    const form = container.querySelector("form");
    expect(form).toBeTruthy();
    await act(async () => {
      form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockList).toHaveBeenLastCalledWith({ page: 1, pageSize: 20, search: "demo" });
    unmount();
  });

  it("分页：点击下一页按第 2 页取数", async () => {
    mockList.mockResolvedValueOnce({ ok: true, data: { items: [ACTIVE_KEY], total: 45 } });
    const { container, unmount } = renderComponent(React.createElement(AdminApiKeysPage));
    await act(async () => {});

    const next = findButtonByAria(container, "下一页");
    await act(async () => {
      next.click();
    });

    expect(mockList).toHaveBeenLastCalledWith({ page: 2, pageSize: 20, search: undefined });
    unmount();
  });
});
