/// <reference lib="dom" />

/**
 * A14「防护配置详情」容器测试。
 *
 * 覆盖：首屏四请求并发且筛选 effect 不重复拉条目、类型/含墓碑筛选重拉、
 * 停用名称不匹配拦截、停用成功后刷新、403/404 分流。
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

const DETAIL = {
  policyId: "pol_demo01",
  accountId: "acc_demo01",
  accountDisplayName: "Alice 王",
  accountEmailMasked: "a***@example.com",
  name: "主策略",
  status: "active",
  policyRevision: 7,
  entriesRevision: 5,
  networkPolicyRevision: 2,
  mergeSpecVersion: "1",
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-11-20T02:00:00.000Z",
  kindCounts: { activeEntries: 4, deletedEntries: 1, blacklist: 3, whitelist: 1, fromSource: 2 },
  devices: {
    count: 1,
    samples: [
      {
        deviceId: "dev_demo01",
        name: "Alice 的 Mac",
        role: "master",
        status: "active",
        lastSeenAt: "2026-11-20T02:00:00.000Z",
      },
    ],
  },
};

const ENTRY = {
  entryId: "ent_1",
  kind: "blacklist",
  entryType: "domain",
  pattern: "example.com",
  rawPattern: "example.com",
  origin: "user",
  sourceId: null,
  note: null,
  category: null,
  enabled: true,
  deletedAt: null,
  updatedAt: "2026-11-20T02:00:00.000Z",
};

const mockGet = mock(async (_input: unknown) => DETAIL);
const mockListEntries = mock(async (_input: unknown) => ({
  items: [ENTRY],
  nextCursor: null as string | null,
}));
const mockGetNetwork = mock(async (_input: unknown) => ({
  networkPolicy: { dnsMode: "dot" },
}));
const mockListReceipts = mock(async (_input: unknown) => ({ items: [] }));
const mockDeactivate = mock(async (_input: unknown) => ({
  policyId: "pol_demo01",
  status: "archived",
  updatedAt: "2026-11-21T00:00:00.000Z",
}));

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: () => {}, push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams(""),
  useParams: () => ({ policyId: "pol_demo01" }),
  usePathname: () => "/admin/policies/pol_demo01",
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (value: Date) => value.toISOString().slice(0, 10),
    formatNumber: (value: number) => String(value),
    formatRelativeTime: () => "刚刚",
  }),
}));

// next/link 桩：App Router 外渲染真实 Link 会抛错，这里只透出 href
mock.module("next/link", () => ({
  default: (props: { href?: string; children?: React.ReactNode }) =>
    React.createElement("a", { href: String(props.href) }, props.children),
}));

// 站点链接桩：真实实现依赖 intlayer 运行时配置
mock.module("intlayer", () => ({
  getLocalizedUrl: (path: string, locale: string) => `/${locale}${path}`,
}));

mock.module("@/lib/api/client", () => ({
  client: {
    policiesAdmin: {
      get: mockGet,
      listEntries: mockListEntries,
      getNetwork: mockGetNetwork,
      listReceipts: mockListReceipts,
      deactivate: mockDeactivate,
    },
  },
}));

/** 字典桩：用键名当文案，断言即校验「哪个键被渲染」 */
const DICT: Record<string, { value: string | ((args: Record<string, string>) => string) }> = new Proxy(
  {},
  { get: (_target, key: string) => ({ value: key }) },
);

mock.module("next-intlayer", () => ({
  useLocale: () => ({ locale: "zh-CN" }),
  useIntlayer: (key: string) => (key === "admin-policy-detail" ? DICT : {}),
}));

const { PolicyDetailView } = await import("./policy-detail-view");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(PolicyDetailView, { policyId: "pol_demo01" }));
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      document.body.removeChild(container);
    },
  };
}

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** 按文案找按钮 */
const buttonWith = (scope: ParentNode, text: string) =>
  Array.from(scope.querySelectorAll("button")).find((button) => button.textContent?.includes(text));

