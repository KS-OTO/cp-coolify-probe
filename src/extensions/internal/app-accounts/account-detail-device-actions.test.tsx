/// <reference lib="dom" />

/**
 * A13 设备写动作弹窗：解绑（精确设备名门闸）与强制下线（二次确认）。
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

const DEVICE = {
  deviceId: "device-0001",
  name: "Pixel 9",
  platform: "android",
  appVersion: "2.0.1",
  role: "member" as const,
  status: "active" as const,
  lastHeartbeatAt: null,
  lastSeenAt: null,
  joinedVia: "claim" as const,
  joinedAt: "2026-10-01T00:00:00.000Z",
  endedAt: null,
  slotHeld: true,
};

const CONTENT = {
  unbindTitle: { value: "解绑设备" },
  unbindDesc: { value: "请输入设备名以确认：" },
  cancel: { value: "取消" },
  confirm: { value: "确认" },
  busy: { value: "处理中" },
  confirmNameLabel: { value: "设备名" },
  reasonLabel: { value: "原因" },
  reasonPlaceholder: { value: "可选" },
  errConfirmMismatch: { value: "设备名不匹配" },
  forceLogoutTitle: { value: "强制下线" },
  forceLogoutDesc: { value: "将吊销该设备的会话：" },
} as never;

const mockUnbind = mock(async (_input: unknown) => ({ unbound: true }));
const mockForceLogout = mock(async (_input: unknown) => ({ revokedSessions: 1 }));

mock.module("@/lib/api/client", () => ({
  client: { devicesAdmin: { unbind: mockUnbind, forceLogout: mockForceLogout } },
}));

let UnbindDeviceDialog: typeof import("./account-detail-device-actions").UnbindDeviceDialog;
let ForceLogoutDialog: typeof import("./account-detail-device-actions").ForceLogoutDialog;

let container: HTMLDivElement;
let root: Root;

function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function buttonByText(label: string): HTMLButtonElement {
  const found = Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.trim() === label);
  if (!found) throw new Error(`button not found: ${label}`);
  return found as HTMLButtonElement;
}

beforeEach(async () => {
  ({ UnbindDeviceDialog, ForceLogoutDialog } = await import("./account-detail-device-actions"));
  mockUnbind.mockClear();
  mockForceLogout.mockClear();
  mockUnbind.mockImplementation(async (_input: unknown) => ({ unbound: true }));
  mockForceLogout.mockImplementation(async (_input: unknown) => ({ revokedSessions: 1 }));
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
});

describe("UnbindDeviceDialog", () => {
  it("设备名不匹配时确认按钮禁用", async () => {
    await act(async () => {
      root.render(
        <UnbindDeviceDialog
          accountId="acc_demo01"
          target={DEVICE}
          content={CONTENT}
          onClose={() => {}}
          onDone={() => {}}
        />,
      );
    });

    setInputValue(document.querySelector("#unbind-confirm") as HTMLInputElement, "Pixel");
    expect(buttonByText("确认").disabled).toBe(true);
  });

  it("输入精确设备名后提交，携带原因并回调设备 id", async () => {
    const onDone = mock((_id: string) => {});
    await act(async () => {
      root.render(
        <UnbindDeviceDialog
          accountId="acc_demo01"
          target={DEVICE}
          content={CONTENT}
          onClose={() => {}}
          onDone={onDone}
        />,
      );
    });

    setInputValue(document.querySelector("#unbind-confirm") as HTMLInputElement, "Pixel 9");
    setInputValue(document.querySelector("#unbind-reason") as HTMLInputElement, "  换机  ");
    await act(async () => {
      buttonByText("确认").click();
    });

    expect(mockUnbind).toHaveBeenCalledWith({
      accountId: "acc_demo01",
      deviceId: "device-0001",
      confirmName: "Pixel 9",
      reason: "换机",
    });
    expect(onDone).toHaveBeenCalledWith("device-0001");
  });

  it("服务端指出确认名不匹配时回显字典文案", async () => {
    mockUnbind.mockImplementation(async () => {
      throw Object.assign(new Error("field"), { data: { field: "confirmName" } });
    });
    await act(async () => {
      root.render(
        <UnbindDeviceDialog
          accountId="acc_demo01"
          target={DEVICE}
          content={CONTENT}
          onClose={() => {}}
          onDone={() => {}}
        />,
      );
    });

    setInputValue(document.querySelector("#unbind-confirm") as HTMLInputElement, "Pixel 9");
    await act(async () => {
      buttonByText("确认").click();
    });

    expect(document.body.textContent).toContain("设备名不匹配");
  });

  it("其它失败回显契约错误码，并可取消关闭", async () => {
    mockUnbind.mockImplementation(async () => {
      throw Object.assign(new Error("conflict"), { code: "EC-55" });
    });
    const onClose = mock(() => {});
    await act(async () => {
      root.render(
        <UnbindDeviceDialog
          accountId="acc_demo01"
          target={DEVICE}
          content={CONTENT}
          onClose={onClose}
          onDone={() => {}}
        />,
      );
    });

    setInputValue(document.querySelector("#unbind-confirm") as HTMLInputElement, "Pixel 9");
    await act(async () => {
      buttonByText("确认").click();
    });
    expect(document.body.textContent).toContain("EC-55");

    await act(async () => {
      buttonByText("取消").click();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("关闭弹窗（Escape）在空闲时触发 onClose", async () => {
    const onClose = mock(() => {});
    await act(async () => {
      root.render(
        <UnbindDeviceDialog
          accountId="acc_demo01"
          target={DEVICE}
          content={CONTENT}
          onClose={onClose}
          onDone={() => {}}
        />,
      );
    });

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("ForceLogoutDialog", () => {
  it("确认后调用强制下线并回调设备 id", async () => {
    const onDone = mock((_id: string) => {});
    await act(async () => {
      root.render(
        <ForceLogoutDialog
          accountId="acc_demo01"
          target={DEVICE}
          content={CONTENT}
          onClose={() => {}}
          onDone={onDone}
          onFailed={() => {}}
        />,
      );
    });

    await act(async () => {
      buttonByText("确认").click();
    });

    expect(mockForceLogout).toHaveBeenCalledWith({
      accountId: "acc_demo01",
      deviceId: "device-0001",
    });
    expect(onDone).toHaveBeenCalledWith("device-0001");
  });

  it("失败时回调 onFailed 且不回调 onDone", async () => {
    mockForceLogout.mockImplementation(async () => {
      throw new Error("boom");
    });
    const onDone = mock((_id: string) => {});
    const onFailed = mock(() => {});
    await act(async () => {
      root.render(
        <ForceLogoutDialog
          accountId="acc_demo01"
          target={DEVICE}
          content={CONTENT}
          onClose={() => {}}
          onDone={onDone}
          onFailed={onFailed}
        />,
      );
    });

    await act(async () => {
      buttonByText("确认").click();
    });

    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it("目标为空时不发请求", async () => {
    await act(async () => {
      root.render(
        <ForceLogoutDialog
          accountId="acc_demo01"
          target={null}
          content={CONTENT}
          onClose={() => {}}
          onDone={() => {}}
          onFailed={() => {}}
        />,
      );
    });

    expect(mockForceLogout).not.toHaveBeenCalled();
  });
});
