/// <reference lib="dom" />

/**
 * A13「APP 用户详情」容器测试。
 *
 * 覆盖：首屏五请求并发、tab 切换写回 URL、设备 tab 解绑（confirmName 精确
 * 匹配才可提交、成功后移除行）、强制下线确认、404/403/错误态分流。
 */
import { afterEach, beforeEach, describe, expect, it, jest, mock } from "bun:test";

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

const DETAIL = {
  account: {
    accountId: "acc_demo01",
    displayName: "Alice 王",
    emailMasked: "a***@example.com",
    locale: "zh-CN",
    timezone: "Asia/Shanghai",
    idpIssuer: "https://auth.example.com",
    casdoorSubSuffix: "ea2543",
    lastAuthAt: "2026-11-20T02:00:00.000Z",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-11-20T02:00:00.000Z",
  },
  devices: { active: 1, total: 2 },
  policy: {
    policyId: "pol_demo01",
    name: "主策略",
    status: "active" as const,
    policyRevision: 7,
    entriesRevision: 5,
    networkPolicyRevision: 2,
    mergeSpecVersion: "1",
    updatedAt: "2026-11-19T00:00:00.000Z",
  },
  consent: { granted: 1, revoked: 1 },
  counts: { notificationUnread: 2, feedbackOpen: 1, diagnostics: 1 },
  legacyUserId: null,
};

const DEVICE_MEMBER = {
  deviceId: "dev_demo02",
  name: "Bob 的 Windows",
  platform: "windows",
  appVersion: "2.0.1",
  role: "member" as const,
  status: "active" as const,
  lastHeartbeatAt: "2026-11-20T01:00:00.000Z",
  lastSeenAt: "2026-11-20T01:00:00.000Z",
  joinedVia: "invite" as const,
  joinedAt: "2026-11-01T00:00:00.000Z",
  endedAt: null,
  slotHeld: true,
};

const DEVICE_MASTER = {
  ...DEVICE_MEMBER,
  deviceId: "dev_demo01",
  name: "Alice 的 Mac",
  platform: "macos",
  role: "master" as const,
  joinedVia: null,
};

const mockGet = mock(async (_input: unknown) => DETAIL);
const mockListDevices = mock(async (_input: unknown) => ({
  items: [DEVICE_MASTER, DEVICE_MEMBER],
  nextCursor: null as string | null,
}));
const mockListConsents = mock(async (_input: unknown) => ({
  items: [
    {
      deviceId: "dev_demo01",
      deviceName: "Alice 的 Mac",
      state: "granted" as const,
      consentEpoch: 2,
      consentVersion: "3",
      consentedAt: "2026-11-01T00:00:00.000Z",
      revokedAt: null,
      updatedAt: "2026-11-10T00:00:00.000Z",
    },
  ],
}));
const mockActivity = mock(async (_input: unknown) => ({
  notifications: [
    {
      notificationId: "n1",
      kind: "policy",
      titleKey: "notification.policy.updated",
      severity: "info",
      read: false,
      createdAt: "2026-11-20T00:00:00.000Z",
    },
  ],
  feedback: [
    {
      feedbackId: "fb1",
      category: "bug",
      status: "received",
      createdAt: "2026-11-19T00:00:00.000Z",
    },
  ],
}));

const LEGACY_FILE_PAGE: {
  items: {
    id: string;
    name: string;
    sizeBytes: number;
    lineCount: number;
    version: number;
    lastDeviceId: string | null;
    createdAt: string;
    updatedAt: string;
  }[];
  nextCursor: string | null;
} = { items: [], nextCursor: null };
const mockListLegacyRuleFiles = mock(async (_input: unknown) => LEGACY_FILE_PAGE);
const mockUnbind = mock(async (_input: unknown) => ({ deviceId: "dev_demo02", unbound: true }));
const mockForceLogout = mock(async (_input: unknown) => ({ deviceId: "dev_demo02", revokedSessions: 2 }));
const mockReplace = mock((_url: string) => {});
const mockPush = mock((_url: string) => {});
let currentParams = new URLSearchParams("");

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: mockPush, refresh: () => {} }),
  useSearchParams: () => currentParams,
  useParams: () => ({ accountId: "acc_demo01" }),
  usePathname: () => "/admin/app-accounts/acc_demo01",
}));

