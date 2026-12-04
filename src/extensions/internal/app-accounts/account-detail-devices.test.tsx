/// <reference lib="dom" />

/**
 * A13「设备成员」tab：筛选条（URL 回写）、设备 ID 截断与复制、心跳离线判定。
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

import { createRoot, type Root } from "react-dom/client";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const DAY_MS = 24 * 60 * 60 * 1000;

const DEVICE = {
  deviceId: "device-abcdefghijklmnop",
  name: "Alice 的 Mac",
  platform: "macos",
  appVersion: "2.0.1",
  role: "master" as const,
  status: "active" as const,
  lastHeartbeatAt: new Date(Date.now() - 3 * DAY_MS - 3_600_000).toISOString(),
  lastSeenAt: new Date(Date.now() - 4 * DAY_MS).toISOString(),
  joinedVia: "claim" as const,
  joinedAt: "2026-10-01T00:00:00.000Z",
  endedAt: null,
  slotHeld: true,
};

const mockListDevices = mock(async (_input: unknown) => ({
  items: [DEVICE],
  nextCursor: null as string | null,
}));
const mockReplace = mock((_url: string, _options?: unknown) => {});

mock.module("next/navigation", () => ({
  useRouter: () => ({ replace: mockReplace, push: () => {}, refresh: () => {} }),
  useSearchParams: () => new URLSearchParams("tab=devices"),
}));

mock.module("@/lib/api/client", () => ({
  client: { appAccountsAdmin: { listDevices: mockListDevices } },
}));
import type { AccountDevicesApi } from "./account-detail-devices";
// 动态导入例外：mock.module 必须先于被测模块加载注册。

const {
  DevicesTab,
  EMPTY_DEVICE_FILTERS,
  deviceFiltersFromParams,
  heartbeatLabel,
  shortDeviceId,
  toDeviceListInput,
  useAccountDevices,
  withDeviceFilters,
} = await import("./account-detail-devices");

/** 字典桩：离线文案用真实中文，其余键名即文案 */
const STUB_VALUES: Record<string, string> = { offline: "离线", daysUnit: " 天" };
const content = new Proxy({} as Parameters<typeof DevicesTab>[0]["content"], {
  get: (_target, key: string) => ({ value: STUB_VALUES[key] ?? key }),
});

const format = {
  formatDate: (value: Date | string | number) => new Date(value).toISOString().slice(0, 10),
  formatNumber: (value: number) => String(value),
  formatRelativeTime: () => "1 小时前",
} as unknown as Parameters<typeof DevicesTab>[0]["format"];
let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(node: React.ReactNode): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root!.render(node);
  });
  return host;
}

const flush = () => act(async () => {});

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  host?.remove();
  host = null;
  document.body.innerHTML = "";
});

beforeEach(() => {
  mockListDevices.mockReset();
  mockReplace.mockReset();
  mockListDevices.mockResolvedValue({ items: [DEVICE], nextCursor: null });
});

describe("筛选条件映射", () => {
  it("空串与 all 不下发，游标透传", () => {
    expect(toDeviceListInput("acc_1", EMPTY_DEVICE_FILTERS)).toEqual({ accountId: "acc_1", limit: 20 });
    expect(
      toDeviceListInput(
        "acc_1",
        { q: " Mac ", deviceId: "dev_1", platform: "macos", status: "active", role: "member" },
        "cur_1",
      ),
    ).toEqual({
      accountId: "acc_1",
      limit: 20,
      q: "Mac",
      deviceId: "dev_1",
      platform: "macos",
      status: "active",
      role: "member",
      cursor: "cur_1",
    });
  });

  it("URL 参数与筛选互转，非法枚举回落 all", () => {
    const filters = deviceFiltersFromParams(
      new URLSearchParams("tab=devices&dq=mac&ddevice=dev_1&dplatform=macos&dstatus=bogus&drole=member"),
    );
    expect(filters).toEqual({ q: "mac", deviceId: "dev_1", platform: "macos", status: "all", role: "member" });

    const query = withDeviceFilters(new URLSearchParams("tab=devices&dq=old"), {
      q: "new",
      deviceId: "",
      platform: "windows",
      status: "suspended",
      role: "all",
    });
    const params = new URLSearchParams(query);
    expect(params.get("tab")).toBe("devices");
    expect(params.get("dq")).toBe("new");
    expect(params.get("ddevice")).toBeNull();
    expect(params.get("dplatform")).toBe("windows");
    expect(params.get("dstatus")).toBe("suspended");
    expect(params.get("drole")).toBeNull();
  });
});

