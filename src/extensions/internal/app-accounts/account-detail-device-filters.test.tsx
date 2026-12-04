/// <reference lib="dom" />

/**
 * A13「设备成员」筛选条与 URL 映射测试。
 *
 * 覆盖：URL 参数互转（非法枚举回落 `all`）、筛选条草稿态（外部改动回填、
 * 提交才回写、重置清空）、非筛选参数保留。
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

import type { DetailContent } from "./account-detail-primitives";

/** Radix Select 桩：记录 onValueChange（按触发器 aria-label 归类），绕过无法直接点开的 listbox */
const selectHandlers = new Map<string, (value: string) => void>();

mock.module("@/components/ui/select", () => ({
  Select: (props: { value?: string; onValueChange?: (value: string) => void; children?: React.ReactNode }) => {
    const children = React.Children.toArray(props.children);
    const trigger = children.find((child): child is React.ReactElement<{ "aria-label"?: string }> =>
      React.isValidElement(child),
    );
    if (props.onValueChange) selectHandlers.set(trigger?.props["aria-label"] ?? "", props.onValueChange);
    return React.createElement("div", { "data-select-value": String(props.value) }, props.children);
  },
  SelectTrigger: (props: React.PropsWithChildren<{ "aria-label"?: string }>) =>
    React.createElement("span", { "aria-label": props["aria-label"] }, props.children),
  SelectValue: () => null,
  SelectContent: (props: React.PropsWithChildren) => React.createElement(React.Fragment, null, props.children),
  SelectItem: (props: React.PropsWithChildren) => React.createElement(React.Fragment, null, props.children),
}));

const { DeviceFilterBar, EMPTY_DEVICE_FILTERS, deviceFiltersFromParams, withDeviceFilters } =
  await import("./account-detail-device-filters");

/** 字典桩：键名即文案 */
const content = new Proxy({} as DetailContent, {
  get: (_target, key: string) => ({ value: key }),
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;

function render(node: React.ReactNode): HTMLDivElement {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root?.render(node);
  });
  return host;
}

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  act(() => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  document.body.innerHTML = "";
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  host?.remove();
  host = null;
});

describe("deviceFiltersFromParams / withDeviceFilters", () => {
  it("读到非法枚举回落 all，缺省为空串", () => {
    expect(deviceFiltersFromParams(new URLSearchParams(""))).toEqual(EMPTY_DEVICE_FILTERS);
    expect(deviceFiltersFromParams(new URLSearchParams("dstatus=bogus&drole=ghost&dq=mac&ddevice=dev_1"))).toEqual({
      q: "mac",
      deviceId: "dev_1",
      platform: "",
      status: "all",
      role: "all",
    });
  });

  it("写回时裁剪空白、丢弃 all 与空值，并保留其它参数", () => {
    const query = withDeviceFilters(new URLSearchParams("tab=devices&dq=old&dstatus=active"), {
      q: "  mac  ",
      deviceId: "",
      platform: "windows",
      status: "suspended",
      role: "all",
    });
    const params = new URLSearchParams(query);

    expect(params.get("tab")).toBe("devices");
    expect(params.get("dq")).toBe("mac");
    expect(params.get("ddevice")).toBeNull();
    expect(params.get("dplatform")).toBe("windows");
    expect(params.get("dstatus")).toBe("suspended");
    expect(params.get("drole")).toBeNull();
  });

  it("全部清空后只剩非筛选参数", () => {
    const query = withDeviceFilters(
      new URLSearchParams("tab=devices&dq=mac&ddevice=dev_1&dplatform=macos&dstatus=active"),
      EMPTY_DEVICE_FILTERS,
    );

    expect(query).toBe("tab=devices");
  });
});

describe("DeviceFilterBar", () => {
  it("编辑草稿不立即提交，点提交才把整份筛选回传", () => {
    const onApply = mock((_next: unknown) => {});
    const view = render(
      <DeviceFilterBar filters={EMPTY_DEVICE_FILTERS} busy={false} content={content} onApply={onApply} />,
    );
    const deviceIdInput = view.querySelector("input[aria-label='filterDeviceId']") as HTMLInputElement;
    typeInto(deviceIdInput, "dev_9");

    expect(onApply).not.toHaveBeenCalled();

    const apply = Array.from(view.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("filterApply"),
    );
    act(() => {
      apply?.click();
    });

    expect(onApply).toHaveBeenCalledWith({ ...EMPTY_DEVICE_FILTERS, deviceId: "dev_9" });
  });

  it("外部筛选变化时草稿同步回填", () => {
    const view = render(
      <DeviceFilterBar filters={EMPTY_DEVICE_FILTERS} busy={false} content={content} onApply={() => {}} />,
    );
    const platformInput = view.querySelector("input[aria-label='filterPlatform']") as HTMLInputElement;
    typeInto(platformInput, "linux");
    expect(platformInput.value).toBe("linux");

    act(() => {
      root?.render(
        <DeviceFilterBar
          filters={{ ...EMPTY_DEVICE_FILTERS, platform: "macos" }}
          busy={false}
          content={content}
          onApply={() => {}}
        />,
      );
    });

    expect(platformInput.value).toBe("macos");
  });

  it("重置同时清空草稿并提交空筛选", () => {
    const onApply = mock((_next: unknown) => {});
    const view = render(
      <DeviceFilterBar
        filters={{ ...EMPTY_DEVICE_FILTERS, q: "mac" }}
        busy={false}
        content={content}
        onApply={onApply}
      />,
    );
    const reset = Array.from(view.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("filterReset"),
    );
    act(() => {
      reset?.click();
    });

    expect(onApply).toHaveBeenCalledWith(EMPTY_DEVICE_FILTERS);
    expect((view.querySelector("input[aria-label='filterQ']") as HTMLInputElement).value).toBe("");
  });

  it("取数中禁用提交与重置", () => {
    const view = render(<DeviceFilterBar filters={EMPTY_DEVICE_FILTERS} busy content={content} onApply={() => {}} />);
    const buttons = Array.from(view.querySelectorAll("button")).filter(
      (button) => button.textContent?.includes("filterApply") || button.textContent?.includes("filterReset"),
    );

    expect(buttons).toHaveLength(2);
    expect(buttons.every((button) => button.disabled)).toBe(true);
  });

  it("状态与角色下拉变更写入草稿，提交时才回传对应枚举", () => {
    const onApply = mock((_next: unknown) => {});
    const view = render(
      <DeviceFilterBar filters={EMPTY_DEVICE_FILTERS} busy={false} content={content} onApply={onApply} />,
    );
    expect(view.querySelectorAll("[aria-label='filterStatus']")).toHaveLength(1);
    expect(view.querySelectorAll("[aria-label='filterRole']")).toHaveLength(1);

    typeInto(view.querySelector("input[aria-label='filterQ']") as HTMLInputElement, "mac");
    act(() => selectHandlers.get("filterStatus")?.("suspended"));
    act(() => selectHandlers.get("filterRole")?.("member"));
    expect(onApply).not.toHaveBeenCalled();

    const apply = Array.from(view.querySelectorAll("button")).find((button) =>
      button.textContent?.includes("filterApply"),
    );
    act(() => {
      apply?.click();
    });

    expect(onApply).toHaveBeenCalledWith({
      ...EMPTY_DEVICE_FILTERS,
      q: "mac",
      status: "suspended",
      role: "member",
    });
  });
});