mock.module("@/lib/i18n/use-app-formatter", () => ({
  useAppFormatter: () => ({
    formatDate: (value: Date) => value.toISOString().slice(0, 10),
    formatNumber: (value: number) => String(value),
    formatRelativeTime: () => "3 小时前",
  }),
}));

mock.module("@/lib/api/client", () => ({
  client: {
    appAccountsAdmin: {
      get: mockGet,
      listDevices: mockListDevices,
      listConsents: mockListConsents,
      recentActivity: mockActivity,
      listLegacyRuleFiles: mockListLegacyRuleFiles,
    },
    devicesAdmin: { unbind: mockUnbind, forceLogout: mockForceLogout },
  },
}));

/** 字典桩：用键名当文案，断言即校验「哪个键被渲染」 */
const DICT: Record<string, { value: string }> = new Proxy({}, { get: (_target, key: string) => ({ value: key }) });

mock.module("next-intlayer", () => ({
  useIntlayer: (key: string) => (key === "admin-app-account-detail" ? DICT : {}),
  useLocale: () => ({ locale: "en" }),
}));

mock.module("intlayer", () => ({
  ...intlayerActual,
  getLocalizedUrl: (path: string, locale: string) => `/${locale}${path}`,
}));

const { AccountDetailView } = await import("./account-detail-view");