describe("设备 ID 与心跳", () => {
  it("ID 超过 12 位截断，短 ID 原样", () => {
    expect(shortDeviceId("device-abcdefghijklmnop")).toBe("device-abcde…");
    expect(shortDeviceId("dev_1")).toBe("dev_1");
  });

  it("心跳超过 24h 显示离线天数，无心跳回落从未上报", () => {
    const offline = heartbeatLabel(DEVICE, format, content);
    expect(offline.text).toBe("离线 · 3 天");
    expect(offline.title).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const never = heartbeatLabel({ ...DEVICE, lastHeartbeatAt: null, lastSeenAt: null }, format, content);
    expect(never.text).toBe("neverSeen");

    const fresh = heartbeatLabel(
      { ...DEVICE, lastHeartbeatAt: new Date(Date.now() - 3_600_000).toISOString() },
      format,
      content,
    );
    expect(fresh.text).toBe("1 小时前");
  });
});

describe("DevicesTab", () => {
  const devicesApi = {
    devices: [DEVICE],
    nextCursor: null,
    busy: false,
    errorCode: null,
    filters: EMPTY_DEVICE_FILTERS,
    applyFilters: () => {},
    loadMore: () => {},
    reload: () => {},
    remove: () => {},
  };

  it("渲染截断后的设备 ID，复制按钮回传完整 ID", () => {
    let copied = "";
    const view = render(
      <DevicesTab
        devicesApi={devicesApi}
        content={content}
        format={format}
        onCopy={(value) => {
          copied = value;
        }}
        onUnbind={() => {}}
        onForceLogout={() => {}}
      />,
    );
    const text = view.textContent ?? "";
    expect(text).toContain("device-abcde…");
    expect(text).not.toContain(DEVICE.deviceId);
    expect(text).toContain("离线 · 3 天");

    const copy = view.querySelector("button[aria-label='copyDeviceId']") as HTMLButtonElement;
    act(() => {
      copy.click();
    });
    expect(copied).toBe(DEVICE.deviceId);
  });

  it("心跳时间晚于当前时间时回落绝对时间，无 title", () => {
    const future = heartbeatLabel(
      { ...DEVICE, lastHeartbeatAt: new Date(Date.now() + DAY_MS).toISOString() },
      format,
      content,
    );
    expect(future.text).toBe(new Date(Date.now() + DAY_MS).toISOString().slice(0, 10));
    expect(future.title).toBeUndefined();
  });

  it("错误态给出重试入口，空列表给出空提示", () => {
    const reload = mock(() => {});
    const view = render(
      <DevicesTab
        devicesApi={{ ...devicesApi, devices: [], errorCode: "INTERNAL_ERROR", reload }}
        content={content}
        format={format}
        onCopy={() => {}}
        onUnbind={() => {}}
        onForceLogout={() => {}}
      />,
    );
    const alert = view.querySelector('[role="alert"]');
    expect(alert).toBeTruthy();
    expect(alert!.textContent).toContain("devicesError");
    expect(view.textContent).toContain("devicesEmpty");

    act(() => {
      alert!.querySelector("button")!.click();
    });
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("有下一页时展示加载更多并回调 loadMore", () => {
    const loadMore = mock(() => {});
    const view = render(
      <DevicesTab
        devicesApi={{ ...devicesApi, nextCursor: "cur_1", loadMore }}
        content={content}
        format={format}
        onCopy={() => {}}
        onUnbind={() => {}}
        onForceLogout={() => {}}
      />,
    );
    const more = Array.from(view.querySelectorAll("button")).find((button) => button.textContent === "loadMore");
    expect(more).not.toBeUndefined();
    act(() => more?.click());
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  it("挂起与移除设备渲染对应徽标，历史缺失入组方式显示占位，移除后两个动作均禁用", () => {
    const onUnbind = mock((_device: unknown) => {});
    const onForceLogout = mock((_device: unknown) => {});
    const view = render(
      <DevicesTab
        devicesApi={{
          ...devicesApi,
          devices: [
            {
              ...DEVICE,
              deviceId: "dev_2",
              name: "旧手机",
              role: "member",
              status: "suspended",
              joinedVia: "register",
            },
            {
              ...DEVICE,
              deviceId: "dev_3",
              name: "已下线",
              role: "member",
              status: "removed",
              joinedVia: null,
              lastHeartbeatAt: null,
              lastSeenAt: null,
            },
          ],
        }}
        content={content}
        format={format}
        onCopy={() => {}}
        onUnbind={onUnbind}
        onForceLogout={onForceLogout}
      />,
    );
    const text = view.textContent ?? "";
    expect(text).toContain("statusSuspended");
    expect(text).toContain("statusRemoved");
    expect(text).toContain("viaRegister");
    expect(text).toContain("—");
    expect(text).toContain("neverSeen");

    const rows = Array.from(view.querySelectorAll("tbody tr"));
    expect(rows).toHaveLength(2);
    const suspendedRow = rows.find((row) => row.textContent?.includes("旧手机"));
    const removedRow = rows.find((row) => row.textContent?.includes("已下线"));
    const removedDisabled = Array.from(removedRow?.querySelectorAll("button[disabled]") ?? []);
    expect(removedDisabled).toHaveLength(2);

    const suspendedButtons = Array.from(suspendedRow?.querySelectorAll("button") ?? []);
    const forceLogoutButton = suspendedButtons.find((button) => button.textContent === "actionForceLogout");
    const unbindButton = suspendedButtons.find((button) => button.textContent === "actionUnbind");
    expect((forceLogoutButton as HTMLButtonElement | undefined)?.disabled).toBe(false);
    act(() => forceLogoutButton?.click());
    act(() => unbindButton?.click());
    expect(onForceLogout).toHaveBeenCalledTimes(1);
    expect(onUnbind).toHaveBeenCalledTimes(1);
    expect(onUnbind.mock.calls[0]?.[0]).toMatchObject({ deviceId: "dev_2" });
  });

  it("筛选条渲染关键词 / 设备 ID / 平台输入与提交按钮", () => {
    const onApply = mock((_next: unknown) => {});
    const view = render(
      <DevicesTab
        devicesApi={{ ...devicesApi, applyFilters: onApply }}
        content={content}
        format={format}
        onCopy={() => {}}
        onUnbind={() => {}}
        onForceLogout={() => {}}
      />,
    );
    expect(view.querySelector("input[aria-label='filterQ']")).not.toBeNull();
    expect(view.querySelector("input[aria-label='filterDeviceId']")).not.toBeNull();
    expect(view.querySelector("input[aria-label='filterPlatform']")).not.toBeNull();

    const apply = Array.from(view.querySelectorAll("button")).find((b) => b.textContent?.includes("filterApply"));
    act(() => {
      apply!.click();
    });
    expect(onApply).toHaveBeenCalledTimes(1);
  });
});

describe("useAccountDevices", () => {
  it("应用筛选时按 deviceId/platform 重取并把条件写回 URL", async () => {
    let api: AccountDevicesApi | null = null;
    function Harness(): React.ReactNode {
      api = useAccountDevices("acc_1");
      return (
        <button
          type="button"
          onClick={() => api!.applyFilters({ ...EMPTY_DEVICE_FILTERS, deviceId: "dev_1", platform: "macos" })}
        >
          apply
        </button>
      );
    }
    const view = render(<Harness />);
    await flush();
    expect(mockListDevices).toHaveBeenCalledWith({ accountId: "acc_1", limit: 20 });

    act(() => {
      (view.querySelector("button") as HTMLButtonElement).click();
    });
    await flush();

    expect(mockListDevices).toHaveBeenLastCalledWith({
      accountId: "acc_1",
      limit: 20,
      deviceId: "dev_1",
      platform: "macos",
    });
    const url = mockReplace.mock.calls.at(-1)?.[0] ?? "";
    expect(url).toContain("tab=devices");
    expect(url).toContain("ddevice=dev_1");
    expect(url).toContain("dplatform=macos");
  });
  it("翻页追加设备、重取首页、本地移除各自生效", async () => {
    mockListDevices.mockResolvedValueOnce({ items: [DEVICE], nextCursor: "cur_2" });
    mockListDevices.mockResolvedValueOnce({
      items: [{ ...DEVICE, deviceId: "dev_2", name: "备用机" }],
      nextCursor: null,
    });
    let api: AccountDevicesApi | null = null;
    function Harness(): React.ReactNode {
      api = useAccountDevices("acc_1");
      return (
        <>
          <span data-testid="count">{api.devices.length}</span>
          <span data-testid="cursor">{String(api.nextCursor)}</span>
          <button type="button" onClick={() => api!.loadMore()}>
            more
          </button>
          <button type="button" onClick={() => api!.remove("dev_2")}>
            remove
          </button>
          <button type="button" onClick={() => api!.reload()}>
            reload
          </button>
        </>
      );
    }
    const view = render(<Harness />);
    await flush();
    expect(view.querySelector("[data-testid='count']")?.textContent).toBe("1");
    expect(view.querySelector("[data-testid='cursor']")?.textContent).toBe("cur_2");

    const click = (label: string) => {
      const button = Array.from(view.querySelectorAll("button")).find((node) => node.textContent === label);
      act(() => button?.click());
    };

    click("more");
    await flush();
    expect(mockListDevices).toHaveBeenLastCalledWith({
      accountId: "acc_1",
      limit: 20,
      cursor: "cur_2",
    });
    expect(view.querySelector("[data-testid='count']")?.textContent).toBe("2");
    expect(view.querySelector("[data-testid='cursor']")?.textContent).toBe("null");

    click("remove");
    await flush();
    expect(view.querySelector("[data-testid='count']")?.textContent).toBe("1");

    click("reload");
    await flush();
    expect(mockListDevices).toHaveBeenCalledTimes(3);
    expect(view.querySelector("[data-testid='count']")?.textContent).toBe("1");
  });

  it("首屏失败记录错误码，重试成功后清空", async () => {
    mockListDevices.mockRejectedValueOnce(Object.assign(new Error("forbidden"), { code: "FORBIDDEN" }));
    let api: AccountDevicesApi | null = null;
    function Harness(): React.ReactNode {
      api = useAccountDevices("acc_1");
      return (
        <>
          <span data-testid="error">{String(api.errorCode)}</span>
          <span data-testid="busy">{String(api.busy)}</span>
          <button type="button" onClick={() => api!.reload()}>
            reload
          </button>
        </>
      );
    }
    const view = render(<Harness />);
    await flush();

    expect(view.querySelector("[data-testid='error']")?.textContent).toBe("FORBIDDEN");
    expect(view.querySelector("[data-testid='busy']")?.textContent).toBe("false");

    act(() => (view.querySelector("button") as HTMLButtonElement).click());
    await flush();
    expect(view.querySelector("[data-testid='error']")?.textContent).toBe("null");
  });

  it("翻页失败记录错误码且保留已加载设备", async () => {
    mockListDevices.mockResolvedValueOnce({ items: [DEVICE], nextCursor: "cur_2" });
    mockListDevices.mockRejectedValueOnce(Object.assign(new Error("boom"), { code: "INTERNAL_ERROR" }));
    let api: AccountDevicesApi | null = null;
    function Harness(): React.ReactNode {
      api = useAccountDevices("acc_1");
      return (
        <>
          <span data-testid="count">{api.devices.length}</span>
          <span data-testid="error">{String(api.errorCode)}</span>
          <button type="button" onClick={() => api!.loadMore()}>
            more
          </button>
        </>
      );
    }
    const view = render(<Harness />);
    await flush();

    act(() => (view.querySelector("button") as HTMLButtonElement).click());
    await flush();

    expect(view.querySelector("[data-testid='error']")?.textContent).toBe("INTERNAL_ERROR");
    expect(view.querySelector("[data-testid='count']")?.textContent).toBe("1");
  });
});
