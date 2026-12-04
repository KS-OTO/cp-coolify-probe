/// <reference lib="dom" />

/**
 * A12「APP 用户」列表视图测试。
 *
 * 覆盖：行渲染（设备计数 / 同意聚合 / 策略徽标 / 相对时间）、
 * URL 驱动筛选（搜索提交写回 `q` 并清游标）、无权限与错误态、
 * 空态与筛选空态的分流、加载更多、总数封顶。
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

import * as intlayerActual from "intlayer";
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

const mockList = mock(async (_input?: unknown) => ({
  items: [] as unknown[],
  total: 0,
  totalCapped: false,
  nextCursor: null as string | null,
}));
const mockReplace = mock((_url: string) => {});
const mockPush = mock((_url: string) => {});
let currentParams = new URLSearchParams("");

/** 行 fixture（`appAccountsAdmin.list` items 形态） */
const ROW = {
  accountId: "acc_demo01",
  displayName: "Alice 王",
  emailMasked: "a***@example.com",
  locale: "zh-CN",
  timezone: "Asia/Shanghai",
  idpIssuer: "https://auth.example.com",
  lastAuthAt: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
  createdAt: "2026-10-01T00:00:00.000Z",
  activeDevices: 2,
  totalDevices: 3,
  policyId: "pol_demo01",
  policyName: "主策略",
  policyStatus: "active" as const,
  grantedConsents: 2,
  revokedConsents: 1,
  unsetConsents: 0,
};

const v = (s: string) => ({ value: s });

const DICT = {
  title: v("APP 用户"),
  description: v("APP 端登录账号概览"),
  goToStaffUsers: v("员工账号管理"),
  loading: v("加载中…"),
  retry: v("重试"),
  forbiddenTitle: v("无权查看 APP 用户"),
  forbiddenDesc: v("需要权限"),
  errorTitle: v("加载失败"),
  errorDesc: v("稍后重试"),
  emptyTitle: v("还没有 APP 账号"),
  emptyDesc: v("首次登录后出现"),
  noResultTitle: v("没有符合条件的账号"),
  noResultDesc: v("放宽筛选"),
  clearFilters: v("清除筛选"),
  searchPlaceholder: v("账号 ID / 展示名 / 邮箱"),
  filterConsent: v("统计同意"),
  consentAll: v("全部"),
  consentGranted: v("已授权"),
  consentRevoked: v("已撤回"),
  consentNone: v("未表态"),
  filterPolicy: v("防护配置"),
  policyAll: v("全部"),
  filterFrom: v("建档起"),
  filterTo: v("建档止"),
  colAccountId: v("账号 ID"),
  colDisplayName: v("展示名"),
  colEmail: v("邮箱"),
  colDevices: v("设备(活跃/总)"),
  colPolicy: v("防护配置"),
  colConsent: v("统计同意"),
  colIdp: v("身份源"),
  colLastAuth: v("最后认证"),
  colCreatedAt: v("建档时间"),
  colActions: v("操作"),
  actionView: v("查看"),
  copy: v("复制"),
  unnamed: v("未命名"),
  policyActive: v("启用中"),
  policyArchived: v("已停用"),
  policyNone: v("无"),
  consentSummaryGranted: v("授权"),
  consentSummaryRevoked: v("撤回"),
  notDeclared: v("未表态"),
  neverAuthed: v("从未认证"),
  totalCount: v("共"),
  totalCappedSuffix: v(" 条（已达上限）"),
  loadMore: v("加载更多"),
};

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush, refresh: () => {} }),
  useSearchParams: () => currentParams,
  usePathname: () => "/admin/app-accounts",
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (value: Date) => value.toISOString(),
    formatNumber: (value: number) => String(value),
    formatRelativeTime: () => "3 小时前",
  }),
}));

mock.module("@/lib/api/client", () => ({
  client: { appAccountsAdmin: { list: mockList } },
}));

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => (key === "admin-app-accounts" ? DICT : {}),
  useLocale: () => ({ locale: "en" }),
}));