beforeEach(() => {
  mockGet.mockClear();
  mockListEntries.mockClear();
  mockGetNetwork.mockClear();
  mockListReceipts.mockClear();
  mockDeactivate.mockClear();
  mockGet.mockResolvedValue(DETAIL);
  mockListEntries.mockResolvedValue({ items: [ENTRY], nextCursor: null });
  mockGetNetwork.mockResolvedValue({ networkPolicy: { dnsMode: "dot" } });
  mockListReceipts.mockResolvedValue({ items: [] });
  mockDeactivate.mockResolvedValue({
    policyId: "pol_demo01",
    status: "archived",
    updatedAt: "2026-11-21T00:00:00.000Z",
  });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("A14 容器", () => {
  it("首屏并发拉四个读接口，且筛选 effect 不重复拉条目", async () => {
    const view = render();
    await flush();

    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(mockGetNetwork).toHaveBeenCalledTimes(1);
    expect(mockListReceipts).toHaveBeenCalledTimes(1);
    expect(mockListEntries).toHaveBeenCalledTimes(1);
    expect(view.container.textContent).toContain("主策略");
    expect(view.container.textContent).toContain("example.com");
    view.unmount();
  });

  it("切换类型筛选重拉条目并带上 kind", async () => {
    const view = render();
    await flush();

    act(() => buttonWith(view.container, "kindWhitelist")?.click());
    await flush();

    expect(mockListEntries).toHaveBeenCalledTimes(2);
    expect(mockListEntries.mock.calls[1]?.[0]).toMatchObject({ kind: "whitelist" });
    view.unmount();
  });

  it("勾选含墓碑后重拉条目并带上 includeDeleted", async () => {
    const view = render();
    await flush();

    const checkbox = view.container.querySelector('[role="checkbox"], button[role="checkbox"], [data-slot="checkbox"]');
    act(() => (checkbox as HTMLElement | null)?.click());
    await flush();

    expect(mockListEntries).toHaveBeenCalledTimes(2);
    expect(mockListEntries.mock.calls[1]?.[0]).toMatchObject({ includeDeleted: true });
    view.unmount();
  });

  it("停用弹窗默认禁用确认，名称不匹配时给出错误且不调用接口", async () => {
    const view = render();
    await flush();

    act(() => buttonWith(view.container, "deactivateAction")?.click());
    await flush();

    const input = document.querySelector("#deactivate-confirm") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "主策略-错");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    const confirm = buttonWith(document.body, "confirm") as HTMLButtonElement | undefined;
    expect(confirm?.disabled).toBe(true);
    expect(mockDeactivate).not.toHaveBeenCalled();
    view.unmount();
  });

  it("停用名称匹配后提交并刷新详情", async () => {
    const view = render();
    await flush();

    act(() => buttonWith(view.container, "deactivateAction")?.click());
    await flush();

    const input = document.querySelector("#deactivate-confirm") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "主策略");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    act(() => buttonWith(document.body, "confirm")?.click());
    await flush();

    expect(mockDeactivate).toHaveBeenCalledTimes(1);
    expect(mockDeactivate.mock.calls[0]?.[0]).toMatchObject({
      policyId: "pol_demo01",
      confirmName: "主策略",
    });
    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(document.body.textContent).toContain("noticeDeactivated");
    expect(document.body.textContent).not.toContain("errAlreadyArchived");
    view.unmount();
  });

  it("停用成功后可关闭提示条", async () => {
    const view = render();
    await flush();

    act(() => buttonWith(view.container, "deactivateAction")?.click());
    await flush();

    const input = document.querySelector("#deactivate-confirm") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "主策略");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    act(() => buttonWith(document.body, "confirm")?.click());
    await flush();
    expect(document.body.textContent).toContain("noticeDeactivated");

    act(() => buttonWith(document.body, "dismiss")?.click());
    await flush();
    expect(document.body.textContent).not.toContain("noticeDeactivated");
    view.unmount();
  });

  it("停用返回 CONFLICT 时展示已停用提示", async () => {
    mockDeactivate.mockRejectedValueOnce(Object.assign(new Error("conflict"), { code: "CONFLICT" }));
    const view = render();
    await flush();

    act(() => buttonWith(view.container, "deactivateAction")?.click());
    await flush();

    const input = document.querySelector("#deactivate-confirm") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "主策略");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    act(() => buttonWith(document.body, "confirm")?.click());
    await flush();

    expect(document.body.textContent).toContain("errAlreadyArchived");
    view.unmount();
  });

  it("停用返回 VALIDATION_ERROR 时展示名称不匹配提示", async () => {
    mockDeactivate.mockRejectedValueOnce(Object.assign(new Error("invalid"), { code: "VALIDATION_ERROR" }));
    const view = render();
    await flush();

    act(() => buttonWith(view.container, "deactivateAction")?.click());
    await flush();

    const input = document.querySelector("#deactivate-confirm") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "主策略");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    act(() => buttonWith(document.body, "confirm")?.click());
    await flush();

    expect(document.body.textContent).toContain("errConfirmMismatch");
    expect(view.container.textContent).not.toContain("noticeDeactivated");
    view.unmount();
  });

  it("停用返回其他错误码时展示通用错误提示", async () => {
    mockDeactivate.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    const view = render();
    await flush();

    act(() => buttonWith(view.container, "deactivateAction")?.click());
    await flush();

    const input = document.querySelector("#deactivate-confirm") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "主策略");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    act(() => buttonWith(document.body, "confirm")?.click());
    await flush();

    const alert = document.querySelector('[role="alert"]');
    expect(alert?.textContent).toBe("errGeneric");
    view.unmount();
  });

  it("停用原因去空白后透传，取消按钮关闭弹窗不发请求", async () => {
    const view = render();
    await flush();

    act(() => buttonWith(view.container, "deactivateAction")?.click());
    await flush();

    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    const confirmInput = document.querySelector("#deactivate-confirm") as HTMLInputElement;
    const reasonInput = document.querySelector("#deactivate-reason") as HTMLInputElement;
    act(() => {
      setter?.call(confirmInput, "主策略");
      confirmInput.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(reasonInput, "  维护窗口  ");
      reasonInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    act(() => buttonWith(document.body, "cancel")?.click());
    await flush();

    expect(document.querySelector("#deactivate-confirm")).toBeNull();
    expect(mockDeactivate).not.toHaveBeenCalled();

    act(() => buttonWith(view.container, "deactivateAction")?.click());
    await flush();

    const confirmAgain = document.querySelector("#deactivate-confirm") as HTMLInputElement;
    const reasonAgain = document.querySelector("#deactivate-reason") as HTMLInputElement;
    act(() => {
      setter?.call(confirmAgain, "主策略");
      confirmAgain.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(reasonAgain, "  维护窗口  ");
      reasonAgain.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    act(() => buttonWith(document.body, "confirm")?.click());
    await flush();

    expect(mockDeactivate).toHaveBeenCalledTimes(1);
    expect(mockDeactivate.mock.calls[0]?.[0]).toMatchObject({
      policyId: "pol_demo01",
      confirmName: "主策略",
      reason: "维护窗口",
    });
    view.unmount();
  });

  it("名称不匹配时确认按钮禁用，派发点击也不提交", async () => {
    const view = render();
    await flush();

    act(() => buttonWith(view.container, "deactivateAction")?.click());
    await flush();

    const input = document.querySelector("#deactivate-confirm") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "主策略-错");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    const confirm = buttonWith(document.body, "confirm") as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    act(() => confirm.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    await flush();

    expect(mockDeactivate).not.toHaveBeenCalled();
    expect(document.querySelector('[role="alert"]')).toBeNull();
    view.unmount();
  });

  it("网络策略可展开与收起", async () => {
    const view = render();
    await flush();

    const toggle = buttonWith(view.container, "expand") as HTMLButtonElement;
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    act(() => toggle.click());
    await flush();

    expect(buttonWith(view.container, "collapse")?.getAttribute("aria-expanded")).toBe("true");
    expect(view.container.textContent).toContain("dnsMode");
    expect(view.container.textContent).toContain("dot");
    view.unmount();
  });

  it("非对象异常回退 INTERNAL_ERROR 走错误态", async () => {
    mockGet.mockRejectedValueOnce("boom");
    const view = render();
    await flush();

    expect(view.container.textContent).toContain("errorTitle");
    expect(view.container.textContent).not.toContain("forbiddenTitle");
    view.unmount();
  });

  it("FORBIDDEN 走无权态", async () => {
    mockGet.mockRejectedValueOnce(Object.assign(new Error("forbidden"), { code: "FORBIDDEN" }));
    const view = render();
    await flush();

    expect(view.container.textContent).toContain("forbiddenTitle");
    view.unmount();
  });

  it("NOT_FOUND 走不存在态", async () => {
    mockGet.mockRejectedValueOnce(Object.assign(new Error("missing"), { code: "NOT_FOUND" }));
    const view = render();
    await flush();

    expect(view.container.textContent).toContain("notFoundTitle");
    view.unmount();
  });

  it("archived 策略隐藏停用按钮并展示只读提示", async () => {
    mockGet.mockResolvedValueOnce({ ...DETAIL, status: "archived" });
    const view = render();
    await flush();

    expect(buttonWith(view.container, "deactivateAction")).toBeUndefined();
    expect(view.container.textContent).toContain("archivedNotice");
    view.unmount();
  });

  it("非 404 错误走错误态，重试可重新加载详情", async () => {
    mockGet.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    const view = render();
    await flush();

    expect(view.container.textContent).toContain("errorTitle");
    expect(view.container.textContent).not.toContain("notFoundTitle");
    expect(view.container.textContent).not.toContain("主策略");

    act(() => buttonWith(view.container, "retry")?.click());
    await flush();

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(view.container.textContent).toContain("主策略");
    view.unmount();
  });

  it("账号与设备链接带上 locale 前缀", async () => {
    const view = render();
    await flush();

    const hrefs = Array.from(view.container.querySelectorAll("a")).map((node) => node.getAttribute("href"));
    expect(hrefs).toContain("/zh-CN/admin/app-accounts/acc_demo01");
    expect(hrefs).toContain("/zh-CN/admin/app-accounts/acc_demo01?tab=devices");
    expect(view.container.textContent).toContain("deviceStatusActive");
    view.unmount();
  });

  it("筛选失败保留原列表，详情不被错误态覆盖", async () => {
    const view = render();
    await flush();

    mockListEntries.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    const enabledSelect = Array.from(view.container.querySelectorAll("select"))[2];
    act(() => selectValue(enabledSelect!, "enabled"));
    await flush();

    expect(view.container.textContent).toContain("example.com");
    expect(view.container.textContent).not.toContain("errorTitle");
    view.unmount();
  });

  /** 受控 select 换值（React 需先走原型 setter 再派发 change） */
  function selectValue(element: HTMLSelectElement, value: string) {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(element, value);
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  describe("A14 容器 · 条目服务端筛选", () => {
    it("关键词提交后带 q 重拉，且不带游标", async () => {
      const view = render();
      await flush();

      const input = view.container.querySelector("#policy-entries-q") as HTMLInputElement;
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
      act(() => {
        setter?.call(input, "  ads.example  ");
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      act(() => {
        view.container.querySelector("form")?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      });
      await flush();

      expect(mockListEntries).toHaveBeenCalledTimes(2);
      expect(mockListEntries.mock.calls[1]?.[0]).toMatchObject({ q: "ads.example" });
      expect(mockListEntries.mock.calls[1]?.[0]).not.toHaveProperty("cursor");
      view.unmount();
    });

    it("三个下拉分别映射 entryType/origin/enabled", async () => {
      const view = render();
      await flush();

      const [typeSelect, originSelect, enabledSelect] = Array.from(view.container.querySelectorAll("select"));
      act(() => selectValue(typeSelect!, "regex"));
      await flush();
      act(() => selectValue(originSelect!, "source"));
      await flush();
      act(() => selectValue(enabledSelect!, "disabled"));
      await flush();

      expect(mockListEntries).toHaveBeenCalledTimes(4);
      expect(mockListEntries.mock.calls[1]?.[0]).toMatchObject({ entryType: "regex" });
      expect(mockListEntries.mock.calls[2]?.[0]).toMatchObject({ entryType: "regex", origin: "source" });
      expect(mockListEntries.mock.calls[3]?.[0]).toMatchObject({
        entryType: "regex",
        origin: "source",
        enabled: false,
      });
      view.unmount();
    });

    it("翻页后切筛选会丢弃游标、回到第一页", async () => {
      mockListEntries.mockResolvedValueOnce({ items: [ENTRY], nextCursor: "cursor_1" });
      mockListEntries.mockResolvedValue({ items: [{ ...ENTRY, entryId: "ent_2" }], nextCursor: null });
      const view = render();
      await flush();

      act(() => buttonWith(view.container, "loadMore")?.click());
      await flush();
      expect(mockListEntries.mock.calls[1]?.[0]).toMatchObject({ cursor: "cursor_1" });
      expect(view.container.querySelectorAll("tbody tr")).toHaveLength(2);

      const enabledSelect = Array.from(view.container.querySelectorAll("select"))[2];
      act(() => selectValue(enabledSelect!, "enabled"));
      await flush();

      expect(mockListEntries).toHaveBeenCalledTimes(3);
      expect(mockListEntries.mock.calls[2]?.[0]).toMatchObject({ enabled: true });
      expect(mockListEntries.mock.calls[2]?.[0]).not.toHaveProperty("cursor");
      expect(view.container.querySelectorAll("tbody tr")).toHaveLength(1);
      view.unmount();
    });
  });
});