function render() {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(React.createElement(AccountDetailView, { accountId: "acc_demo01" }));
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

const buttonWith = (root: ParentNode, text: string) =>
  Array.from(root.querySelectorAll("button")).find((b) => b.textContent?.includes(text));

beforeEach(() => {
  currentParams = new URLSearchParams("");
  mockGet.mockClear();
  mockListDevices.mockClear();
  mockListConsents.mockClear();
  mockActivity.mockClear();
  mockListLegacyRuleFiles.mockClear();
  mockUnbind.mockClear();
  mockForceLogout.mockClear();
  mockReplace.mockClear();
  mockPush.mockClear();
  mockGet.mockResolvedValue(DETAIL);
  mockListDevices.mockResolvedValue({ items: [DEVICE_MASTER, DEVICE_MEMBER], nextCursor: null });
  mockListLegacyRuleFiles.mockResolvedValue(LEGACY_FILE_PAGE);
  mockForceLogout.mockResolvedValue({ deviceId: "dev_demo02", revokedSessions: 2 });
  mockUnbind.mockResolvedValue({ deviceId: "dev_demo02", unbound: true });
});

afterEach(() => {
  document.body.innerHTML = "";
});

describe("AccountDetailView", () => {
  it("首屏并发五个请求并按 accountId 传参", async () => {
    const { container, unmount } = render();
    await flush();
    expect(mockGet).toHaveBeenCalledWith({ accountId: "acc_demo01" }, expect.anything());
    expect(mockListDevices).toHaveBeenCalledWith(expect.objectContaining({ accountId: "acc_demo01", limit: 20 }));
    expect(mockListConsents).toHaveBeenCalledWith({ accountId: "acc_demo01" }, expect.anything());
    expect(mockActivity).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "acc_demo01", limit: 15 }),
      expect.anything(),
    );
    expect(mockListLegacyRuleFiles).toHaveBeenCalledWith(
      expect.objectContaining({ accountId: "acc_demo01", limit: 20 }),
      expect.anything(),
    );
    expect(container.textContent).toContain("Alice 王");
    unmount();
  });

  it("概览显示设备/同意/策略指标与版本三联", async () => {
    const { container, unmount } = render();
    await flush();
    const text = container.textContent ?? "";
    expect(text).toContain("1 / 2");
    expect(text).toContain("1 · 1");
    expect(text).toContain("主策略");
    expect(text).toContain("r7 · e5 · n2");
    expect(text).toContain("ea2543");
    unmount();
  });

  it("tab 切换写回 URL：overview 删参数、其他 set", async () => {
    const { container, unmount } = render();
    await flush();

    act(() => {
      buttonWith(container, "tabDevices")?.click();
    });
    expect(mockReplace).toHaveBeenCalled();
    expect(mockReplace.mock.calls.at(-1)?.[0]).toContain("tab=devices");

    act(() => {
      buttonWith(container, "tabOverview")?.click();
    });
    expect(mockReplace.mock.calls.at(-1)?.[0]).not.toContain("tab=");
    unmount();
  });

  it("设备 tab：主控解绑按钮禁用，成员可解绑", async () => {
    currentParams = new URLSearchParams("tab=devices");
    const { container, unmount } = render();
    await flush();

    const unbindButtons = Array.from(container.querySelectorAll("button")).filter((b) =>
      b.textContent?.includes("actionUnbind"),
    );
    expect(unbindButtons.length).toBe(2);
    expect(unbindButtons[0]?.disabled).toBe(true);
    expect(unbindButtons[1]?.disabled).toBe(false);
    unmount();
  });

  it("解绑：confirmName 未匹配时确认禁用，匹配后提交并移除行", async () => {
    currentParams = new URLSearchParams("tab=devices");
    const { container, unmount } = render();
    await flush();

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.includes("actionUnbind"))[1]
        ?.click();
    });
    await flush();

    const dialogConfirm = Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) =>
      b.textContent?.includes("confirm"),
    ) as HTMLButtonElement;
    expect(dialogConfirm.disabled).toBe(true);

    const input = document.querySelector("#unbind-confirm") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "Bob 的 Windows");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();

    const enabled = Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) =>
      b.textContent?.includes("confirm"),
    ) as HTMLButtonElement;
    expect(enabled.disabled).toBe(false);

    // 成功后容器会重拉（reloadKey+1）：让重拉只返回主控设备
    mockListDevices.mockResolvedValue({ items: [DEVICE_MASTER], nextCursor: null });
    act(() => {
      enabled.click();
    });
    await flush();

    expect(mockUnbind).toHaveBeenCalledWith({
      accountId: "acc_demo01",
      deviceId: "dev_demo02",
      confirmName: "Bob 的 Windows",
    });
    expect(container.textContent).not.toContain("Bob 的 Windows");

    expect(container.textContent).toContain("noticeUnbound");

    act(() => {
      buttonWith(container, "dismiss")?.click();
    });
    expect(container.textContent).not.toContain("noticeUnbound");
    unmount();
  });

  it("解绑确认名不匹配时展示错误文案", async () => {
    currentParams = new URLSearchParams("tab=devices");
    mockUnbind.mockRejectedValueOnce(
      Object.assign(new Error("mismatch"), {
        code: "VALIDATION_ERROR",
        data: { field: "confirmName" },
      }),
    );
    const { container, unmount } = render();
    await flush();

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.includes("actionUnbind"))[1]
        ?.click();
    });
    await flush();
    const input = document.querySelector("#unbind-confirm") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(input, "Bob 的 Windows");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    act(() => {
      (
        Array.from(document.querySelectorAll('[role="dialog"] button')).find((b) =>
          b.textContent?.includes("confirm"),
        ) as HTMLButtonElement
      ).click();
    });
    await flush();

    expect(document.body.textContent).toContain("errConfirmMismatch");
    unmount();
  });

  it("强制下线走确认弹窗并提交", async () => {
    currentParams = new URLSearchParams("tab=devices");
    const { container, unmount } = render();
    await flush();

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.includes("actionForceLogout"))[1]
        ?.click();
    });
    await flush();

    const confirm = Array.from(document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')).find(
      (b) => b.textContent?.trim() === "confirm",
    ) as HTMLButtonElement;
    expect(confirm).toBeTruthy();
    act(() => {
      confirm.click();
    });
    await flush();

    expect(mockForceLogout).toHaveBeenCalledWith({
      accountId: "acc_demo01",
      deviceId: "dev_demo02",
    });
    unmount();
  });

  it("强制下线失败：留在本页提示，不清空内容", async () => {
    currentParams = new URLSearchParams("tab=devices");
    mockForceLogout.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    const { container, unmount } = render();
    await flush();

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.includes("actionForceLogout"))[1]
        ?.click();
    });
    await flush();

    const confirm = Array.from(document.querySelectorAll('[role="alertdialog"] button, [role="dialog"] button')).find(
      (b) => b.textContent?.trim() === "confirm",
    ) as HTMLButtonElement;
    act(() => {
      confirm.click();
    });
    await flush();

    expect(container.textContent).toContain("noticeForceFailed");
    expect(container.textContent).toContain("acc_demo01");
    expect(container.textContent).not.toContain("errorTitle");
    unmount();
  });

  it("404 走「账号不存在」，403 走无权态", async () => {
    mockGet.mockRejectedValueOnce(Object.assign(new Error("nf"), { code: "NOT_FOUND" }));
    const first = render();
    await flush();
    expect(first.container.textContent).toContain("notFoundTitle");
    first.unmount();

    mockGet.mockRejectedValueOnce(Object.assign(new Error("no"), { code: "FORBIDDEN" }));
    const second = render();
    await flush();
    expect(second.container.textContent).toContain("forbiddenTitle");
    second.unmount();
  });

  it("活动 tab 渲染通知、反馈与同意表", async () => {
    currentParams = new URLSearchParams("tab=activity");
    const { container, unmount } = render();
    await flush();
    const text = container.textContent ?? "";
    expect(text).toContain("notification.policy.updated");
    expect(text).toContain("fb1");
    expect(text).toContain("dev_demo01");
    expect(text).toContain("consentGranted");
    unmount();
  });

  it("遗留 tab 显示纯 v2 账号占位", async () => {
    currentParams = new URLSearchParams("tab=legacy");
    const { container, unmount } = render();
    await flush();
    expect(container.textContent).toContain("legacyNone");
    unmount();
  });

  it("遗留 tab 渲染 v1 规则文件，加载更多带 cursor", async () => {
    currentParams = new URLSearchParams("tab=legacy");
    mockGet.mockResolvedValueOnce({ ...DETAIL, legacyUserId: "usr_legacy" });
    mockListLegacyRuleFiles.mockResolvedValueOnce({
      items: [
        {
          id: "rf_1",
          name: "rules-main.jsonl",
          sizeBytes: 2048,
          lineCount: 120,
          version: 3,
          lastDeviceId: "dev_demo01",
          createdAt: "2026-11-01T00:00:00.000Z",
          updatedAt: "2026-11-20T02:00:00.000Z",
        },
      ],
      nextCursor: "cur_files_2",
    });
    const { container, unmount } = render();
    await flush();

    expect(container.textContent).toContain("usr_legacy");
    expect(container.textContent).toContain("rules-main.jsonl");
    expect(container.textContent).toContain("v3");
    expect(mockListLegacyRuleFiles).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ accountId: "acc_demo01", limit: 20 }),
      expect.anything(),
    );

    act(() => {
      buttonWith(container, "loadMore")?.click();
    });
    await flush();

    expect(mockListLegacyRuleFiles).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ accountId: "acc_demo01", limit: 20, cursor: "cur_files_2" }),
    );
    unmount();
  });

  it("身份卡 v1 关联时链接到用户详情（本地化路径）", async () => {
    mockGet.mockResolvedValueOnce({ ...DETAIL, legacyUserId: "usr_legacy" });
    const { container, unmount } = render();
    await flush();
    expect(container.textContent).not.toContain("noStaffLink");
    expect(container.querySelector("a[href='/en/admin/users/usr_legacy']")).not.toBeNull();
    unmount();
  });

  it("无 v1 关联时不渲染用户链接，显式标注独立身份", async () => {
    const { container, unmount } = render();
    await flush();
    expect(container.textContent).toContain("noStaffLink");
    expect(container.querySelector("a[href*='/admin/users/']")).toBeNull();
    unmount();
  });

  it("设备筛选：设备 ID 与平台写进 listDevices 入参并重取首页", async () => {
    currentParams = new URLSearchParams("tab=devices");
    const { container, unmount } = render();
    await flush();

    const inputs = Array.from(container.querySelectorAll("input"));
    const byLabel = (label: string) =>
      inputs.find((input) => input.getAttribute("aria-label") === label) as HTMLInputElement | undefined;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(byLabel("filterDeviceId"), "dev_demo02");
      byLabel("filterDeviceId")?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      setter?.call(byLabel("filterPlatform"), "windows");
      byLabel("filterPlatform")?.dispatchEvent(new Event("input", { bubbles: true }));
    });
    act(() => {
      buttonWith(container, "filterApply")?.click();
    });
    await flush();

    expect(mockListDevices).toHaveBeenLastCalledWith({
      accountId: "acc_demo01",
      limit: 20,
      deviceId: "dev_demo02",
      platform: "windows",
    });
    unmount();
  });

  it("通用错误显示错误态与重试按钮，重试后恢复详情", async () => {
    mockGet.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    const { container, unmount } = render();
    await flush();

    expect(container.textContent).toContain("errorTitle");
    expect(container.textContent).toContain("errorDesc");

    act(() => {
      buttonWith(container, "retry")?.click();
    });
    await flush();

    expect(mockGet).toHaveBeenCalledTimes(2);
    expect(container.textContent).toContain("Alice 王");
    expect(container.textContent).not.toContain("errorTitle");
    unmount();
  });

  it("策略 tab 渲染策略卡，点开策略跳转策略详情", async () => {
    currentParams = new URLSearchParams("tab=policy");
    const { container, unmount } = render();
    await flush();

    expect(container.textContent).toContain("主策略");
    expect(container.textContent).toContain("pol_demo01");

    act(() => {
      buttonWith(container, "openPolicy")?.click();
    });
    expect(mockPush).toHaveBeenCalledWith("/admin/policies/pol_demo01");
    unmount();
  });

  it("身份卡复制账号 ID：写入剪贴板并短暂展示已复制提示", async () => {
    const writeText = mock(async (_value: string) => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { container, unmount } = render();
    await flush();
    expect(container.textContent).not.toContain("toastCopied");

    jest.useFakeTimers();
    act(() => {
      (container.querySelector("button[aria-label='copy']") as HTMLButtonElement | null)?.click();
    });
    expect(writeText).toHaveBeenCalledWith("acc_demo01");
    expect(container.textContent).toContain("toastCopied");

    act(() => {
      jest.advanceTimersByTime(2000);
    });
    expect(container.textContent).not.toContain("toastCopied");
    jest.useRealTimers();
    unmount();
  });

  it("遗留文件加载更多失败时进入错误态", async () => {
    currentParams = new URLSearchParams("tab=legacy");
    mockListLegacyRuleFiles
      .mockResolvedValueOnce({
        items: [
          {
            id: "rf_1",
            name: "rules-main.jsonl",
            sizeBytes: 2048,
            lineCount: 120,
            version: 3,
            lastDeviceId: null,
            createdAt: "2026-11-01T00:00:00.000Z",
            updatedAt: "2026-11-20T02:00:00.000Z",
          },
        ],
        nextCursor: "cur_files_2",
      })
      .mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    const { container, unmount } = render();
    await flush();

    act(() => {
      buttonWith(container, "loadMore")?.click();
    });
    await flush();

    expect(container.textContent).toContain("errorTitle");
    unmount();
  });

  it("解绑弹窗点关闭按钮收起，不清空列表", async () => {
    currentParams = new URLSearchParams("tab=devices");
    const { container, unmount } = render();
    await flush();

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.includes("actionUnbind"))[1]
        ?.click();
    });
    await flush();
    expect(document.querySelector("[data-slot='dialog-close']")).not.toBeNull();

    act(() => {
      (document.querySelector("[data-slot='dialog-close']") as HTMLElement).click();
    });
    await flush();

    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(container.textContent).toContain("Bob 的 Windows");
    expect(mockGet).toHaveBeenCalledTimes(1);
    unmount();
  });

  it("概览策略卡点开跳转策略详情", async () => {
    const { container, unmount } = render();
    await flush();

    act(() => {
      buttonWith(container, "openPolicy")?.click();
    });
    expect(mockPush).toHaveBeenCalledWith("/admin/policies/pol_demo01");
    unmount();
  });

  it("取消解绑与强制下线：关闭弹窗、不提交也不重取", async () => {
    currentParams = new URLSearchParams("tab=devices");
    const { container, unmount } = render();
    await flush();

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.includes("actionUnbind"))[1]
        ?.click();
    });
    await flush();

    const reason = document.querySelector("#unbind-reason") as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
    act(() => {
      setter?.call(reason, "维护窗口");
      reason.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await flush();
    expect((document.querySelector("#unbind-reason") as HTMLInputElement).value).toBe("维护窗口");

    act(() => {
      Array.from(document.querySelectorAll("[role='dialog'] button"))
        .find((b) => b.textContent?.trim() === "cancel")
        ?.click();
    });
    await flush();
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(mockUnbind).not.toHaveBeenCalled();

    act(() => {
      Array.from(container.querySelectorAll("button"))
        .filter((b) => b.textContent?.includes("actionForceLogout"))[1]
        ?.click();
    });
    await flush();
    act(() => {
      (document.querySelector("[data-slot='alert-dialog-cancel']") as HTMLElement | null)?.click();
    });
    await flush();
    expect(document.querySelector("[role='alertdialog']")).toBeNull();
    expect(mockForceLogout).not.toHaveBeenCalled();
    unmount();
  });

  it("概览「查看设备」把 tab=devices 写回 URL", async () => {
    const { container, unmount } = render();
    await flush();

    act(() => {
      buttonWith(container, "goDevices")?.click();
    });
    await flush();

    expect(mockReplace.mock.calls.at(-1)?.[0]).toContain("tab=devices");
    unmount();
  });
});