mock.module("intlayer", () => ({
  ...intlayerActual,
  getLocalizedUrl: (path: string, locale: string) => `/${locale}${path}`,
}));

/** Radix Select 桩：按触发器 id 记录 onValueChange，绕过无法直接点开的 listbox */
const selectHandlers = new Map<string, (value: string) => void>();

mock.module("@/components/ui/select", () => ({
  Select: (props: { value?: string; onValueChange?: (value: string) => void; children?: React.ReactNode }) => {
    const children = React.Children.toArray(props.children);
    const trigger = children.find((child): child is React.ReactElement<{ id?: string }> => React.isValidElement(child));
    if (props.onValueChange) selectHandlers.set(trigger?.props.id ?? "", props.onValueChange);
    return React.createElement("div", { "data-select-value": String(props.value) }, props.children);
  },
  SelectTrigger: (props: React.PropsWithChildren<{ id?: string }>) =>
    React.createElement("span", { id: props.id }, props.children),
  SelectValue: () => null,
  SelectContent: (props: React.PropsWithChildren) => React.createElement(React.Fragment, null, props.children),
  SelectItem: (props: React.PropsWithChildren) => React.createElement(React.Fragment, null, props.children),
}));

// 动态导入例外：mock.module 必须先于被测模块加载注册。
const { AppAccountsView, readFilters, toListInput } = await import("./admin-view");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(AppAccountsView));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

const flush = () => act(async () => {});

beforeEach(() => {
  mockList.mockReset();
  mockReplace.mockReset();
  mockPush.mockReset();
  currentParams = new URLSearchParams("");
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("readFilters", () => {
  it("非法 sort/order/consent 回退默认值", () => {
    const filters = readFilters(new URLSearchParams("sort=bogus&order=sideways&consent=maybe"));
    expect(filters.sort).toBe("lastAuthAt");
    expect(filters.order).toBe("desc");
    expect(filters.consent).toBe("all");
    expect(filters.cursor).toBeNull();
  });

  it("保留合法值与游标", () => {
    const filters = readFilters(new URLSearchParams("sort=createdAt&order=asc&consent=granted&cursor=abc"));
    expect(filters.sort).toBe("createdAt");
    expect(filters.order).toBe("asc");
    expect(filters.consent).toBe("granted");
    expect(filters.cursor).toBe("abc");
  });
});

describe("toListInput", () => {
  it("all 与空值不下发，短于 2 字符的 q 丢弃", () => {
    const input = toListInput(readFilters(new URLSearchParams("q=a&consent=all&policy=all")));
    expect(input.q).toBeUndefined();
    expect(input.consent).toBeUndefined();
    expect(input.policy).toBeUndefined();
    expect(input.limit).toBe(20);
    expect(input.cursor).toBeUndefined();
  });

  it("日期转 ISO、游标透传", () => {
    const input = toListInput(readFilters(new URLSearchParams("from=2026-11-01&to=2026-11-20")), "cur1");
    expect(input.from).toBe(new Date("2026-11-01").toISOString());
    expect(input.to).toBe(new Date("2026-11-20").toISOString());
    expect(input.cursor).toBe("cur1");
  });

  it("非 all 的 consent/policy 下发枚举", () => {
    const input = toListInput(readFilters(new URLSearchParams("consent=granted&policy=archived")));
    expect(input.consent).toBe("granted");
    expect(input.policy).toBe("archived");
  });
});

describe("AppAccountsView", () => {
  it("渲染行：设备计数、策略徽标、同意聚合、相对时间、身份源", async () => {
    mockList.mockResolvedValue({ items: [ROW], total: 1, totalCapped: false, nextCursor: null });
    const { container, unmount } = render();
    await flush();

    const text = container.textContent ?? "";
    expect(text).toContain("acc_demo01");
    expect(text).toContain("Alice 王");
    expect(text).toContain("a***@example.com");
    expect(text).toContain("2 / 3");
    expect(text).toContain("启用中");
    expect(text).toContain("授权 2 · 撤回 1");
    expect(text).toContain("3 小时前");
    expect(text).toContain("auth.example.com");
    expect(text).toContain("共 1");
    unmount();
  });

  it("无策略、无同意、未认证走占位文案", async () => {
    mockList.mockResolvedValue({
      items: [
        {
          ...ROW,
          displayName: null,
          policyId: null,
          policyStatus: null,
          lastAuthAt: null,
          grantedConsents: 0,
          revokedConsents: 0,
          unsetConsents: 3,
        },
      ],
      total: 1,
      totalCapped: false,
      nextCursor: null,
    });
    const { container, unmount } = render();
    await flush();

    const text = container.textContent ?? "";
    expect(text).toContain("未命名");
    expect(text).toContain("无");
    expect(text).toContain("未表态");
    expect(text).toContain("从未认证");
    unmount();
  });

  it("搜索提交写回 URL 并清游标；短于 2 字符清空 q", async () => {
    mockList.mockResolvedValue({ items: [ROW], total: 1, totalCapped: false, nextCursor: null });
    currentParams = new URLSearchParams("cursor=cur1");
    const { container, unmount } = render();
    await flush();

    const input = container.querySelector("input[type='search'], input") as HTMLInputElement | null;
    expect(input).toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "alice");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const form = container.querySelector("form");
    expect(form).toBeTruthy();
    act(() => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(mockReplace).toHaveBeenCalled();
    const url = mockReplace.mock.calls.at(-1)?.[0] as string;
    expect(url).toContain("q=alice");
    expect(url).not.toContain("cursor=");

    act(() => {
      setter?.call(input, "a");
      input!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(mockReplace.mock.calls.at(-1)?.[0]).not.toContain("q=");
    unmount();
  });

  it("错误态显示重试，点击后重新请求", async () => {
    mockList.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    const { container, unmount } = render();
    await flush();

    expect(container.textContent).toContain("加载失败");
    mockList.mockResolvedValue({ items: [ROW], total: 1, totalCapped: false, nextCursor: null });

    const retry = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("重试"));
    expect(retry).toBeTruthy();
    const callsBefore = mockList.mock.calls.length;
    act(() => {
      retry!.click();
    });
    await flush();
    expect(mockList.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(container.textContent).toContain("acc_demo01");
    unmount();
  });

  it("无权限显示 403 空态", async () => {
    mockList.mockRejectedValueOnce(Object.assign(new Error("nope"), { code: "FORBIDDEN" }));
    const { container, unmount } = render();
    await flush();
    expect(container.textContent).toContain("无权查看 APP 用户");
    unmount();
  });

  it("无数据且无筛选 → 空库态；有筛选 → 筛选空态 + 清除按钮", async () => {
    mockList.mockResolvedValue({ items: [], total: 0, totalCapped: false, nextCursor: null });
    const first = render();
    await flush();
    expect(first.container.textContent).toContain("还没有 APP 账号");
    first.unmount();

    currentParams = new URLSearchParams("q=alice");
    const second = render();
    await flush();
    expect(second.container.textContent).toContain("没有符合条件的账号");
    const clear = Array.from(second.container.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("清除筛选"),
    );
    expect(clear).toBeTruthy();
    act(() => {
      clear!.click();
    });
    expect(mockReplace.mock.calls.at(-1)?.[0]).toBe("?");
    second.unmount();
  });

  it("加载更多追加行并写回 nextCursor", async () => {
    mockList.mockResolvedValueOnce({ items: [ROW], total: 2, totalCapped: false, nextCursor: "cur2" });
    const { container, unmount } = render();
    await flush();

    mockList.mockResolvedValueOnce({
      items: [{ ...ROW, accountId: "acc_demo02", displayName: "Bob 李" }],
      total: 2,
      totalCapped: false,
      nextCursor: "cur3",
    });
    const more = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.includes("加载更多"));
    expect(more).toBeTruthy();
    act(() => {
      more!.click();
    });
    await flush();

    const text = container.textContent ?? "";
    expect(text).toContain("acc_demo01");
    expect(text).toContain("acc_demo02");
    expect(mockReplace.mock.calls.at(-1)?.[0]).toContain("cursor=cur2");
    unmount();
  });

  it("总数封顶时带后缀", async () => {
    mockList.mockResolvedValue({ items: [ROW], total: 10000, totalCapped: true, nextCursor: null });
    const { container, unmount } = render();
    await flush();
    expect(container.textContent).toContain("10000 条（已达上限）");
    unmount();
  });

  it("点建档时间表头写回 sort/order 并清游标", async () => {
    currentParams = new URLSearchParams("cursor=cur1");
    mockList.mockResolvedValue({ items: [ROW], total: 1, totalCapped: false, nextCursor: null });
    const { container, unmount } = render();
    await flush();

    const header = Array.from(container.querySelectorAll("thead button")).find((b) =>
      b.textContent?.includes("建档时间"),
    );
    expect(header).toBeTruthy();
    act(() => {
      header!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const url = mockReplace.mock.calls.at(-1)?.[0] ?? "";
    expect(url).toContain("sort=createdAt");
    expect(url).toContain("order=desc");
    expect(url).not.toContain("cursor=");
    unmount();
  });

  it("同一列再次点击同方向时翻转 order", async () => {
    currentParams = new URLSearchParams("sort=createdAt&order=desc");
    mockList.mockResolvedValue({ items: [ROW], total: 1, totalCapped: false, nextCursor: null });
    const { container, unmount } = render();
    await flush();

    const header = Array.from(container.querySelectorAll("thead button")).find((b) =>
      b.textContent?.includes("建档时间"),
    );
    act(() => {
      header!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(mockReplace.mock.calls.at(-1)?.[0]).toContain("order=asc");
    unmount();
  });

  it("点行进入详情（本地化路径），点行内复制按钮不跳转", async () => {
    mockList.mockResolvedValue({ items: [ROW], total: 1, totalCapped: false, nextCursor: null });
    const { container, unmount } = render();
    await flush();

    const row = Array.from(container.querySelectorAll("tbody tr")).find((tr) => tr.textContent?.includes("acc_demo01"));
    expect(row).toBeTruthy();
    act(() => {
      row!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(mockPush).toHaveBeenLastCalledWith("/en/admin/app-accounts/acc_demo01");

    const before = mockPush.mock.calls.length;
    const copyButton = row!.querySelector("button[title='复制']");
    expect(copyButton).toBeTruthy();
    act(() => {
      copyButton!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(mockPush.mock.calls.length).toBe(before);
    unmount();
  });

  it("URL 带游标时逐页续读直到覆盖该游标", async () => {
    currentParams = new URLSearchParams("cursor=cur2");
    mockList
      .mockResolvedValueOnce({ items: [ROW], total: 3, totalCapped: false, nextCursor: "cur1" })
      .mockResolvedValueOnce({
        items: [{ ...ROW, accountId: "acc_demo02" }],
        total: 3,
        totalCapped: false,
        nextCursor: "cur2",
      })
      .mockResolvedValueOnce({
        items: [{ ...ROW, accountId: "acc_demo03" }],
        total: 3,
        totalCapped: false,
        nextCursor: "cur3",
      });
    const { container, unmount } = render();
    await flush();

    const text = container.textContent ?? "";
    expect(text).toContain("acc_demo02");
    expect(text).toContain("acc_demo03");
    expect(mockList).toHaveBeenCalledTimes(3);
    expect(mockList.mock.calls[0]?.[0]).not.toHaveProperty("cursor");
    expect(mockList.mock.calls[1]?.[0]).toMatchObject({ cursor: "cur1" });
    expect(mockList.mock.calls[2]?.[0]).toMatchObject({ cursor: "cur2" });
    unmount();
  });

  it("筛选下拉写回 consent/policy 并清游标", async () => {
    currentParams = new URLSearchParams("cursor=cur1");
    mockList.mockResolvedValue({ items: [ROW], total: 1, totalCapped: false, nextCursor: null });
    const { unmount } = render();
    await flush();

    act(() => selectHandlers.get("filter-consent")?.("granted"));
    expect(mockReplace.mock.calls.at(-1)?.[0]).toContain("consent=granted");
    expect(mockReplace.mock.calls.at(-1)?.[0]).not.toContain("cursor=");

    act(() => selectHandlers.get("filter-policy")?.("none"));
    expect(mockReplace.mock.calls.at(-1)?.[0]).toContain("policy=none");

    act(() => selectHandlers.get("filter-consent")?.("all"));
    expect(mockReplace.mock.calls.at(-1)?.[0]).not.toContain("consent=");
    unmount();
  });

  it("外部 q 变化时搜索草稿在渲染期回填", async () => {
    mockList.mockResolvedValue({ items: [ROW], total: 1, totalCapped: false, nextCursor: null });
    currentParams = new URLSearchParams("q=alice");
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => root.render(React.createElement(AppAccountsView)));
    await flush();
    expect((container.querySelector("input") as HTMLInputElement).value).toBe("alice");

    currentParams = new URLSearchParams("q=bob");
    act(() => root.render(React.createElement(AppAccountsView)));
    await flush();
    expect((container.querySelector("input") as HTMLInputElement).value).toBe("bob");

    act(() => root.unmount());
    document.body.removeChild(container);
  });

  it("加载更多写回游标后不重放整页", async () => {
    mockList.mockResolvedValueOnce({ items: [ROW], total: 2, totalCapped: false, nextCursor: "cur2" });
    mockList.mockResolvedValueOnce({
      items: [{ ...ROW, accountId: "acc_demo02" }],
      total: 2,
      totalCapped: false,
      nextCursor: "cur3",
    });
    mockReplace.mockImplementation((url: string) => {
      currentParams = new URLSearchParams(url.replace(/^\?/, ""));
    });
    const { container, unmount } = render();
    await flush();

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .find((b) => b.textContent?.includes("加载更多"))
        ?.click();
    });
    await flush();
    expect(currentParams.get("cursor")).toBe("cur2");
    expect(mockList).toHaveBeenCalledTimes(2);

    const input = container.querySelector("input") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "a");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    expect(mockList).toHaveBeenCalledTimes(2);
    unmount();
  });

  it("加载更多失败进入错误态", async () => {
    mockList.mockResolvedValueOnce({ items: [ROW], total: 2, totalCapped: false, nextCursor: "cur2" });
    mockList.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    const { container, unmount } = render();
    await flush();

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .find((b) => b.textContent?.includes("加载更多"))
        ?.click();
    });
    await flush();

    expect(container.textContent).toContain("加载失败");
    unmount();
  });

  it("日期筛选写回 URL 并清游标", async () => {
    currentParams = new URLSearchParams("cursor=cur1");
    mockList.mockResolvedValue({ items: [ROW], total: 1, totalCapped: false, nextCursor: null });
    const { container, unmount } = render();
    await flush();

    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    const from = container.querySelector("#filter-from") as HTMLInputElement;
    const to = container.querySelector("#filter-to") as HTMLInputElement;
    act(() => {
      setter?.call(from, "2026-11-01");
      from.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(mockReplace.mock.calls.at(-1)?.[0]).toContain("from=2026-11-01");
    expect(mockReplace.mock.calls.at(-1)?.[0]).not.toContain("cursor=");

    act(() => {
      setter?.call(to, "2026-11-20");
      to.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(mockReplace.mock.calls.at(-1)?.[0]).toContain("to=2026-11-20");
    unmount();
  });
});
